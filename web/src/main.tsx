import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CloudUpload,
  Database,
  Download,
  FileSpreadsheet,
  Layers,
  LoaderCircle,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import "./style.css";

type Row = {
  line?: number;
  email: string;
  course_code: string;
  role?: string;
  action: string;
  reason: string;
  detail?: string;
  changes?: Record<string, [string | null, string | null]>;
};
type Preview = { rows: Row[]; counts: Record<string, number>; token: string };
const reasons: Record<string, string> = {
  invalid_email: "Invalid email",
  missing_field: "Missing or invalid field",
  bad_date: "Invalid local time",
  ends_before_start: "End before start",
  role_conflict_in_file: "Multiple roles",
  stale_source: "Older version",
  duplicate_in_file: "Duplicate row",
  absent_from_snapshot: "Missing from file",
  ok: "Valid record",
};

async function request(route: string, token = "", body?: FormData) {
  const response = await fetch("/api/" + route, {
    method: body || route === "apply" ? "POST" : "GET",
    body,
    headers: { "X-Sync-Client": "local", "X-Preview-Token": token },
  });
  if (!response.ok)
    throw new Error((await response.json()).error || "Request failed");
  return response;
}

function App() {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [filename, setFilename] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [drag, setDrag] = useState(false);
  const counts = preview?.counts || {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const pages = Math.max(1, Math.ceil((filter ? counts[filter] : total) / 25));
  const step = done ? 2 : preview ? 1 : 0;
  const changes = counts.create + counts.update + counts.remove;
  async function run(label: string, task: () => Promise<void>) {
    if (busy) return;
    setError("");
    setBusy(label);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy("");
    }
  }
  function upload(file?: File) {
    if (!file) return;
    void run("Checking enrolments…", async () => {
      if (!/\.csv$/i.test(file.name) || file.size > 128 * 1024 * 1024)
        throw new Error("Choose a CSV file up to 128 MB.");
      const body = new FormData();
      body.append("file", file);
      setPreview(await (await request("preview", "", body)).json());
      setFilename(file.name);
      setFilter("");
      setPage(1);
    });
  }
  function browse(action: string, p: number) {
    if (!preview) return;
    void run("Loading rows…", async () => {
      const rows = await (
        await request("rows?filter=" + action + "&page=" + p, preview.token)
      ).json();
      setPreview({ ...preview, rows });
      setPage(p);
      setFilter(action);
    });
  }
  function reset() {
    setPreview(undefined);
    setDone(false);
    setError("");
  }
  function apply() {
    if (
      !preview ||
      !confirm(
        "Apply " +
          changes +
          " changes, including " +
          counts.remove +
          " removals?",
      )
    )
      return;
    void run("Applying import…", async () => {
      await request("apply", preview.token);
      setDone(true);
      window.scrollTo(0, 0);
    });
  }
  function download() {
    void run("Preparing file…", async () => {
      const url = URL.createObjectURL(
        await (await request("rejects", preview?.token)).blob(),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "rejects.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  return (
    <>
      <header>
        <nav>
          <span className="logo">
            <Layers />
          </span>
          Enrolment Sync
          <span className="local">
            <Database size={15} /> PostgreSQL
          </span>
        </nav>
      </header>
      <main>
        <div className="heading">
          <div>
            <h1>
              {["Import enrolments", "Review changes", "Import complete"][step]}
            </h1>
            <p>
              {preview
                ? filename +
                  " · " +
                  (total - counts.remove).toLocaleString() +
                  " data rows"
                : "Sync a student information system export with your enrolment database."}
            </p>
          </div>
          {preview ? (
            <button disabled={!!busy} onClick={reset}>
              <RotateCcw /> New import
            </button>
          ) : (
            <a href="/sample.csv" download="enrolments_sample.csv">
              <Download /> Download sample
            </a>
          )}
        </div>
        <ol>
          {["Upload CSV", "Review changes", "Results"].map((s, i) => (
            <li
              key={s}
              className={i <= step ? "active" : ""}
              aria-current={step === i ? "step" : undefined}
            >
              <b>{i < step ? <Check /> : i + 1}</b>
              {s}
            </li>
          ))}
        </ol>
        {error && <aside role="alert">{error}</aside>}
        {busy && (
          <div className="busy" role="status">
            <LoaderCircle />
            {busy}
          </div>
        )}
        {!preview ? (
          <section className="upload">
            <div
              className={"drop " + (drag ? "drag" : "")}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                upload(e.dataTransfer.files[0]);
              }}
            >
              <div className="cloud">
                <CloudUpload size={36} />
              </div>
              <h2>Drop your CSV file here</h2>
              <p>UTF-8 encoded · Up to 128 MB</p>
              <input
                aria-label="CSV file"
                type="file"
                accept=".csv"
                hidden
                ref={input}
                onChange={(e) => {
                  upload(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                className="primary"
                disabled={!!busy}
                onClick={() => input.current?.click()}
              >
                Choose file <ArrowRight />
              </button>
            </div>
            <div className="guide">
              <h2>
                <FileSpreadsheet /> File requirements
              </h2>
              <h3>Required columns</h3>
              <div className="chips">
                {"email first_name last_name course_code role starts_at ends_at status source_updated_at"
                  .split(" ")
                  .map((x) => (
                    <code key={x}>{x}</code>
                  ))}
              </div>
              <h3>Date and time</h3>
              <p>
                Use Auckland local time without an offset, e.g.
                2026-03-11T09:00:00.
              </p>
            </div>
          </section>
        ) : (
          <>
            {done ? (
              <div className="success">
                <CircleCheck /> {changes.toLocaleString()}{" "}
                {changes === 1 ? "change" : "changes"} applied. The table shows
                the original preview.
              </div>
            ) : counts.remove > 0 ? (
              <aside>
                Full snapshot · {counts.remove} existing enrolments are absent
                and will be removed.
              </aside>
            ) : null}
            <div className="filters">
              {["", ...Object.keys(counts)].map((k) => (
                <button
                  key={k}
                  disabled={!!busy}
                  aria-pressed={k === filter}
                  onClick={() => browse(k, 1)}
                >
                  {k || "All"}{" "}
                  <strong>{(k ? counts[k] : total).toLocaleString()}</strong>
                </button>
              ))}
            </div>
            <section>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Row",
                        "Email",
                        "Course",
                        "Role",
                        "Action",
                        "Reason",
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r, i) => (
                      <tr key={i}>
                        <td>{r.line || "—"}</td>
                        <td>{r.email || "—"}</td>
                        <td>{r.course_code || "—"}</td>
                        <td>{r.role || "—"}</td>
                        <td>
                          <span className={"tag " + r.action}>{r.action}</span>
                        </td>
                        <td>
                          {r.detail || reasons[r.reason]}
                          {r.changes && (
                            <details>
                              <summary>View fields</summary>
                              {Object.entries(r.changes).map(
                                ([field, [from, to]]) => (
                                  <div key={field}>
                                    <strong>{field}</strong>
                                    <br />
                                    {from ?? "—"} → {to ?? "—"}
                                  </div>
                                ),
                              )}
                            </details>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!preview.rows.length && (
                  <p className="empty">No matching records</p>
                )}
              </div>
              <div className="pages">
                <button
                  aria-label="Previous page"
                  disabled={!!busy || page === 1}
                  onClick={() => browse(filter, page - 1)}
                >
                  <ChevronLeft />
                </button>{" "}
                {page} / {pages}{" "}
                <button
                  aria-label="Next page"
                  disabled={!!busy || page === pages}
                  onClick={() => browse(filter, page + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
            </section>
            <div className="bar">
              {counts.skip + counts.conflict > 0 && (
                <button disabled={!!busy} onClick={download}>
                  <Download /> Rejects ({counts.skip + counts.conflict})
                </button>
              )}
              {done ? (
                <button className="primary" onClick={reset}>
                  Import another file
                </button>
              ) : (
                <button className="primary" disabled={!!busy} onClick={apply}>
                  Apply import <ArrowRight />
                </button>
              )}
            </div>
          </>
        )}
        {!done && (
          <footer>
            <ShieldCheck />{" "}
            {preview
              ? "Review all changes before applying."
              : "You’ll see a preview before any enrolments change."}
          </footer>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
