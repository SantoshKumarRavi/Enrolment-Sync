import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));

function compose(args, input) {
  return execFileSync("docker", ["compose", ...args], {
    input,
    encoding: "utf8",
    timeout: 60000,
  }).trim();
}

const exec = ["exec", "-T", "api"];
const base = "http://" + compose(["port", "api", "8080"]);
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
compose([...exec, "test", "!", "-e", "/app/.env"]);
assert.match(
  compose([...exec, "php", "bin/check-db"]),
  /Connected to db .*PostgreSQL 16\./,
);

async function request(path, options) {
  const response = await fetch(base + path, options);
  assert.ok(response.ok, path + " failed with status " + response.status);
  return response;
}

const home = await (await request("/")).text();
const script = home.match(/src="(\/assets\/[^"]+\.js)"/);
assert.ok(script, "Missing production bundle");
assert.match(
  (await request(script[1])).headers.get("content-type"),
  /javascript/,
);

const file = "enrolments_sample.csv";
const body = new FormData();
body.append("file", await (await request("/sample.csv")).blob(), file);
const headers = { "X-Sync-Client": "local" };
const preview = await (
  await request("/api/preview", { method: "POST", headers, body })
).json();
const cli = () =>
  JSON.parse(
    compose([
      ...exec,
      "php",
      "bin/sync",
      "import",
      "--file",
      "sample/" + file,
      "--dry-run",
      "--format=json",
    ]),
  ).rows;
const rows = cli();
assert.equal(rows.length, 36);
assert.equal(preview.counts.skip, 2);
assert.equal(preview.counts.conflict, 2);
headers["X-Preview-Token"] = preview.token;
const second = await (await request("/api/rows?page=2", { headers })).json();
assert.deepEqual(
  [...preview.rows, ...second].map(({ line, action, reason }) => ({
    line,
    action,
    reason,
  })),
  rows,
);
const rejects = await (await request("/api/rejects", { headers })).text();
assert.equal(rejects.trim().split(/\r?\n/).length, 5);

const calls = [
  [
    "initialize",
    {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "compose-test", version: "1" },
    },
  ],
  ["notifications/initialized", {}],
  ["tools/call", { name: "preview_import", arguments: { file } }],
].map(([method, params], i) =>
  JSON.stringify({
    jsonrpc: "2.0",
    id: i === 1 ? undefined : i + 1,
    method,
    params,
  }),
);
const replies = compose([...exec, "php", "bin/mcp"], calls.join("\n") + "\n")
  .split("\n")
  .map((s) => JSON.parse(s));
assert.equal(replies[0].result.serverInfo.name, "enrolment-sync");
assert.deepEqual(
  JSON.parse(replies[1].result.content[0].text).counts,
  preview.counts,
);
console.log(
  "PASS Docker UI assets, PostgreSQL 16, CLI, HTTP, rejects and MCP",
  preview.counts,
);

if (process.argv.includes("--apply-sample")) {
  assert.equal(
    preview.counts.create,
    32,
    "Use a fresh disposable Compose project",
  );
  assert.equal(preview.counts.remove, 0);
  const saved = await (
    await request("/api/apply", { method: "POST", headers })
  ).json();
  assert.equal(saved.applied, true);
  assert.equal(cli().filter((row) => row.action === "unchanged").length, 32);
  console.log("PASS applied sample and verified 32 unchanged on repeat");
}
