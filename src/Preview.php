<?php

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

final class Preview
{
    private string $root;

    public function __construct(private Import $import)
    {
        $this->root = dirname(__DIR__) . '/var/';
        if (!is_dir($this->root) && !@mkdir($this->root, 0700) && !is_dir($this->root)) {
            throw new DomainException('Cannot create preview directory.');
        }
        foreach (glob($this->root . '*.*') as $file) {
            if (preg_match('/^[a-f0-9]{64}\.(csv|json|rows|rejects)$/', basename($file))
                && filemtime($file) < time() - 3600
            ) {
                @unlink($file);
            }
        }
    }

    public function create(string $path, bool $upload = false): array
    {
        $token = bin2hex(random_bytes(32));
        $prefix = $this->root . $token;
        if ($upload) {
            if (!move_uploaded_file($path, "$prefix.csv")) {
                throw new DomainException('Unable to save upload.');
            }
            $path = "$prefix.csv";
        }
        $fileHash = hash_file('sha256', $path);
        $rows = fopen("$prefix.rows", 'wb');
        $rejects = fopen("$prefix.rejects", 'wb');
        $header = false;
        $write = static function (array $row) use ($rows, $rejects, &$header): void {
            if (in_array($row['action'], ['skip', 'conflict'], true)) {
                $raw = json_decode($row['raw'], true, flags: JSON_THROW_ON_ERROR);
                if (!$header) {
                    self::csv($rejects, ['line', 'reason', 'detail', ...array_keys($raw)]);
                    $header = true;
                }
                self::csv($rejects, [$row['line'], $row['reason'], $row['detail'], ...array_values($raw)]);
            }
            $old = json_decode($row['previous'] ?? '{}', true);
            $new = json_decode($row['proposed'] ?? '{}', true);
            $fields = $row['action'] === 'remove' ? array_keys($old) : array_keys($new);
            foreach ($fields as $key) {
                if (($old[$key] ?? null) !== ($new[$key] ?? null)) {
                    $row['changes'][$key] = [$old[$key] ?? null, $new[$key] ?? null];
                }
            }
            unset($row['raw'], $row['previous'], $row['proposed']);
            $data = json_encode($row, JSON_THROW_ON_ERROR) . "\n";
            if (fwrite($rows, $data) !== strlen($data)) {
                throw new DomainException('Cannot write preview.');
            }
        };
        $plan = $this->import->run($path, false, $write);
        fclose($rows);
        fclose($rejects);
        $meta = $plan + compact('fileHash', 'path', 'upload');
        if (!file_put_contents("$prefix.json", json_encode($meta, JSON_THROW_ON_ERROR))) {
            throw new DomainException('Cannot save preview.');
        }
        return ['token' => $token, 'counts' => $plan['counts'], 'rows' => $this->page($token)];
    }

    private static function csv($handle, array $fields): void
    {
        foreach ($fields as &$value) {
            if (preg_match('/^[\s]*[=+@-]/', (string) $value)) {
                $value = "'" . $value;
            }
        }
        if (fputcsv($handle, $fields, ',', '"', '') === false) {
            throw new DomainException('Cannot write rejects.');
        }
    }

    private function prefix(string $token): string
    {
        $prefix = $this->root . $token;
        if (!preg_match('/^[a-f0-9]{64}$/D', $token) || !is_file("$prefix.json")
            || filemtime("$prefix.json") < time() - 3600
        ) {
            throw new DomainException('Invalid or expired token. Preview the file first.');
        }
        return $prefix;
    }

    public function page(string $token, string $filter = '', int $page = 1): array
    {
        $file = fopen($this->prefix($token) . '.rows', 'rb');
        $skip = (max(1, $page) - 1) * 25;
        $rows = [];
        while (count($rows) < 25 && ($line = fgets($file)) !== false) {
            $item = json_decode($line, true, flags: JSON_THROW_ON_ERROR);
            if (($filter === '' || $filter === $item['action']) && $skip-- <= 0) {
                $rows[] = $item;
            }
        }
        fclose($file);
        return $rows;
    }

    public function rejects(string $token): string
    {
        return $this->prefix($token) . '.rejects';
    }

    public function apply(string $token, ?string $path = null): array
    {
        $prefix = $this->prefix($token);
        $handle = fopen("$prefix.json", 'r+');
        if (!flock($handle, LOCK_EX | LOCK_NB)) {
            throw new DomainException('Preview already in use.');
        }
        try {
            $meta = json_decode(stream_get_contents($handle), true);
            if (!$meta || $meta['upload'] !== ($path === null) || ($path !== null && $path !== $meta['path'])
                || !hash_equals($meta['fileHash'], hash_file('sha256', $meta['path']))
            ) {
                throw new DomainException('File changed, token used or mismatched. Preview again.');
            }
            $result = $this->import->run($meta['path'], true, static fn() => null, $meta['hash']);
            ftruncate($handle, 0);
            if ($meta['upload']) {
                @unlink($meta['path']);
            }
            return ['counts' => $result['counts'], 'applied' => true];
        } finally {
            fclose($handle);
        }
    }
}

