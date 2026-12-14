import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const mode = process.argv[2];
assert.ok(
  ["--preview-only", "--local"].includes(mode),
  "Choose --preview-only or --local",
);
const local = mode === "--local";
const php = (...args) =>
  execFileSync("php", args, { encoding: "utf8", timeout: 60000 });
const sql = (query) =>
  php(
    "-r",
    'require "src/bootstrap.php";echo database()->query($argv[1])->fetchColumn();',
    query,
  );
const count = () =>
  Number(sql("SELECT count(*) FROM enrolment_sync.enrolments"));
if (local) {
  process.env.DB_HOST = "127.0.0.1";
  process.env.DB_NAME = "sync_test";
  assert.equal(
    sql("SELECT current_database() || '@' || host(inet_server_addr())"),
    "sync_test@127.0.0.1",
  );
  assert.match(php("bin/sync", "create-schema"), /Schema ready/);
  php(
    "-r",
    'require "src/bootstrap.php";database()->exec("TRUNCATE enrolment_sync.enrolments");',
  );
}
assert.equal(
  count(),
  0,
  "This sample test expects an empty table. Leave existing data intact.",
);
const file = "enrolments_sample.csv";
const sample = "sample/" + file;
const csv = readFileSync(sample, "utf8");
const args = ["bin/sync", "import", "--file", sample];
const expected = {
  create: 32,
  update: 0,
  unchanged: 0,
  skip: 2,
  conflict: 2,
  remove: 0,
};
const cli = JSON.parse(php(...args, "--dry-run", "--format=json"));
assert.deepEqual(Object.keys(cli), ["rows"]);
assert.equal(cli.rows.length, 36);
for (const [i, row] of cli.rows.entries()) {
  const reason =
    {
      5: "invalid_email",
      10: "missing_field",
      15: "role_conflict_in_file",
      16: "role_conflict_in_file",
    }[i + 1] || "ok";
  assert.deepEqual(row, {
    line: i + 1,
    action:
      reason === "ok"
        ? "create"
        : reason === "role_conflict_in_file"
          ? "conflict"
          : "skip",
    reason,
  });
}
assert.deepEqual(
  JSON.parse(
    php(...args, "--dry-run", "--format=text")
      .trim()
      .split("\n")
      .at(-1),
  ),
  expected,
);
assert.equal(count(), 0);
if (local) {
  for (const bad of [["--bogus"], ["--file", "missing.csv"]]) {
    const error = spawnSync("php", ["bin/sync", "import", ...bad], {
      encoding: "utf8",
    });
    assert.equal(error.status, 1);
    assert.match(error.stderr, /Usage|missing or unreadable/);
  }
}
console.log(
  "PASS CLI text and exact JSON dry runs, all 36 outcomes, no writes",
);

const folder = mkdtempSync(join(tmpdir(), "sync-interfaces-"));
writeFileSync(join(folder, file), csv);
const changed = csv.replace("Linh,", "Marina,");
writeFileSync(join(folder, "changed.csv"), changed);
const mcp = spawn("php", ["bin/mcp"], {
  env: { ...process.env, SYNC_IMPORT_DIR: folder },
  stdio: ["pipe", "pipe", "inherit"],
});
const lines = createInterface({ input: mcp.stdout })[Symbol.asyncIterator]();
let id = 0;
async function call(method, params = {}) {
  mcp.stdin.write(
    JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) + "\n",
  );
  const { value } = await lines.next();
  const response = JSON.parse(value);
  assert.equal(response.id, id);
  assert.equal(response.jsonrpc, "2.0");
  assert.ok(response.result);
  return response.result;
}
const tool = (name, file, token) =>
  call("tools/call", { name, arguments: { file, token } });
function payload(result) {
  assert.ok(!result.isError, result.isError ? result.content[0].text : "");
  return JSON.parse(result.content[0].text);
}
const server = spawn(
  "php",
  [
    "-d",
    "display_errors=0",
    "-S",
    "127.0.0.1:18092",
    "-t",
    "public",
    "public/index.php",
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);
const ready = new Promise((resolve, reject) =>
  server.stderr.once("data", (data) =>
    String(data).includes("started") ? resolve() : reject(Error(String(data))),
  ),
);
async function http(
  path,
  { token, contents, status = 200, header = true } = {},
) {
  const headers = {};
  if (header) headers["X-Sync-Client"] = "local";
  if (token) headers["X-Preview-Token"] = token;
  let body;
  if (contents !== undefined) {
    body = new FormData();
    body.append("file", new Blob([contents], { type: "text/csv" }), file);
  }
  const r = await fetch("http://127.0.0.1:18092/api/" + path, {
    headers,
    body,
    method: body || path === "apply" ? "POST" : "GET",
    signal: AbortSignal.timeout(60000),
  });
  assert.equal(r.status, status, path);
  if (path === "rejects") {
    assert.match(r.headers.get("content-disposition"), /rejects\.csv/);
    return r.text();
  }
  const result = await r.json();
  if (status !== 200) assert.ok(result.error);
  return result;
}
try {
  await ready;
  const init = await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "sync-test", version: "1" },
  });
  assert.equal(init.protocolVersion, "2025-06-18");
  mcp.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  assert.deepEqual(
    (await call("tools/list")).tools.map((x) => x.name),
    ["preview_import", "apply_import"],
  );
  const preview = payload(await tool("preview_import", file));
  assert.deepEqual(preview.counts, expected);
  assert.equal(preview.rows.length, 25);
  assert.match(preview.token, /^[a-f0-9]{64}$/);
  assert.equal(count(), 0);
  console.log("PASS MCP initialize, discovery, preview and no writes");
  const upload = await http("preview", { contents: csv });
  const { token } = upload;
  assert.deepEqual(upload.counts, expected);
  assert.deepEqual(upload.rows, preview.rows);
  const second = await http("rows?page=2", { token });
  assert.deepEqual(
    [...upload.rows, ...second].map(({ line, action, reason }) => ({
      line,
      action,
      reason,
    })),
    cli.rows,
  );
  assert.deepEqual(
    (await http("rows?filter=conflict", { token })).map((r) => r.line),
    [15, 16],
  );
  const rejects = (await http("rejects", { token })).trim().split(/\r?\n/);
  assert.match(rejects[0], /^line,reason,detail,email,/);
  assert.deepEqual(
    rejects.slice(1).map((s) => s.split(",").slice(0, 2)),
    cli.rows
      .filter((r) => r.action !== "create")
      .map((r) => [String(r.line), r.reason]),
  );
  await http("rows", { header: false, status: 400 });
  assert.equal(count(), 0);
  console.log(
    "PASS direct HTTP upload, 2 pages, conflict filter, 4 rejects, required header and no writes",
  );
  if (local) {
    await http("apply", { status: 400 });
    await http("apply", { token: preview.token, status: 400 });
    assert.equal((await tool("apply_import", file)).isError, true);
    assert.equal(
      (await tool("apply_import", "changed.csv", preview.token)).isError,
      true,
    );
    assert.equal(
      (await tool("apply_import", "../outside.csv", preview.token)).isError,
      true,
    );
    assert.equal(count(), 0);
    const saved = await http("apply", { token });
    assert.equal(saved.applied, true);
    assert.deepEqual(saved.counts, expected);
    assert.equal(count(), 32);
    await http("apply", { token, status: 400 });
    assert.equal(
      (await tool("apply_import", file, preview.token)).isError,
      true,
    );
    console.log(
      "PASS HTTP apply, missing and cross-interface tokens, replay, stale MCP preview",
    );
    const update = payload(await tool("preview_import", "changed.csv"));
    assert.equal(update.counts.update, 1);
    writeFileSync(join(folder, "changed.csv"), changed + "\n");
    assert.equal(
      (await tool("apply_import", "changed.csv", update.token)).isError,
      true,
    );
    writeFileSync(join(folder, "changed.csv"), changed);
    const fresh = payload(await tool("preview_import", "changed.csv"));
    assert.equal(
      payload(await tool("apply_import", "changed.csv", fresh.token)).applied,
      true,
    );
    const name = () =>
      sql(
        "SELECT first_name FROM enrolment_sync.enrolments WHERE email='user1@example.com'",
      );
    assert.equal(name(), "Marina");
    assert.equal(
      (await tool("apply_import", "changed.csv", fresh.token)).isError,
      true,
    );
    console.log(
      "PASS MCP file binding, changed file, persisted update and single use",
    );
    const restore = JSON.parse(php(...args, "--format=json"));
    assert.equal(restore.rows[0].action, "update");
    assert.equal(name(), "Linh");
    assert.equal(
      JSON.parse(php(...args, "--format=json")).rows.filter(
        (r) => r.action === "unchanged",
      ).length,
      32,
    );
    assert.equal(count(), 32);
    console.log(
      "PASS CLI apply, stored name restored, repeat import leaves 32 unchanged",
    );
  }
} finally {
  server.kill();
  mcp.stdin.end();
  rmSync(folder, { recursive: true, force: true });
}
