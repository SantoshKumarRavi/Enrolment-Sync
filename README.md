# Enrolment Sync

Preview and reconcile a complete student information system CSV with PostgreSQL. The React UI, HTTP API, PHP CLI and MCP server share one transactional import core.

**Use a dedicated database or project.** A clean full snapshot deletes enrolments missing from the export in enrolment_sync.enrolments. Use the text preview or the UI before applying. Test with synthetic students only when connecting external AI clients.

## Submission documents

Start with the [one-page decisions and AI summary](docs/pdf/Decisions-and-AI.pdf). The [system design](docs/pdf/System-Design.pdf) includes architecture diagrams, the data model, interface contracts, performance measurements and verification results.

PDF copies of the repository guides are available for [setup and usage](docs/pdf/README.pdf), [technical decisions](docs/pdf/DECISIONS.pdf) and [AI usage](docs/pdf/AI_USAGE.pdf).

## Docker quick start

Start Docker Desktop in Linux container mode or use Docker Engine with Compose v2 or later. From the repository root run the following command. No .env file, host PHP, Node or PostgreSQL installation is needed.

~~~sh
docker compose up
~~~

Open http://127.0.0.1:8080 once the PHP server starts. Node 22 builds the React UI during image creation. Compose waits for PostgreSQL 16, then PHP 8.4 creates the schema and serves the UI and API. Use another terminal for the following checks.

~~~sh
docker compose ps
docker compose exec api php bin/check-db
docker compose exec api php bin/sync import --file sample/enrolments_sample.csv --dry-run
~~~

The first preview on an empty database reports 32 creates, two skips and two conflicts. Use the web page to apply or omit --dry-run to apply from the CLI. HTTP examples use the same routes on port 8080. To launch MCP from the repository root, use docker compose exec -T api php bin/mcp as the stdio command.

The database has no published host port. Its named volume survives docker compose down. Preview files live in the app container and disappear when it is removed. Run docker compose up --build after editing the code. To change the host port set SYNC_PORT. For a new database volume, SYNC_DB_NAME, SYNC_DB_USER and SYNC_DB_PASSWORD override the local demo defaults. Native DB_* values never select the container database.

For an automated smoke test with Node 22 on the host, run `node tests/docker.mjs` while Compose is running. It checks the production assets, CLI, HTTP API, rejects and MCP with preview requests. On a fresh disposable stack, `node tests/docker.mjs --apply-sample` also writes 32 sample enrolments and verifies that a second preview finds them unchanged.

## Native setup

Use PHP 8.4 with pdo_pgsql and mbstring, PostgreSQL 16, Node 22 and npm. No Composer dependencies.

On the prepared Windows workspace, open PowerShell in the project directory. Check the private .env for the intended database. The launcher uses the portable PHP and PostgreSQL binaries in ../../runtime, starts the local cluster for a loopback configuration if needed, creates the schema and serves the built UI.

~~~powershell
Set-Location E:\moodle\starter\enrolment-sync
$env:Path = "E:\moodle\runtime\php;$env:Path"
.\start.ps1
~~~

Open http://127.0.0.1:8090 and download the sample. Against an empty database expect 32 creates, two skips and two conflicts. Review the rows, download rejects and apply. Repeat the upload to see 32 unchanged. Ctrl+C stops the foreground PHP server. The database stays running.

For a fresh checkout, create a PostgreSQL database with a role able to create schemas and temporary tables. Copy .env.example to .env, adjust the port, user and password, then run from the project root. Rebuild the frontend after UI edits.

~~~sh
npm --prefix web ci
npm --prefix web run build
php bin/sync create-schema
php -d display_errors=0 -d upload_max_filesize=128M -d post_max_size=130M -d max_execution_time=300 -S 127.0.0.1:8090 -t web/dist public/index.php
~~~

For live frontend development keep the PHP server running and use npm --prefix web run dev in another terminal. Vite proxies /api to port 8090.

## Database configuration and Supabase

[Find each credential and test the connection](docs/SUPABASE.md)

The root .env uses plain KEY=value lines without quotes or URI encoding. Process environment variables override the file. Keep credentials out of Git. For Supabase use the database connection details from a dedicated project's Connect panel. Use the session pooler or direct connection to support session settings, temporary tables and COPY. Use the database password, never an API key.

~~~ini
DB_HOST=your-session-pooler-host
DB_PORT=5432
DB_NAME=postgres
DB_USER=postgres.your-project-reference
DB_PASSWORD=your-database-password
DB_SSLMODE=require
~~~

Use the exact host, port and username supplied for your connection. For certificate verification configure the trusted root for libpq and use verify-full. Run php bin/sync create-schema after changing databases and preview again. The schema is enrolment_sync. Keep it outside exposed API schemas. Hosted quotas, statement timeouts and network latency can affect large runs. The local test DB must be on loopback.

## CLI

See the [CLI, HTTP and MCP walkthrough](docs/INTERFACES.md) for runnable PowerShell examples, expected results, a demo prompt and automated interface checks.

~~~sh
php bin/sync create-schema
php bin/sync import --file sample/enrolments_sample.csv --dry-run
php bin/sync import --file sample/enrolments_sample.csv --dry-run --format=json
php bin/sync import --file sample/enrolments_sample.csv --format=text
~~~

Omitting --dry-run applies the snapshot. JSON prints exactly one rows array of line, action and reason. Only text output shows absent database keys. Failures go to stderr with a nonzero status.

## HTTP

Use the local server only. Include X-Sync-Client set to local on every request. Keep the token private and put it in X-Preview-Token after preview.

| Method | Path | Input and result |
| --- | --- | --- |
| POST | /api/preview | Multipart field file returns token, counts and first 25 rows |
| GET | /api/rows?page=1&filter=conflict | One page, omit filter for all actions |
| GET | /api/rejects | Download rejects.csv |
| POST | /api/apply | Recheck preview, apply once and return counts |

The server needs a writable var directory beside src. Uploaded files, result pages and rejects can contain personal data. They expire after one hour and are removed on subsequent preview service requests. Keep this directory private. Use a trusted local machine.

## MCP demonstration

See mcp.example.json for this Windows workspace. Merge the server entry into a client that supports stdio MCP. Adjust absolute paths on other machines. Use php bin/mcp as the command in clients with separate command and argument fields. The server reads the project's .env independently of the client working directory. SYNC_IMPORT_DIR is a process environment variable and defaults to sample. Only direct CSV filenames inside that folder are accepted.

1. Ask the client to call preview_import with {"file":"enrolments_sample.csv"} and explain the counts and first 25 rows. Ask it to wait for your decision.
2. Check the removal count. Use the UI for a full paginated review of large files.
3. To commit the change, ask for apply_import with {"file":"enrolments_sample.csv","token":"TOKEN_FROM_PREVIEW"}. A new preview is needed after expiry, successful use or a change to the file or plan.

A token enforces preview sequencing. It cannot establish that a human read the results. Keep client approval enabled for the write tool.

## Verification

Create a separate local database named sync_test on 127.0.0.1 using the configured database role. Tests truncate its enrolment table. The prepared workspace already contains this database. Run the suites sequentially from the root.

~~~sh
php tests/run.php
php -d memory_limit=128M tests/run.php --large
npm --prefix web run build
cd web
npx playwright install chromium
cd ..
node web/check.mjs
~~~

The browser test can use CHROME_PATH pointing at an existing Chromium executable. It reruns the small PHP suite, tests MCP over stdio, starts an isolated PHP server on port 18091 and exercises upload, field diffs, filters, pagination, reject download, apply and mobile width. The large test applies 200,000 generated rows then previews the same export. It reports PHP allocator memory, excluding database and process overhead.

## Code walkthrough

- src/Csv.php reads bounded records, normalises names, checks local times and emits validation details.
- src/Import.php stages batches using COPY, locks the target and streams a deterministic plan through a callback.
- src/plan.sql separates invalid records and uses window functions to classify each group. src/apply.sql reconciles the target in the same transaction.
- src/Preview.php manages token validation, field changes, pagination and rejects. bin/sync, public/index.php and bin/mcp adapt the core to each interface.
- web/src/main.tsx presents upload, preview and results. See DECISIONS.md for ambiguous cases and AI_USAGE.md for development assistance.
