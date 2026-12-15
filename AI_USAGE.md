# AI assistance

OpenAI Codex reviewed the brief and starter, proposed the architecture, implemented the PHP, SQL, React and MCP code, set up a local PostgreSQL instance, generated test cases and drafted this documentation. The candidate requested native setup, Supabase configuration and MCP support.

## A correction found in testing

The initial preview fingerprint included incoming rows and actions but omitted the stored values. A test previewed a name update, then changed the name in PostgreSQL before applying. The action still said update, so the old implementation incorrectly accepted the stale preview. The new test failed before the fix. The digest now includes the previous record, including for removals. The regression test in tests/run.php checks that the concurrent edit survives. The UI also shows the field differences.

The local tests use generated or starter data. Codex also verified schema creation and the sample dry run on Supabase PostgreSQL 17.12 through the session pooler. The preview reported 32 creates, two skips and two conflicts, leaving the table empty. The full import, concurrency and 200,000-row checks ran locally on PostgreSQL 16.16.

Codex added a cross-interface test and ran CLI, direct HTTP and MCP previews on Supabase. The local write suite checked that changes made through each interface were visible to the others. See [the interface guide](docs/INTERFACES.md) for the commands and results.

Codex adapted the starter Compose file and wrote the Docker smoke test. The first build included the host's frontend dependencies in its context. The build log showed over 100 MB transferred. Restricting the input to source files and dependency manifests reduced the transfer to about 92 KB.
