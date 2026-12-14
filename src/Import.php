<?php

declare(strict_types=1);

final class Import
{
    public function __construct(private PDO $db)
    {
    }

    public function run(string $path, bool $apply, callable $emit, ?string $expected = null): array
    {
        $db = $this->db;
        $db->beginTransaction();
        try {
            $this->stage($path);
            $db->exec("SET LOCAL lock_timeout='30s'");
            $mode = $apply ? 'SHARE ROW EXCLUSIVE' : 'SHARE';
            $db->exec("LOCK TABLE enrolment_sync.enrolments IN $mode MODE");
            $db->exec(file_get_contents(__DIR__ . '/plan.sql'));
            $counts = array_fill_keys(['create', 'update', 'unchanged', 'skip', 'conflict', 'remove'], 0);
            $digest = hash_init('sha256');
            // Bind a preview to the configured destination even if two databases have identical rows.
            hash_update($digest, $db->query(
                "SELECT concat_ws('/', current_database(), current_user, inet_server_addr(), inet_server_port())"
            )->fetchColumn());
            // Bound cursor memory for wide records while avoiding thousands of remote round trips.
            $width = $db->query(
                "SELECT greatest(
                    (SELECT max(octet_length(raw) + coalesce(octet_length(previous),0)) FROM plan),
                    (SELECT max(octet_length(previous)) FROM removals), 1024)"
            )->fetchColumn();
            $limit = max(1, min(2000, intdiv(2097152, (int) $width)));
            $queries = [
                "SELECT line,email,course_code,role,action,reason,detail,raw,previous,
                 CASE WHEN action IN ('create','update') THEN
                 json_build_object('first_name',first_name,'last_name',last_name,'role',role,
                    'starts_at',starts_at,'ends_at',ends_at,'status',status,'source_updated_at',source_updated_at)::text
                 END AS proposed FROM plan ORDER BY line",
                "SELECT email,course_code,role,previous,'remove' AS action,'absent_from_snapshot' AS reason
                 FROM removals ORDER BY email,course_code",
            ];
            foreach ($queries as $query) {
                $db->exec("DECLARE preview_rows CURSOR FOR $query");
                do {
                    $rows = $db->query("FETCH $limit FROM preview_rows")->fetchAll(PDO::FETCH_ASSOC);
                    foreach ($rows as $row) {
                        ++$counts[$row['action']];
                        hash_update($digest, serialize($row));
                        $emit($row);
                    }
                } while ($rows);
                $db->exec('CLOSE preview_rows');
            }
            $hash = hash_final($digest);
            if ($expected !== null && !hash_equals($expected, $hash)) {
                throw new DomainException('Preview changed. Preview again before applying.');
            }
            if ($apply) {
                $db->exec(file_get_contents(__DIR__ . '/apply.sql'));
                $db->commit();
            } else {
                $db->rollBack();
            }
            return ['counts' => $counts, 'hash' => $hash];
        } catch (Throwable $error) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            throw $error;
        }
    }

    private function stage(string $path): void
    {
        $this->db->exec('CREATE TEMP TABLE incoming (
            line integer PRIMARY KEY,email text,first_name text,last_name text,course_code text,
            role text,starts_at timestamptz,ends_at timestamptz,status text,source_updated_at timestamptz,
            problem text,detail text,raw text
        ) ON COMMIT DROP');
        $batch = [];
        $size = 0;
        foreach (Csv::read($path) as $row) {
            $encoded = implode("\t", array_map(static fn($value) => $value === null ? '\N' :
                strtr((string) $value, ["\\" => "\\\\", "\t" => "\\t", "\r" => "\\r", "\n" => "\\n"]), $row));
            $batch[] = $encoded;
            $size += strlen($encoded);
            if ($size >= 1048576 || count($batch) >= 3000) {
                $this->db->pgsqlCopyFromArray('incoming', $batch);
                $batch = [];
                $size = 0;
            }
        }
        if ($batch) {
            $this->db->pgsqlCopyFromArray('incoming', $batch);
        }
        $this->db->exec('ANALYZE incoming');
    }
}
