# Enrolment Sync decisions

## Source of truth and deletion

An export represents the entire population of one dedicated database schema. A clean, non-empty snapshot removes absent (email, course) keys. This also applies to a one-row file. Never use a partial export with a database that should retain other courses. The CSV has no snapshot timestamp, tenant or scope, so we cannot infer whether an absence is newer. The per-record timestamp protects only keys present in both sources. A file with validation failures or conflicting roles cannot establish absence reliably. It updates valid rows but suppresses removals. Repeated and stale rows retain a known key. An empty file or malformed structure fails atomically.

Removals have no input line. The UI, MCP counts and text CLI report them separately. The fixed JSON CLI contract includes only the five input actions. Use text dry run to inspect removals before a CLI apply.

## Ordering and identity

Email is trimmed and lowercased. The course code is trimmed and case sensitive. Each enrolment has a single role. Names retain accents, punctuation and case, with whitespace collapsed. Names are stored on each enrolment because a person may have differing names or source timestamps across courses. A changed role in a later file is an update. An equal timestamp allows corrections. A strictly older value is skipped.

Validate first. Among valid records, differing roles for the same identity and course make every matching record a conflict, including duplicates. Otherwise the first valid row wins. Compare later timestamps to that winner for stale versus duplicate. A valid, non-stale first row gets reason ok for create, update and unchanged.

## File interpretation

Use comma-delimited UTF-8, optional BOM, double-quoted fields, doubled quotes, CRLF or LF, including embedded newlines. Skip physically blank lines. Count logical data records starting at one. Headers can be reordered. Preserve unknown columns like notes in rejects and ignore them for storage. Reject missing or duplicate headers. Pad short rows with empty cells, abort on extra cells, unbalanced quotes, NUL, invalid UTF-8 or records over 64 KiB. Email validation follows PHP FILTER_VALIDATE_EMAIL. Course codes are limited to 512 bytes to bound primary key width.

All nine fields are required. The fixed reason vocabulary has no invalid enum code, so missing_field covers missing valid roles, statuses and out-of-bounds course codes. The UI and rejects include details. CLI JSON reports one primary reason, prioritising missing required values, email, unsupported values, date and range. Rejects include skipped and conflicting records with formula-like cells prefixed by an apostrophe for spreadsheet review.

Interpret Auckland local ISO dates with T, minutes, optional seconds and up to six fractional digits. Reject offsets, impossible dates and skipped daylight-saving hours. For an ambiguous autumn hour use PHP's Pacific/Auckland timezone resolution. Equal start and end are valid. Store timestamptz and compare in UTC.

## Processing and trade-offs

Use temporary tables and batched PostgreSQL COPY. A dry run rolls back all staging, leaving no durable database changes. It requires temporary table privileges. Window functions classify groups before comparing existing rows. A shared table lock stabilises previews. A share row exclusive lock serialises applies. Requests time out rather than wait indefinitely for locks. Database work and temporary disk grow with file size. One import at a time is a simple trade-off for this exercise.

HTTP and MCP store private local preview artefacts outside the web root. Tokens expire after one hour and cleanup runs on subsequent requests. Apply checks token, path, file hash, destination and a digest including stored values under lock. CLI is a direct batch interface. The UI reads pages of 25 from disk, so late pages cost a sequential scan. The local PHP server is for a single trusted operator. A multi-user deployment would need authentication, authorisation, shared storage and background processing.

## Setup scope

Compose builds React with Node 22 and copies the production assets into the PHP image. Serving both on one origin avoids a separate development server and proxy. The starter database uses a private PostgreSQL 16 volume. Compose settings use the SYNC_ prefix to isolate the demo from native DB_* credentials. An allowlist keeps local secrets and previews out of the build context. Native startup remains available for local PHP or Supabase development.
