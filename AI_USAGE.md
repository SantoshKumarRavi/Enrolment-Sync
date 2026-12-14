# AI assistance

OpenAI Codex reviewed the brief and starter, proposed the architecture, implemented the PHP, SQL, React and MCP code, set up a local PostgreSQL instance, generated test cases and drafted this documentation. The candidate requested native setup, Supabase configuration and MCP support.

## A correction found in testing

The initial preview fingerprint included incoming rows and actions but omitted the stored values. A test previewed a name update, then changed the name in PostgreSQL before applying. The action still said update, so the old implementation incorrectly accepted the stale preview. The new test failed before the fix. The digest now includes the previous record, including for removals. The regression test in tests/run.php checks that the concurrent edit survives. The UI also shows the field differences.

The local tests use generated or starter data. A hosted Supabase connection has not been tested. The candidate should review the code and update this disclosure with any further work before submission.
