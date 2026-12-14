<?php

declare(strict_types=1);

require_once __DIR__ . '/Csv.php';
require_once __DIR__ . '/Import.php';

function databaseSettings(): Closure
{
    $config = [];
    foreach (@file(dirname(__DIR__) . '/.env', FILE_IGNORE_NEW_LINES) ?: [] as $line) {
        if (preg_match('/^(DB_\w+)=(.*)$/', trim($line), $parts)) {
            $config[$parts[1]] = $parts[2];
        }
    }
    return static fn(string $key, string $default = '') =>
        getenv($key) !== false ? getenv($key) : ($config[$key] ?? $default);
}

function database(): PDO
{
    $get = databaseSettings();
    $dsn = sprintf(
        'pgsql:host=%s;port=%d;dbname=%s;sslmode=%s;connect_timeout=10',
        $get('DB_HOST', '127.0.0.1'),
        (int) $get('DB_PORT', '5432'),
        $get('DB_NAME', 'postgres'),
        $get('DB_SSLMODE', 'require')
    );
    $db = new PDO($dsn, $get('DB_USER'), $get('DB_PASSWORD'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $db->exec("SET TIME ZONE 'UTC'; SET search_path TO pg_temp, pg_catalog");
    return $db;
}

function message(Throwable $error): string
{
    if ($error instanceof PDOException) {
        return 'Database operation failed. Check connection, permissions and schema, then retry.';
    }
    return $error instanceof DomainException ? $error->getMessage() : 'Operation failed. Check local setup.';
}
