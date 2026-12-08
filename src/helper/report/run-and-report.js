// Runs the given command (for example a cucumber run), then generates the execution report.
// The report is generated even when tests fail, and the test command's exit code is kept,
// so a failing run still fails the npm script.
//
// Usage (from package.json):  node src/helper/report/run-and-report.js <command...>

const { spawnSync } = require("child_process");

const command = process.argv.slice(2).join(" ");
const run = spawnSync(command, { stdio: "inherit", shell: true });

const report = spawnSync("npm run report:execution", { stdio: "inherit", shell: true });
if (report.status !== 0) {
    console.error("Execution report generation failed.");
}

process.exit(run.status ?? 1);
