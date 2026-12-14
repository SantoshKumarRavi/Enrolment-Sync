<?php

declare(strict_types=1);

require dirname(__DIR__) . '/src/bootstrap.php';

function check(bool $condition, string $name): void
{
    if (!$condition) {
        throw new RuntimeException("FAIL $name");
    }
    echo "PASS $name\n";
}

function suite(bool $large): void
{
    chdir(dirname(__DIR__));
    putenv('DB_NAME=sync_test');
    $db = database();
    check($db->query("SELECT current_database()='sync_test' AND inet_server_addr() = '127.0.0.1'")->fetchColumn(), 'isolated local test DB');
    $db->exec(file_get_contents('src/schema.sql'));
    $db->exec('TRUNCATE enrolment_sync.enrolments');
    $import = new Import($db);
    $noop = static fn() => null;
    $file = tmpfile();
    $path = stream_get_meta_data($file)['uri'];
    $sample = 'sample/enrolments_sample.csv';
    $lines = file($sample);
    $write = static function (array $data) use ($file, $lines): void {
        rewind($file);
        ftruncate($file, 0);
        fwrite($file, $lines[0] . implode('', $data));
        fflush($file);
    };
    $count = static fn() => $db->query('SELECT count(*) FROM enrolment_sync.enrolments')->fetchColumn();
    if ($large) {
        $write([]);
        for ($i = 1; $i <= 200000; ++$i) {
            fwrite($file, str_replace('user1@', "user$i@", $lines[1]));
        }
        fflush($file);
        check($import->run($path, true, $noop)['counts']['create'] === 200000 && $count() === 200000, '200k applied');
        check($import->run($path, false, $noop)['counts']['unchanged'] === 200000, '200k repeat preview');
        echo 'Peak PHP memory ', memory_get_peak_usage(true), " bytes\n";
        return;
    }
    $json = shell_exec('"' . PHP_BINARY . '" bin/sync import --dry-run --format=json --file ' . $sample);
    $rows = json_decode($json, true, flags: JSON_THROW_ON_ERROR)['rows'];
    check($count() === 0 && count($rows) === 36 && $rows[0] === ['line'=>1,'action'=>'create','reason'=>'ok'], 'CLI JSON and no writes');
    check($rows[4]['reason'] === 'invalid_email' && $rows[9]['reason'] === 'missing_field'
        && $rows[14]['action'] === 'conflict' && $rows[15]['action'] === 'conflict', 'sample rejects');
    $processes = [];
    foreach ([1, 2] as $n) {
        $processes[] = proc_open([PHP_BINARY, 'bin/sync', 'import', '--file', $sample], [1=>tmpfile()], $pipes);
    }
    foreach ($processes as $process) {
        check(proc_close($process) === 0, 'concurrent import succeeds');
    }
    check($count() === 32 && $import->run($sample, true, $noop)['counts']['unchanged'] === 32, 'idempotent imports');
    check($db->query("SELECT starts_at FROM enrolment_sync.enrolments WHERE email='user1@example.com'")->fetchColumn() === '2026-03-10 20:00:00+00', 'Auckland to UTC');
    $base = $lines[1];
    $write([str_replace(['09:00:00','17:00:00'], ['09:00','17:00:00.321'], $base)]);
    check($import->run($path, false, $noop)['counts']['update'] === 1, 'ISO minute and fractional second precision');
    $write([str_replace('2026-03-11T09:00:00', '2026-09-27T02:30:00', $base)]);
    check($import->run($path, false, $noop)['counts']['skip'] === 1, 'Auckland missing spring hour');
    $write([
        str_replace('03-11', '02-30', $base), $base, $base,
        str_replace('02-11', '02-10', $base), str_replace('11-11', '01-11', $base),
    ]);
    $reasons = [];
    $import->run($path, true, static function ($row) use (&$reasons) {
        $reasons[] = $row['reason'];
    });
    check($reasons === ['bad_date','ok','duplicate_in_file','stale_source','ends_before_start'] && $count() === 32, 'validation precedes duplicates and prevents removal');
    $write([str_replace('Linh', '  Linh   Anne ', $base)]);
    $plan = $import->run($path, true, $noop);
    check($plan['counts']['update'] === 1 && $plan['counts']['remove'] === 31 && $count() === 1, 'clean snapshot reconciliation');
    $write([str_replace('02-11', '02-10', $base)]);
    check($import->run($path, true, $noop)['counts']['skip'] === 1
        && $db->query('SELECT first_name FROM enrolment_sync.enrolments')->fetchColumn() === 'Linh Anne', 'normalise names and preserve newer data');
    $write(['"incomplete']);
    try {
        $import->run($path, true, $noop);
        check(false, 'malformed CSV');
    } catch (DomainException) {
        check($count() === 1, 'malformed CSV leaves data intact');
    }
    $write([$base]);
    $before = $import->run($path, false, $noop);
    $db->exec("UPDATE enrolment_sync.enrolments SET first_name='Aroha'");
    try {
        $import->run($path, true, $noop, $before['hash']);
        check(false, 'changed stored values invalidate preview even when action stays update');
    } catch (DomainException) {
        check($db->query('SELECT first_name FROM enrolment_sync.enrolments')->fetchColumn() === 'Aroha', 'stale update refused');
    }
}

suite(in_array('--large', $argv, true));
