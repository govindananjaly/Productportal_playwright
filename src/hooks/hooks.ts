import { BeforeAll, AfterAll, Before, After, AfterStep, Status } from "@cucumber/cucumber";
import { Browser, BrowserContext } from "@playwright/test";
import { fixture } from "./pageFixture";
import { invokeBrowser } from "../helper/browsers/browserManager";
import { getEnv } from "../helper/env/env";
import { createLogger } from "winston";
import { options } from "../helper/util/logger";
const fs = require("fs-extra");

// Set RECORD_VIDEO=false to disable video recording (it needs Playwright's ffmpeg)
const recordVideoEnabled = process.env.RECORD_VIDEO !== "false";
const videoOptions = recordVideoEnabled ? { recordVideo: { dir: "test-results/videos" } } : {};

let browser: Browser;
let context: BrowserContext | undefined;

// Scenarios that depend on each other can share one browser session:
//   @keepSession      - leave the browser open after this scenario (only if it passed)
//   @continueSession  - start in the browser left open by the previous @keepSession scenario
// This lets a feature be split into several test cases without logging in or recreating data again.
let sessionKept = false;

const hasTag = (pickle: { tags: readonly { name: string }[] }, tag: string) =>
    pickle.tags.some((t) => t.name === tag);

// Closes a kept session that no scenario continued (for example when only the first scenario was run).
async function closeKeptSession() {
    if (sessionKept && context) {
        await context.close();
        context = undefined;
    }
    sessionKept = false;
}

BeforeAll(async function () {
    getEnv();
    browser = await invokeBrowser();
});
// Runs before every scenario: opens a new browser session, or continues the kept one (@continueSession)
Before(async function ({ pickle }) {
    const scenarioName = pickle.name + pickle.id
    const continuing = hasTag(pickle, "@continueSession");

    if (continuing) {
        if (!sessionKept || !context) {
            throw new Error("This scenario continues the previous scenario's browser session, but no session was kept. " +
                "Run the previous scenario first; it must pass.");
        }
        sessionKept = false;
    } else {
        await closeKeptSession();
        context = await browser.newContext({
            ...videoOptions,
        });
    }
    await context.tracing.start({
        name: scenarioName,
        title: pickle.name,
        sources: true,
        screenshots: true, snapshots: true
    });
    if (!continuing) {
        const page = await context.newPage();
        fixture.page = page;
    }
    fixture.logger = createLogger(options(scenarioName));
});


After(async function ({ pickle, result }) {
    // Nothing to clean up when the Before hook failed before a browser session existed
    if (!context) return;

    let videoPath: string;
    let img: Buffer;
    const path = `./test-results/trace/${pickle.id}.zip`;
    const passed = result?.status == Status.PASSED;
    // A @keepSession scenario leaves the browser open for the next scenario, but only if it passed
    const keepSession = passed && hasTag(pickle, "@keepSession");
    if (passed) {
        img = await fixture.page.screenshot(
            { path: `./test-results/screenshots/${pickle.name}.png`, type: "png" })
        // The video file is only complete once the browser context is closed
        if (recordVideoEnabled && !keepSession) videoPath = await fixture.page.video().path();
    }
    await context.tracing.stop({ path: path });
    if (keepSession) {
        sessionKept = true;
    } else {
        await fixture.page.close();
        await context.close();
        context = undefined;
    }
    if (passed) {
        await this.attach(
            img, "image/png"
        );
        if (recordVideoEnabled && !keepSession) {
            await this.attach(fs.readFileSync(videoPath), 'video/webm');
        }
        const traceFileLink = `<a href="https://trace.playwright.dev/">Open ${path}</a>`
        await this.attach(`Trace file: ${traceFileLink}`, 'text/html');

    }

});

// Captures the page after every step so the execution report can show a screenshot per goal.
// Failures here are logged and ignored so they never fail the test itself.
AfterStep(async function () {
    if (!fixture.page || fixture.page.isClosed()) return;
    try {
        const img = await fixture.page.screenshot({ type: "png" });
        await this.attach(img, "image/png");
    } catch (error) {
        fixture.logger?.info(`Step screenshot skipped: ${error}`);
    }
});

AfterAll(async function () {
    await browser.close();
})


