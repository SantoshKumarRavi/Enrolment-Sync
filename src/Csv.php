<?php

declare(strict_types=1);

final class Csv
{
    public const FIELDS = [
        'email', 'first_name', 'last_name', 'course_code', 'role',
        'starts_at', 'ends_at', 'status', 'source_updated_at',
    ];

    public static function read(string $path): Generator
    {
        if (!is_file($path) || !($file = @fopen($path, 'rb'))) {
            throw new DomainException('CSV file missing or unreadable.');
        }
        $zone = new DateTimeZone('Pacific/Auckland');
        $header = null;
        $line = 0;
        try {
            foreach (self::records($file) as $cells) {
                if ($header === null) {
                    $header = array_map('trim', $cells);
                    $missing = array_diff(self::FIELDS, $header);
                    if ($missing || count(array_unique($header)) !== count($header)) {
                        throw new DomainException('Duplicate headers or missing columns: ' . implode(', ', $missing));
                    }
                    continue;
                }
                $line++;
                if (count($cells) > count($header)) {
                    throw new DomainException("Too many columns in data row $line.");
                }
                $raw = array_combine($header, array_pad($cells, count($header), ''));
                $row = array_map('trim', $raw);
                $row['email'] = strtolower($row['email']);
                foreach (['first_name', 'last_name'] as $field) {
                    $row[$field] = trim(preg_replace('/\s+/u', ' ', $row[$field]));
                }
                $issues = self::validate($row, $zone);
                $reason = array_key_first($issues);
                $values = [];
                foreach (self::FIELDS as $field) {
                    $values[] = $reason && str_ends_with($field, '_at') ? null : $row[$field];
                }
                yield [$line, ...$values, $reason, implode(' | ', $issues), json_encode((object) $raw, JSON_THROW_ON_ERROR)];
            }
            if (!$line) {
                throw new DomainException('Expected a CSV header and at least one data row.');
            }
        } finally {
            fclose($file);
        }
    }

    private static function records($file): Generator
    {
        if (fread($file, 3) !== "\xEF\xBB\xBF") {
            rewind($file);
        }
        $buffer = '';
        $number = 0;
        while (($part = fgets($file, 65538)) !== false) {
            $buffer .= $part;
            if (strlen($buffer) > 65536 || str_contains($buffer, "\0")) {
                throw new DomainException('Invalid or oversized CSV record ' . ($number + 1));
            }
            if (substr_count($buffer, '"') % 2) {
                continue;
            }
            $record = rtrim($buffer, "\r\n");
            $buffer = '';
            if ($record === '') {
                continue;
            }
            ++$number;
            if (!mb_check_encoding($record, 'UTF-8')
                || !preg_match('/^(?:"[^"]*+(?:""[^"]*+)*+"|[^",]*+)(?:,(?:"[^"]*+(?:""[^"]*+)*+"|[^",]*+))*+$/D', $record)
            ) {
                throw new DomainException("Malformed CSV record $number. Check quoting and UTF-8 encoding.");
            }
            yield str_getcsv($record, ',', '"', '');
        }
        if ($buffer !== '' || !feof($file)) {
            throw new DomainException('Incomplete or unreadable CSV record ' . ($number + 1));
        }
    }

    private static function validate(array &$row, DateTimeZone $zone): array
    {
        $issues = [];
        $missing = array_filter(self::FIELDS, static fn($key) => $row[$key] === '');
        if ($missing) {
            $issues['missing_field'] = 'Required: ' . implode(', ', $missing);
        }
        if ($row['email'] !== '' && !filter_var($row['email'], FILTER_VALIDATE_EMAIL)) {
            $issues['invalid_email'] = 'Invalid email';
        }
        $invalid = [];
        if (!in_array($row['role'], ['', 'student', 'teacher', 'assistant'], true)) {
            $invalid[] = 'role';
        }
        if (!in_array($row['status'], ['', 'active', 'suspended'], true)) {
            $invalid[] = 'status';
        }
        if (strlen($row['course_code']) > 512) {
            $invalid[] = 'course_code';
        }
        if ($invalid) {
            $issues['missing_field'] = trim(($issues['missing_field'] ?? '') . ' Invalid: ' . implode(', ', $invalid));
        }
        $bad = [];
        foreach (['starts_at', 'ends_at', 'source_updated_at'] as $field) {
            $value = $row[$field];
            if ($value === '') {
                continue;
            }
            if (strlen($value) === 16) {
                $value .= ':00';
            }
            [$whole, $fraction] = array_pad(explode('.', $value, 2), 2, '0');
            $date = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:s', $whole, $zone);
            if (!$date || $date->format('Y-m-d\TH:i:s') !== $whole || $date->format('Y') === '0000'
                || !preg_match('/^[0-9]{1,6}$/D', $fraction)
            ) {
                $bad[] = $field;
                continue;
            }
            $row[$field] = $date->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s')
                . '.' . str_pad($fraction, 6, '0');
        }
        if ($bad) {
            $issues['bad_date'] = 'Invalid Auckland time: ' . implode(', ', $bad);
        }
        if (!array_intersect(['starts_at', 'ends_at'], [...$missing, ...$bad]) && $row['ends_at'] < $row['starts_at']) {
            $issues['ends_before_start'] = 'End before start';
        }
        return $issues;
    }
}
