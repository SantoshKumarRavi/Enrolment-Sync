<?php

declare(strict_types=1);

require dirname(__DIR__) . '/src/Preview.php';

if (PHP_SAPI === 'cli-server' && !str_starts_with($_SERVER['REQUEST_URI'], '/api/')) {
    return false;
}

header('Cache-Control: no-store');
header('Content-Type: application/json');
try {
    if (($_SERVER['HTTP_X_SYNC_CLIENT'] ?? '') !== 'local') {
        throw new DomainException('Expected X-Sync-Client header.');
    }
    $api = new Preview(new Import(database()));
    $route = $_SERVER['REQUEST_METHOD'] . ' ' . parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    $token = $_SERVER['HTTP_X_PREVIEW_TOKEN'] ?? '';
    if ($route === 'GET /api/rejects') {
        $file = $api->rejects($token);
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="rejects.csv"');
        readfile($file);
        exit;
    }
    $result = match ($route) {
        'POST /api/preview' => ($_FILES['file']['error'] ?? 1) === UPLOAD_ERR_OK
            ? $api->create($_FILES['file']['tmp_name'], true)
            : throw new DomainException('Choose a readable CSV file within the upload limit.'),
        'GET /api/rows' => $api->page($token, $_GET['filter'] ?? '', (int) ($_GET['page'] ?? 1)),
        'POST /api/apply' => $api->apply($token),
        default => throw new DomainException('Unknown route or method.'),
    };
    echo json_encode($result, JSON_THROW_ON_ERROR);
} catch (Throwable $error) {
    http_response_code($error instanceof DomainException ? 400 : 500);
    echo json_encode(['error' => message($error)]);
}
