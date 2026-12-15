# Test and demonstrate the CLI, HTTP API and MCP

All three interfaces run the same import core. Use the CLI for scripts, HTTP for a browser or another service, and MCP for an AI client. The native setup reads the project-root `.env` unless process environment variables override it.

## Docker alternative

Run `docker compose up` in the repository root. Use the following substitutions for the native examples below.

| Interface | Compose equivalent |
| --- | --- |
| CLI | Prefix each PHP command with `docker compose exec api`. The bundled sample is already available at `sample/enrolments_sample.csv`. |
| HTTP | Use `http://127.0.0.1:8080/api` as the base URL. Upload the host CSV as usual. |
| MCP | Run `docker compose exec -T api php bin/mcp` with the repository as working directory. The -T flag keeps stdin and stdout suitable for JSON-RPC. |

For another CSV, copy it with `docker compose cp ./export.csv api:/app/sample/export.csv` and ensure the container user can read it. Files copied this way disappear when the container is replaced. The database lives in a separate named volume.

**Preview first.** Applying a clean file can delete enrolments absent from the snapshot. Use a dedicated test database for write demonstrations. Each walkthrough assumes an empty table at the start. If you apply the sample through one interface, subsequent previews on the same database will show 32 unchanged rows.

## Start here

Open PowerShell 7. The paths below match the prepared Windows machine. For another checkout use its root and PHP 8.4 installation. See [native setup](../README.md#native-setup) and [Supabase credentials](SUPABASE.md).

~~~powershell
Set-Location E:\moodle\starter\enrolment-sync
$env:Path = "E:\moodle\runtime\php;$env:Path"
php bin/check-db
~~~

Check the reported host and PostgreSQL version. For a new database run `php bin/sync create-schema` once. That command creates the application schema and table. It does not import data.

### Verified results

| Interface | Supabase PostgreSQL 17.12 | Local PostgreSQL 16.16 |
| --- | --- | --- |
| CLI | Text and JSON dry runs. Verified all 36 row decisions. | Also checked errors, applied a name change and repeated the import. |
| HTTP | Multipart preview, both pages, conflicts, CSV rejects and missing client header. | Also applied 32 creates and rejected missing, mismatched and reused tokens. |
| MCP | Stdio initialization, tool discovery and preview. | Also applied a one-row update and refused missing, stale, reused and wrong-file tokens. |

The hosted table contained zero rows before and after the checks. All write checks ran against the local disposable database. The MCP test used a JSON-RPC client over real stdin and stdout. No third-party AI account was needed.

| Sample data row | Result | Reason |
| --- | --- | --- |
| 5 | skip | invalid_email |
| 10 | skip | missing_field |
| 15 and 16 | conflict | role_conflict_in_file |
| Other 32 rows | create | ok |

Data row 1 is the first row after the header. Four rows appear in the reject download.

## 1. CLI

~~~powershell
php bin/sync import --file sample/enrolments_sample.csv --dry-run --format=text
$json = php bin/sync import --file sample/enrolments_sample.csv --dry-run --format=json
($json | ConvertFrom-Json).rows | Group-Object action | Select-Object Name, Count
~~~

The JSON response has one `rows` array. Each entry has exactly `line`, `action` and `reason`. The first entry on an empty database is `{"line":1,"action":"create","reason":"ok"}`. Use text mode to review removals as well. A failing command writes to stderr and returns a nonzero exit code.

**Optional write** — After reviewing the target and preview, omit `--dry-run` to commit. CLI apply runs immediately without a token.

~~~powershell
php bin/sync import --file sample/enrolments_sample.csv
php bin/sync import --file sample/enrolments_sample.csv --dry-run
~~~

The repeat preview should show 32 unchanged, two skips and two conflicts.

## 2. HTTP API

If the app is running on port 8090, use it directly. Otherwise run `.\start.ps1` from the root in a separate PowerShell window. Keep the server bound to loopback. The client header is a request check, not user authentication.

| Request | Input | Response |
| --- | --- | --- |
| POST /api/preview | Multipart file field named file | token, counts and first 25 rows |
| GET /api/rows | Preview token, optional page and filter | Array of up to 25 rows, starting at page 1 |
| GET /api/rejects | Preview token | CSV with line, reason, detail and original columns |
| POST /api/apply | Preview token, no body | applied and counts |

Run these commands in the same session. They keep the token in memory. The download goes to a new temporary file.

~~~powershell
$base = 'http://127.0.0.1:8090/api'
$headers = @{ 'X-Sync-Client' = 'local' }
$file = Get-Item .\sample\enrolments_sample.csv
$preview = Invoke-RestMethod "$base/preview" -Method Post -Headers $headers -Form @{file=$file}
$preview.counts
$headers['X-Preview-Token'] = $preview.token
Invoke-RestMethod "$base/rows?page=2" -Headers $headers
Invoke-RestMethod "$base/rows?filter=conflict" -Headers $headers
$rejects = New-TemporaryFile
Invoke-WebRequest "$base/rejects" -Headers $headers -OutFile $rejects.FullName
Import-Csv $rejects.FullName | Select-Object line, reason, detail
~~~

On an empty database page 2 has 11 rows. The conflict filter returns rows 15 and 16. To review removals, request `/api/rows?filter=remove`.

**Optional write** — Once you have reviewed the preview and confirmed the database, send the same HTTP token.

~~~powershell
Invoke-RestMethod "$base/apply" -Method Post -Headers $headers
~~~

Expect `applied` to be true. Missing headers, invalid files and expired or used apply tokens return HTTP 400 with a JSON error. For HTTP 500 check database connectivity and the schema. Never commit a token or include it in a URL.

## 3. MCP for an AI demonstration

1. Open [mcp.example.json](../mcp.example.json). Merge the enrolment-sync entry into the client's stdio server configuration. Preserve existing servers. Adjust the absolute paths if you moved PHP or the checkout.
2. Restart the MCP client. The command launches PHP with the absolute path to `bin/mcp`. No HTTP server is needed. The only files it can import are CSV filenames directly inside the configured `SYNC_IMPORT_DIR`. The default folder is `sample`.
3. Verify discovery lists **preview_import** and **apply_import**. Keep the client's write approval enabled.

**Demo prompt**

> Use enrolment-sync to preview enrolments_sample.csv. Show the counts, explain the conflicts and tell me how many records would be removed. Wait for my approval before applying.

The first call uses `preview_import` with these arguments.

~~~json
{"file":"enrolments_sample.csv"}
~~~

The tool returns JSON in `result.content[0].text`. Parse it to read `counts`, `rows` and `token`. The response contains the first 25 rows only. Use the HTTP UI for a complete review when needed. Perform a fresh MCP preview if the data changes.

**Optional write** — After approval, the client calls `apply_import` with the original filename and the token from its own MCP preview.

~~~json
{"file":"enrolments_sample.csv","token":"TOKEN_FROM_MCP_PREVIEW"}
~~~

A successful apply consumes the token. Tokens expire after one hour. A changed file, changed plan, different filename or HTTP upload token requires another MCP preview. Tool errors set `result.isError` to true. The token proves sequencing only. The client must still obtain human approval for writes.

## Repeat the automated tests

Node 22 and PHP 8.4 are sufficient. [tests/interfaces.mjs](../tests/interfaces.mjs) starts its own PHP HTTP server on 127.0.0.1:18092 and an MCP subprocess, then shuts them down. It uses the supplied sample and compares outcomes across the three interfaces.

**Hosted preview only** — Requires an existing, empty application table. The test stops if the table contains data. Keep that data intact and use the local suite instead.

~~~powershell
node tests/interfaces.mjs --preview-only
~~~

**Local write suite** — This resets only the enrolments table in the disposable `sync_test` database on loopback. The supplied local environment file is outside the checkout. For another machine, provide the port, user, password and SSL mode of a local test server in a private env file and create sync_test first.

~~~powershell
node --env-file=../../runtime/local.env tests/interfaces.mjs --local
~~~

The local test creates 32 records via HTTP, changes Linh to Marina via MCP, restores Linh via CLI and verifies the second import leaves 32 unchanged. Failed assertions return a nonzero exit code. Run this suite separately from other tests that use sync_test.
