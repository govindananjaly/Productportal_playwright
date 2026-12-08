import * as fs from "fs";
import * as path from "path";
import { randomUUID } from "crypto";
import { chromium } from "@playwright/test";
import { getEnv } from "../env/env";
import { getTestData } from "../data/testData";

// Generates a "Test Execution Summary Report" (HTML + PDF) from the Cucumber JSON output.
// Run after the tests:  npm run report:execution

const REPORT_BRAND = "TRADERJOE'S TEST AUTOMATION";
const REPORT_TITLE = "Test Execution Summary Report";
const JSON_PATH = process.env.REPORT_JSON || path.join("test-results", "cucumber-report.json");
const OUT_DIR = path.join("test-results", "reports");
const HTML_PATH = path.join(OUT_DIR, "execution-report.html");
const PDF_PATH = path.join(OUT_DIR, "execution-report.pdf");

// ---------- Cucumber JSON types (only the fields we use) ----------

type CucumberStep = {
    keyword?: string;
    name?: string;
    hidden?: boolean;
    result?: { status?: string; duration?: number; error_message?: string };
    embeddings?: { mime_type: string; data: string }[];
};

type CucumberElement = {
    id?: string;
    name: string;
    type?: string;
    steps?: CucumberStep[];
    before?: CucumberStep[];
    after?: CucumberStep[];
};

type CucumberFeature = {
    name: string;
    uri: string;
    elements?: CucumberElement[];
};

// ---------- Report model ----------

type StepRow = {
    keyword: string;
    text: string;
    status: string;
    durationMs: number;
    error?: string;
    screenshot?: string; // base64 PNG taken after this step
};

type ScenarioRow = {
    name: string;
    featureName: string;
    status: string;
    durationMs: number;
    steps: StepRow[];
    screenshot?: string; // base64 PNG
    hookError?: string;
};

type Summary = {
    runId: string;
    targetUrl: string;
    browser: string;
    executionDate: string;
    startTime: string;
    overall: string;
    totalScenarios: number;
    passedScenarios: number;
    failedScenarios: number;
    totalSteps: number;
    passedSteps: number;
    failedSteps: number;
    passRate: number;
    totalMs: number;
};

// ---------- Helpers ----------

function esc(value: unknown): string {
    return String(value ?? "").replace(/[&<>"']/g, (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
}

function normStatus(status?: string): string {
    switch (status) {
        case "passed": return "PASSED";
        case "failed": return "FAILED";
        case "skipped": return "SKIPPED";
        case "pending": return "PENDING";
        case "undefined": return "UNDEFINED";
        case "ambiguous": return "AMBIGUOUS";
        default: return (status || "UNKNOWN").toUpperCase();
    }
}

function fmtDuration(ms: number): string {
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    const minutes = Math.floor(ms / 60000);
    const seconds = ((ms % 60000) / 1000).toFixed(1);
    return `${minutes}m ${seconds}s`;
}

function pill(status: string): string {
    return `<span class="pill pill-${status.toLowerCase()}">${esc(status)}</span>`;
}

function browserLabel(): string {
    const channel = process.env.BROWSER_CHANNEL;
    if (channel === "msedge") return "EDGE";
    return "CHROME";
}

// ---------- Build the model from cucumber-report.json ----------

function buildScenarios(features: CucumberFeature[]): ScenarioRow[] {
    const rows: ScenarioRow[] = [];

    for (const feature of features) {
        for (const element of feature.elements ?? []) {
            if (element.type && element.type !== "scenario") continue;

            const allSteps = [...(element.before ?? []), ...(element.steps ?? []), ...(element.after ?? [])];
            const stepRows: StepRow[] = [];
            const hookStatuses: string[] = [];
            let durationMs = 0;
            let screenshot: string | undefined;
            let hookError: string | undefined;

            for (const step of allSteps) {
                const result = step.result ?? {};
                const stepMs = (result.duration ?? 0) / 1e6;
                durationMs += stepMs;

                const keyword = (step.keyword ?? "").trim();
                const isHook = !!step.hidden || keyword === "Before" || keyword === "After";

                if (isHook) {
                    hookStatuses.push(normStatus(result.status));
                    const images = (step.embeddings ?? []).filter((e) => e.mime_type === "image/png");
                    if (images.length) screenshot = images[images.length - 1].data;
                    if (result.status === "failed" && result.error_message) {
                        hookError = result.error_message.split("\n")[0];
                    }
                    continue;
                }

                const stepImages = (step.embeddings ?? []).filter((e) => e.mime_type === "image/png");
                stepRows.push({
                    keyword,
                    text: step.name ?? "",
                    status: normStatus(result.status),
                    durationMs: stepMs,
                    error: result.error_message ? result.error_message.split("\n")[0] : undefined,
                    screenshot: stepImages.length ? stepImages[stepImages.length - 1].data : undefined,
                });
            }

            const allStatuses = [...stepRows.map((r) => r.status), ...hookStatuses];
            let status: string;
            if (allStatuses.some((s) => s === "FAILED" || s === "AMBIGUOUS")) status = "FAILED";
            else if (stepRows.length > 0 && stepRows.every((r) => r.status === "PASSED")) status = "PASSED";
            else status = "INCOMPLETE";

            rows.push({
                name: element.name,
                featureName: feature.name,
                status,
                durationMs,
                steps: stepRows,
                screenshot,
                hookError,
            });
        }
    }
    return rows;
}

function buildSummary(scenarios: ScenarioRow[], jsonModified: Date): Summary {
    const allStepRows = scenarios.flatMap((s) => s.steps);
    const totalMs = scenarios.reduce((a, s) => a + s.durationMs, 0);
    const passedSteps = allStepRows.filter((g) => g.status === "PASSED").length;
    const passedScenarios = scenarios.filter((s) => s.status === "PASSED").length;
    const failedScenarios = scenarios.filter((s) => s.status === "FAILED").length;

    // The JSON is written at the end of the run, so start time is estimated from its timestamp.
    const startDate = new Date(jsonModified.getTime() - totalMs);

    return {
        runId: randomUUID(),
        targetUrl: getTestData().app.url,
        browser: browserLabel(),
        executionDate: jsonModified.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
        startTime: `${startDate.toLocaleTimeString("en-GB", { hour12: false })} (approx.)`,
        overall: failedScenarios === 0 && scenarios.length > 0 ? "PASSED" : "FAILED",
        totalScenarios: scenarios.length,
        passedScenarios,
        failedScenarios,
        totalSteps: allStepRows.length,
        passedSteps,
        failedSteps: allStepRows.filter((g) => g.status === "FAILED").length,
        passRate: allStepRows.length ? Math.round((passedSteps / allStepRows.length) * 100) : 0,
        totalMs,
    };
}

// ---------- HTML rendering ----------

// ---------- Charts (inline SVG, so they render in the PDF without extra libraries) ----------

const STATUS_COLOR: Record<string, string> = {
    PASSED: "#16a34a",
    FAILED: "#dc2626",
};

// Donut chart with the pass rate in the middle and a legend beside it.
function donutChart(passed: number, failed: number, other: number): string {
    const total = passed + failed + other;
    if (total === 0) return "";

    const r = 40;
    const circumference = 2 * Math.PI * r;
    const segments = [
        { value: passed, color: STATUS_COLOR.PASSED },
        { value: failed, color: STATUS_COLOR.FAILED },
        { value: other, color: "#94a3b8" },
    ];

    let offset = 0;
    const arcs = segments
        .filter((s) => s.value > 0)
        .map((s) => {
            const length = (s.value / total) * circumference;
            const arc = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${s.color}" stroke-width="18"
                stroke-dasharray="${length} ${circumference - length}" stroke-dashoffset="${-offset}"
                transform="rotate(-90 60 60)"/>`;
            offset += length;
            return arc;
        })
        .join("");

    const passRate = Math.round((passed / total) * 100);
    return `
    <svg viewBox="0 0 120 120" width="150" height="150">
      ${arcs}
      <text x="60" y="58" text-anchor="middle" font-size="18" font-weight="700" fill="#0f2a4a">${passRate}%</text>
      <text x="60" y="74" text-anchor="middle" font-size="8" fill="#64748b">PASS RATE</text>
    </svg>`;
}

// Horizontal bar chart. Bar length is proportional to the duration of each item.
function durationBars(items: { label: string; ms: number; status: string }[]): string {
    if (items.length === 0) return "";

    const rowH = 13;
    const labelW = 70;
    const barMax = 400;
    const valueW = 60;
    const maxMs = Math.max(...items.map((i) => i.ms), 1);
    const width = labelW + barMax + valueW;
    const height = items.length * rowH + 4;

    const rows = items.map((item, i) => {
        const y = i * rowH + 2;
        const w = Math.max(1, (item.ms / maxMs) * barMax);
        const color = STATUS_COLOR[item.status] ?? "#94a3b8";
        return `
      <text x="${labelW - 6}" y="${y + 9}" text-anchor="end" font-size="8" fill="#334155">${esc(item.label)}</text>
      <rect x="${labelW}" y="${y + 2}" width="${w.toFixed(1)}" height="${rowH - 4}" rx="2" fill="${color}"/>
      <text x="${(labelW + w + 4).toFixed(1)}" y="${y + 9}" font-size="8" fill="#334155">${fmtDuration(item.ms)}</text>`;
    }).join("");

    return `<svg viewBox="0 0 ${width} ${height}" width="100%">${rows}</svg>`;
}

const CSS = `
@page { size: A4; }
* { box-sizing: border-box; }
body { font-family: 'Segoe UI', Arial, Helvetica, sans-serif; color: #1e293b; font-size: 11px; margin: 0;
       -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.header { background: #0f2a4a; color: #fff; padding: 18px 22px; border-radius: 6px;
          display: flex; justify-content: space-between; align-items: center; }
.brand { font-size: 10px; letter-spacing: 2px; opacity: .8; }
.title { font-size: 20px; font-weight: 700; margin-top: 4px; }
.subtitle { font-size: 12px; opacity: .9; margin-top: 2px; }
.badge { background: #16a34a; color: #fff; font-weight: 700; font-size: 16px; padding: 8px 18px;
         border-radius: 20px; letter-spacing: 1px; }
.badge.failed { background: #dc2626; }
.meta { display: flex; flex-wrap: wrap; gap: 6px 22px; margin: 12px 0 14px; padding: 10px 14px;
        background: #f1f5f9; border-radius: 6px; }
.meta b { color: #334155; }
.cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 6px; }
.card { border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px 12px; }
.card .label { font-size: 9px; text-transform: uppercase; letter-spacing: .8px; color: #64748b; }
.card .value { font-size: 16px; font-weight: 700; margin-top: 4px; }
.card.pass .value { color: #15803d; }
.card.fail .value { color: #b91c1c; }
h2 { font-size: 14px; margin: 16px 0 8px; color: #0f2a4a; border-bottom: 2px solid #0f2a4a; padding-bottom: 4px; }
h3 { font-size: 12px; margin: 14px 0 6px; color: #334155; }
table { width: 100%; border-collapse: collapse; }
th, td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; vertical-align: top; }
th { background: #e2e8f0; font-size: 9px; text-transform: uppercase; letter-spacing: .5px; color: #334155; }
td.num, th.num { text-align: center; width: 44px; }
td.dur, th.dur { white-space: nowrap; width: 80px; }
tr { page-break-inside: avoid; }
tr.row-failed td { background: #fef2f2; }
.pill { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 9px; font-weight: 700; }
.pill-passed { background: #dcfce7; color: #166534; }
.pill-failed { background: #fee2e2; color: #991b1b; }
.pill-skipped, .pill-incomplete, .pill-undefined, .pill-pending, .pill-ambiguous, .pill-unknown
  { background: #e2e8f0; color: #334155; }
.kw { color: #64748b; font-weight: 600; }
.err { color: #b91c1c; font-family: Consolas, monospace; font-size: 9px; margin-top: 4px; white-space: pre-wrap; }
.scenario { page-break-before: always; }
.kv { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 4px; }
.kv div { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 4px; padding: 6px 8px; word-break: break-all; }
.kv .k { font-size: 9px; color: #64748b; text-transform: uppercase; letter-spacing: .5px; }
.kv .v { font-weight: 600; margin-top: 2px; }
.shot { display: block; margin: 6px auto; max-width: 100%; max-height: 170mm; width: auto;
        border: 1px solid #cbd5e1; border-radius: 4px; }
details.shots-section { margin-top: 14px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 0 12px; }
details.shots-section > summary { cursor: pointer; padding: 10px 0; font-size: 12px; font-weight: 700;
                                  color: #0f2a4a; list-style: none; user-select: none; }
details.shots-section > summary::-webkit-details-marker { display: none; }
details.shots-section > summary::before { content: "\\25B6"; font-size: 9px; margin-right: 8px; color: #2563eb; }
details.shots-section[open] > summary::before { content: "\\25BC"; }
details.shots-section[open] > summary { border-bottom: 1px solid #e2e8f0; margin-bottom: 10px; }
.shots { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding-bottom: 12px; }
.shots figure { margin: 0; padding: 4px; border: 1px solid #cbd5e1; border-radius: 4px; page-break-inside: avoid; }
.shots img { width: 100%; height: auto; display: block; border: 1px solid #e2e8f0; }
.shots figcaption { font-size: 9px; color: #334155; margin-top: 4px; }
.charts { display: grid; grid-template-columns: 170px 1fr; gap: 16px; align-items: center;
          border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px 14px; margin-top: 4px; }
.charts h4 { font-size: 10px; text-transform: uppercase; letter-spacing: .6px; color: #475569; margin: 0 0 6px; }
.legend { margin-top: 8px; font-size: 10px; }
.legend div { margin: 3px 0; }
.dot { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 6px; vertical-align: middle; }
.muted { color: #64748b; }
.note { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; padding: 6px 8px; border-radius: 4px; margin-top: 8px; }
`;

function renderHtml(summary: Summary, scenarios: ScenarioRow[]): string {
    const overallClass = summary.overall === "PASSED" ? "" : " failed";
    const passCls = summary.failedScenarios === 0 ? "pass" : "fail";

    const scenarioRows = scenarios.map((s, i) => `
        <tr class="${s.status === "FAILED" ? "row-failed" : ""}">
          <td class="num">${i + 1}</td>
          <td>${esc(s.name)}</td>
          <td>${esc(summary.browser)}</td>
          <td class="num">${s.steps.length}</td>
          <td>${pill(s.status)}</td>
          <td class="dur">${fmtDuration(s.durationMs)}</td>
        </tr>`).join("");

    const scenarioSections = scenarios.map((s, i) => {
        const passedSteps = s.steps.filter((r) => r.status === "PASSED").length;

        const stepTableRows = s.steps.map((r, ri) => `
          <tr class="${r.status === "FAILED" ? "row-failed" : ""}">
            <td class="num">${ri + 1}</td>
            <td>
              <span class="kw">${esc(r.keyword)}</span> ${esc(r.text)}
              ${r.error ? `<div class="err">${esc(r.error)}</div>` : ""}
            </td>
            <td>${pill(r.status)}</td>
            <td class="dur">${fmtDuration(r.durationMs)}</td>
          </tr>`).join("");

        // One collapsed "Screenshots" section under the steps. Expanding it shows only the screenshots.
        const stepShots = s.steps
            .map((r, ri) => ({ r, n: ri + 1 }))
            .filter((x) => x.r.screenshot);

        let screenshots: string;
        if (stepShots.length) {
            screenshots = `
          <details class="shots-section">
            <summary>Screenshots (${stepShots.length})</summary>
            <div class="shots">
              ${stepShots.map((x) => `
              <figure>
                <img alt="Step ${x.n} screenshot" src="data:image/png;base64,${x.r.screenshot}" />
                <figcaption>Step ${x.n}: ${esc(x.r.keyword)} ${esc(x.r.text)}</figcaption>
              </figure>`).join("")}
            </div>
          </details>`;
        } else if (s.screenshot) {
            // Runs recorded before per-step screenshots existed only have one final screenshot.
            screenshots = `
          <details class="shots-section">
            <summary>Screenshots (1)</summary>
            <div class="shots">
              <figure>
                <img alt="Final screenshot" src="data:image/png;base64,${s.screenshot}" />
                <figcaption>Final screenshot</figcaption>
              </figure>
            </div>
          </details>`;
        } else {
            screenshots = `<p class="muted">No screenshot captured for this scenario.</p>`;
        }

        return `
        <section class="scenario">
          <h2>Scenario ${i + 1}: ${esc(s.name)} ${pill(s.status)}</h2>
          <div class="kv">
            <div><div class="k">Target URL</div><div class="v">${esc(summary.targetUrl)}</div></div>
            <div><div class="k">Browser</div><div class="v">${esc(summary.browser)}</div></div>
            <div><div class="k">Feature</div><div class="v">${esc(s.featureName)}</div></div>
            <div><div class="k">Steps</div><div class="v">${passedSteps} / ${s.steps.length} passed</div></div>
            <div><div class="k">Execution Time</div><div class="v">${fmtDuration(s.durationMs)}</div></div>
            <div><div class="k">Status</div><div class="v">${esc(s.status)}</div></div>
          </div>
          ${s.hookError ? `<div class="note">Hook error: ${esc(s.hookError)}</div>` : ""}
          <h3>Step Duration</h3>
          <div class="charts" style="grid-template-columns: 1fr;">
            ${durationBars(s.steps.map((r, ri) => ({ label: `Step ${ri + 1}`, ms: r.durationMs, status: r.status })))}
          </div>
          <h3>Step Breakdown</h3>
          <table>
            <thead><tr><th class="num">#</th><th>Step / Action</th><th>Status</th><th class="dur">Duration</th></tr></thead>
            <tbody>${stepTableRows}</tbody>
          </table>
          ${screenshots}
        </section>`;
    }).join("");

    return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>${esc(REPORT_BRAND)} - ${esc(REPORT_TITLE)}</title><style>${CSS}</style></head>
<body>
  <div class="header">
    <div>
      <div class="brand">${esc(REPORT_BRAND)}</div>
      <div class="title">${esc(REPORT_TITLE)}</div>
      <div class="subtitle">Target: ${esc(summary.targetUrl)} | Browser: ${esc(summary.browser)}</div>
    </div>
    <div class="badge${overallClass}">${esc(summary.overall)}</div>
  </div>

  <div class="meta">
    <span><b>Run ID:</b> ${esc(summary.runId)}</span>
    <span><b>Environment:</b> ${esc(process.env.ENV || "qa")}</span>
    <span><b>Scenarios:</b> ${summary.totalScenarios} (${summary.passedScenarios} passed, ${summary.failedScenarios} failed)</span>
    <span><b>Execution Time:</b> ${fmtDuration(summary.totalMs)}</span>
  </div>

  <div class="cards">
    <div class="card"><div class="label">Execution Date</div><div class="value">${esc(summary.executionDate)}</div></div>
    <div class="card"><div class="label">Start Time</div><div class="value">${esc(summary.startTime)}</div></div>
    <div class="card"><div class="label">Total Scenarios</div><div class="value">${summary.totalScenarios}</div></div>
    <div class="card"><div class="label">Total Duration</div><div class="value">${fmtDuration(summary.totalMs)}</div></div>
    <div class="card"><div class="label">Total Steps</div><div class="value">${summary.totalSteps}</div></div>
    <div class="card pass"><div class="label">Passed</div><div class="value">${summary.passedSteps}</div></div>
    <div class="card ${summary.failedSteps ? "fail" : ""}"><div class="label">Failed</div><div class="value">${summary.failedSteps}</div></div>
    <div class="card ${passCls}"><div class="label">Pass Rate</div><div class="value">${summary.passRate}%</div></div>
  </div>

  <h2>Charts</h2>
  <div class="charts">
    <div>
      <h4>Step Results</h4>
      ${donutChart(summary.passedSteps, summary.failedSteps, summary.totalSteps - summary.passedSteps - summary.failedSteps)}
      <div class="legend">
        <div><span class="dot" style="background:#16a34a"></span>Passed: ${summary.passedSteps}</div>
        <div><span class="dot" style="background:#dc2626"></span>Failed: ${summary.failedSteps}</div>
        <div><span class="dot" style="background:#94a3b8"></span>Not run: ${summary.totalSteps - summary.passedSteps - summary.failedSteps}</div>
      </div>
    </div>
    <div>
      <h4>Scenario Duration</h4>
      ${durationBars(scenarios.map((s, i) => ({ label: `Scenario ${i + 1}`, ms: s.durationMs, status: s.status })))}
    </div>
  </div>

  <h2>Execution Scenarios Breakdown</h2>
  <table>
    <thead><tr><th class="num">#</th><th>Scenario</th><th>Browser</th><th class="num">Steps</th><th>Status</th><th class="dur">Duration</th></tr></thead>
    <tbody>${scenarioRows}</tbody>
  </table>

  ${scenarioSections}
</body>
</html>`;
}

function footerTemplate(summary: Summary): string {
    return `<div style="width:100%;font-size:8px;color:#64748b;font-family:'Segoe UI',Arial,sans-serif;padding:0 12mm;display:flex;justify-content:space-between;">
      <span>${esc(REPORT_BRAND)} | ${esc(REPORT_TITLE)} ${esc(summary.executionDate)} | ${summary.totalScenarios} Scenarios</span>
      <span>${esc(REPORT_BRAND)} Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
    </div>`;
}

// ---------- Main ----------

async function main() {
    if (!process.env.ENV) process.env.ENV = "qa";
    getEnv(); // loads src/helper/env/.env.<ENV> so BASEURL is available

    if (!fs.existsSync(JSON_PATH)) {
        throw new Error(`${JSON_PATH} not found. Run the tests first.`);
    }

    const features: CucumberFeature[] = JSON.parse(fs.readFileSync(JSON_PATH, "utf8"));
    const scenarios = buildScenarios(features);
    const summary = buildSummary(scenarios, fs.statSync(JSON_PATH).mtime);
    const html = renderHtml(summary, scenarios);

    // Every run is saved under a timestamped name, so earlier reports are never overwritten.
    // The fixed names (execution-report.html / .pdf) always hold a copy of the latest run.
    const stamp = fileStamp();
    const stampedHtml = path.join(OUT_DIR, `execution-report-${stamp}.html`);
    const stampedPdf = path.join(OUT_DIR, `execution-report-${stamp}.pdf`);

    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(stampedHtml, html, "utf8");
    writeLatest(HTML_PATH, html);

    // Renders the PDF with an installed browser (Edge by default, as used by test:createProduct),
    // so the bundled Playwright Chromium does not need to be downloaded.
    const browser = await chromium.launch({ channel: process.env.REPORT_BROWSER_CHANNEL || "msedge" });
    let pdfBuffer: Buffer;
    try {
        const page = await browser.newPage();
        await page.setContent(html, { waitUntil: "load" });
        // A PDF cannot be expanded or collapsed, so print every step screenshot open.
        await page.evaluate("document.querySelectorAll('details').forEach(function (d) { d.open = true; })");
        pdfBuffer = await page.pdf({
            format: "A4",
            printBackground: true,
            displayHeaderFooter: true,
            headerTemplate: "<span></span>",
            footerTemplate: footerTemplate(summary),
            margin: { top: "12mm", bottom: "18mm", left: "12mm", right: "12mm" },
        });
    } finally {
        await browser.close();
    }

    fs.writeFileSync(stampedPdf, pdfBuffer);
    writeLatest(PDF_PATH, pdfBuffer);

    console.log(`Execution report generated (${summary.overall}):`);
    console.log(`  HTML: ${path.resolve(stampedHtml)}`);
    console.log(`  PDF:  ${path.resolve(stampedPdf)}`);
}

// Local date and time for file names, for example 2026-12-01_12-47-41
function fileStamp(date: Date = new Date()): string {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_` +
        `${p(date.getHours())}-${p(date.getMinutes())}-${p(date.getSeconds())}`;
}

// Windows locks a file that is open in a viewer (or being synced by OneDrive). The timestamped report
// is already saved, so a locked "latest" copy is skipped with a note instead of failing the run.
function writeLatest(file: string, data: string | Buffer): void {
    try {
        fs.writeFileSync(file, data);
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "EBUSY" && code !== "EPERM") throw error;
        console.warn(`${file} is locked (open in a viewer?), so it was not updated. Use the timestamped report instead.`);
    }
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
