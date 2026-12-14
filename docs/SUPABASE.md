# Connect Enrolment Sync to Supabase

The PHP web server, CLI and MCP server read the same project-root .env file. The browser needs no database credentials. Use a dedicated project for this demo. A complete, valid snapshot can remove rows absent from the CSV in enrolment_sync.enrolments.

## 1. Create the project once

Open the [Supabase dashboard](https://supabase.com/dashboard), choose your organization and click **New project**. If you already created **enrolment-sync**, open it and skip to step 2.

- Name the project **enrolment-sync**. Check the plan and region before creating it. The prepared form uses Free, Auto region and default Postgres. The optional Data API can stay disabled because PHP connects through PostgreSQL.
- Under **Database password**, choose **Generate a password** or set a strong password yourself. Save it in your password manager **before** clicking **Create new project**. This is the value for DB_PASSWORD.
- Wait for the project to finish provisioning. If Supabase requests a paid upgrade, check your project quota before proceeding.

## 2. Find the connection values

Inside the project, click **Connect** at the top of the page. Select **Session pooler** as the connection method. Use the PostgreSQL connection string. Session mode supports the session settings used by this application and works over IPv4.

~~~text
postgresql://postgres.PROJECT_REF:[YOUR-DATABASE-PASSWORD]@POOLER_HOST:5432/postgres
~~~

| .env field | Where to get it |
| --- | --- |
| DB_HOST | Copy the hostname between @ and the port. Include the complete pooler hostname. Omit the protocol and port. |
| DB_PORT | Use the number after the host, normally 5432 for Session pooler. Port 6543 selects transaction mode. |
| DB_NAME | Copy the database name after the final slash, usually postgres. |
| DB_USER | Copy the entire username before the password separator, including postgres. and the project reference. The organization ID is different. |
| DB_PASSWORD | Use the password saved during creation. The placeholder in Connect is never the password. |
| DB_SSLMODE | Set require for encrypted transport. For server identity verification, configure the trusted root certificate in libpq and use verify-full. |

**Forgot the password?** Supabase cannot show the original password after creation. Check your password manager first. In the correct project, use **Connect → Reset database password** or **Database Settings → Database access → Password access**. Resetting invalidates the previous password for other clients too. Update every dependent app.

## 3. Edit the private file

Open **E:\moodle\starter\enrolment-sync\.env** in your editor. Replace the six existing values. Leave .env.example unchanged. Substitute the three placeholders below with your own data.

~~~ini
DB_HOST=POOLER_HOST
DB_PORT=5432
DB_NAME=postgres
DB_USER=postgres.PROJECT_REF
DB_PASSWORD=YOUR_SAVED_PASSWORD
DB_SSLMODE=require
~~~

Use plain values without quotes, brackets or trailing comments. Enter the original password directly because this file stores separate fields, not a URI. Keep the file out of Git, chat and screenshots. Do not use your dashboard login, a publishable key or a service role key. Environment variables with matching names override the file.

## 4. Check the connection and preview safely

Open PowerShell in the project. Run the first command block before making database changes.

~~~powershell
Set-Location E:\moodle\starter\enrolment-sync
$php = 'E:\moodle\runtime\php\php.exe'
& $php bin/check-db
~~~

Confirm the reported host matches the session pooler host in Connect. If you see 127.0.0.1 you are still on local PostgreSQL. After verifying the target, create the application schema and preview the sample.

~~~powershell
& $php bin/sync create-schema
& $php bin/sync import --file sample/enrolments_sample.csv --dry-run
~~~

Expect **Schema ready** followed by 32 creates, 2 skips and 2 conflicts on an empty database. The dry run saves no enrolments. Open [Enrolment Sync](http://127.0.0.1:8090) if the server is running, or run **.\start.ps1**. Start a new preview after switching databases. Use the local database for the large test suite.

## Troubleshooting

- **Connection failed** — Check that provisioning finished, the project is active and the host and full username came from the same Session pooler entry. Check the password without printing it.
- **Wrong database** — Restart any clients with old DB_* environment overrides. To return to local development on this prepared PC, preserve your Supabase values privately and restore the local settings from E:\moodle\runtime\local.env into the project .env.
- **Different PostgreSQL version** — The connection check prints the actual server version. The challenge targets PostgreSQL 16. Keep the local PostgreSQL 16 verification available if the hosted version differs.

[Supabase connection and password instructions](https://supabase.com/docs/guides/database/connecting-to-postgres#get-your-connection-string) · [Session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres#pooler-session-mode)
