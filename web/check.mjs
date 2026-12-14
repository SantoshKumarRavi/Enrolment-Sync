import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, copyFileSync, appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
process.env.DB_NAME = "sync_test";
execFileSync("php", ["tests/run.php"], { stdio: "inherit" });
mkdirSync("var", { recursive: true });
const file = "enrolments_sample.csv";
copyFileSync("sample/" + file, "var/" + file);
process.env.SYNC_IMPORT_DIR = process.cwd() + "/var";
const mcp = spawn("php", ["bin/mcp"], { stdio: ["pipe", "pipe", "inherit"] });
const lines = createInterface({ input: mcp.stdout })[Symbol.asyncIterator]();
let id = 0;
async function rpc(method, params = {}) {
  mcp.stdin.write(
    JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) + "\n",
  );
  const response = JSON.parse((await lines.next()).value);
  assert.equal(response.id, id);
  return response.result;
}
const tool = (name, token) =>
  rpc("tools/call", { name, arguments: { file, token } });
const preview = async () =>
  JSON.parse((await tool("preview_import")).content[0].text);
try {
  assert.ok((await rpc("initialize")).capabilities.tools);
  assert.equal((await rpc("tools/list")).tools.length, 2);
  assert.ok((await tool("apply_import")).isError);
  const first = await preview();
  appendFileSync("var/" + file, "\n");
  assert.ok((await tool("apply_import", first.token)).isError);
  const second = await preview();
  const third = await preview();
  assert.ok(
    JSON.parse((await tool("apply_import", second.token)).content[0].text)
      .applied,
  );
  assert.ok((await tool("apply_import", second.token)).isError);
  assert.ok((await tool("apply_import", third.token)).isError);
  console.log(
    "PASS MCP discovery, missing token, changed CSV, apply, replay and stale preview",
  );
} finally {
  mcp.stdin.end();
}

const server = spawn(
  "php",
  ["-S", "127.0.0.1:18091", "-t", "web/dist", "public/index.php"],
  { stdio: ["ignore", "ignore", "pipe"] },
);
let browser;
try {
  await new Promise((resolve, reject) =>
    server.stderr.once("data", (data) =>
      String(data).includes("started")
        ? resolve()
        : reject(Error(String(data))),
    ),
  );
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 820 },
  });
  page.setDefaultTimeout(7000);
  page.on("pageerror", console.error);
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("http://127.0.0.1:18091");
  await page.getByText("Choose file").waitFor();
  await page.screenshot({ path: "var/home.png" });
  await page.locator("input").setInputFiles({
    name: file,
    mimeType: "text/csv",
    buffer: Buffer.from(
      readFileSync("sample/" + file, "utf8").replace("Linh,", "Marina,"),
    ),
  });
  await page.getByText("Apply import").waitFor();
  await page.getByText("View fields").first().click();
  await page.getByText("Linh → Marina").waitFor();
  await page.getByLabel("Next page").click();
  await page.getByText("user36@example.com").waitFor();
  await page.getByRole("button", { name: /conflict/i }).click();
  await page.getByText("Multiple roles").first().waitFor();
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.screenshot({ path: "var/review.png" });
  const pending = page.waitForEvent("download");
  await page.getByText("Rejects (4)").click();
  const download = await pending;
  assert.equal(
    readFileSync(await download.path(), "utf8")
      .trim()
      .split("\n").length,
    5,
  );
  await page.getByText("Apply import").click();
  await page.getByText("Import complete").waitFor();
  await page.getByText(/1 change applied/).waitFor();
  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.getByText("New import").click();
  await page.getByText("Choose file").waitFor();
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  console.log("PASS upload, pagination, filter, rejects, apply, mobile widths");
} finally {
  await browser?.close();
  server.kill();
}
