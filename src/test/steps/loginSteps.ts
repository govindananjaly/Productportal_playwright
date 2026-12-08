import { Given, When, Then, setDefaultTimeout } from "@cucumber/cucumber";

import { expect } from "@playwright/test";
import { fixture } from "../../hooks/pageFixture";
import { getPassword, getTestData } from "../../helper/data/testData";

// Step timeout must be longer than the login waits below (the last setDefaultTimeout loaded wins)
setDefaultTimeout(60 * 1000 * 3)

// Microsoft Entra ID (login.microsoftonline.com) locators
const loginLocators = {
    usernameInput: "input[name='loginfmt']",
    passwordInput: "input[name='passwd']",
    // The same button id is used for "Next", "Sign in" and "Yes" (stay signed in)
    submitButton: "#idSIButton9",
    // "No" button on the "Stay signed in?" prompt
    staySignedInNo: "#idBtn_Back",
    passwordError: "#passwordError",
    usernameError: "#usernameError"
};

// Host of the application, taken from app.url in Productportal.json
const getAppHost = () => new URL(getTestData().app.url).hostname;

// How long to wait for the sign-in redirect and for the app to be usable afterwards
const LOGIN_WAIT_MS = 60 * 1000;

function isOnApp(url: string): boolean {
    try {
        return new URL(url).hostname === getAppHost();
    } catch {
        return false;
    }
}

async function enterUsername(username: string) {
    const input = fixture.page.locator(loginLocators.usernameInput);
    await input.waitFor({ state: "visible" });
    await input.fill(username);
    await fixture.page.locator(loginLocators.submitButton).click();
}

// Remembered so the Sign in step can check the field still holds it (see ensurePasswordFilled)
let lastPassword: string | undefined;

async function fillPassword(password: string) {
    const input = fixture.page.locator(loginLocators.passwordInput);
    await input.waitFor({ state: "visible" });
    // The sign-in page can re-render right after it appears and clear the box, and it can ignore a value
    // that was set all at once. So type the password with real key presses, and type it again until
    // the value has stayed in place.
    await expect(async () => {
        await input.click();
        await input.fill("");
        await input.type(password, { delay: 30 });
        await expect(input).toHaveValue(password, { timeout: 2000 });
    }).toPass({ timeout: 20 * 1000 });
}

async function enterPassword(password: string) {
    lastPassword = password;
    await fillPassword(password);
}

// Just before "Sign in" is clicked, make sure the password is still in the box
async function ensurePasswordFilled() {
    const input = fixture.page.locator(loginLocators.passwordInput);
    if (lastPassword && await input.isVisible() && (await input.inputValue()) === "") {
        fixture.logger.info("Password box was empty before Sign in, filling it again");
        await fillPassword(lastPassword);
    }
}

Given('User navigates to the application', async function () {
    // The app redirects unauthenticated users to the Microsoft sign-in page
    // Don't wait for the full "load" event (one slow resource can stall it); the sign-in field below proves the page is ready
    await fixture.page.goto(getTestData().app.url, { waitUntil: "domcontentloaded", timeout: LOGIN_WAIT_MS });
    await fixture.page.locator(loginLocators.usernameInput).waitFor({ state: "visible", timeout: LOGIN_WAIT_MS });
    fixture.logger.info("Navigated to the application and landed on the sign-in page")
})

Given('User enter the username as {string}', async function (username: string) {
    await enterUsername(username);
});

Given('User enter the password as {string}', async function (password: string) {
    await enterPassword(password);
})

Given('User enter the valid username', async function () {
    await enterUsername(getTestData().user.username);
});

Given('User enter the valid password', async function () {
    await enterPassword(getPassword());
})

When('User click on the login button', async function () {
    await ensurePasswordFilled();
    await fixture.page.locator(loginLocators.submitButton).click();

    // After "Sign in" one of three things happens: redirect to the app,
    // a "Stay signed in?" prompt, or an error message. The redirect can be slow, so wait up to a minute.
    const deadline = Date.now() + LOGIN_WAIT_MS;
    let emptyPasswordRetries = 0;
    while (Date.now() < deadline) {
        if (isOnApp(fixture.page.url())) break;
        const passwordError = fixture.page.locator(loginLocators.passwordError);
        if (await passwordError.isVisible()) {
            // "Please enter your password" means the page did not take the password we typed (not a wrong
            // password), so type it again and click Sign in again. Any other message ends the wait.
            const message = (await passwordError.innerText().catch(() => "")).trim();
            if (/please enter your password/i.test(message) && lastPassword && emptyPasswordRetries < 3) {
                emptyPasswordRetries++;
                fixture.logger.info(`Sign-in page said the password was empty, typing it again (attempt ${emptyPasswordRetries})`);
                await fillPassword(lastPassword);
                await fixture.page.locator(loginLocators.submitButton).click();
                await fixture.page.waitForTimeout(1000);
                continue;
            }
            break;
        }
        const staySignedIn = fixture.page.locator(loginLocators.staySignedInNo);
        if (await staySignedIn.isVisible()) {
            await staySignedIn.click();
        }
        await fixture.page.waitForTimeout(500);
    }
    // Once on the app, wait for the page content to be parsed before the next step starts.
    if (isOnApp(fixture.page.url())) {
        await fixture.page.waitForLoadState("domcontentloaded", { timeout: 30 * 1000 });
    }
    fixture.logger.info("Login submitted")
});

Then('Login should be success', async function () {
    // Wait for the app URL without waiting for the full "load" event (waitForURL's default).
    // One slow resource can delay "load" for a long time, so the checks below are what confirm the page is ready.
    try {
        await fixture.page.waitForURL((url) => url.hostname === getAppHost(), { timeout: LOGIN_WAIT_MS, waitUntil: "domcontentloaded" });
        await expect(fixture.page).toHaveTitle("TJ Product Portal", { timeout: LOGIN_WAIT_MS });
        await expect(fixture.page.getByRole("link", { name: "Create Product" })).toBeVisible({ timeout: LOGIN_WAIT_MS });
    } catch (error) {
        // Say what the browser was showing, so a failed run explains itself in the report
        // (for example a Microsoft prompt or error, or a stalled redirect).
        const closed = fixture.page.isClosed();
        const url = closed ? "(page was closed)" : fixture.page.url();
        const pageText = closed ? "" : (await fixture.page.locator("body").innerText({ timeout: 5000 }).catch(() => ""))
            .replace(/\s+/g, " ").slice(0, 300);
        throw new Error(`Login did not reach the app. URL: ${url} | Page shows: "${pageText}"\n${(error as Error).message}`);
    }
    fixture.logger.info("Login successful. URL: " + fixture.page.url());
})

When('Login should fail', async function () {
    const failureMessage = fixture.page.locator(loginLocators.passwordError);
    await expect(failureMessage).toBeVisible();
    fixture.logger.info("Login failed as expected: " + (await failureMessage.textContent()));
});
