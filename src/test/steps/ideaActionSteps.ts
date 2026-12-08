import { When } from "@cucumber/cucumber";
import { expect, Page } from "@playwright/test";
import { fixture } from "../../hooks/pageFixture";
import { getProductName, getTestData } from "../../helper/data/testData";

// Steps for Hold / Archive / Reactivate Idea.

const LIST_URL = `${getTestData().app.url}/create-product/shopping-list-management`;
// The product page loads slowly, so waits for it are generous
const PAGE_LOAD_MS = 90 * 1000;

const page = (): Page => fixture.page;

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const exactText = (text: string) => new RegExp(`^\\s*${escapeRegex(text)}\\s*$`, "i");

// The Hold button reads "HOLD" on a newly saved product and "HOLD IDEA" on others, so accept both
const buttonPattern = (name: string) => /^hold( idea)?$/i.test(name.trim()) ? /^\s*hold( idea)?\s*$/i : exactText(name);

const productIdFromUrl = (url: string) => /\/shopping-list-management\/(\d+)(?:\?|$)/.exec(url)?.[1];

// The button is found by its text, not its accessible role: a leftover overlay (for example the
// "saved" message) can hide the rest of the page from the accessibility tree while the button is
// still on screen. If it never appears, the error says what the page was showing.
async function waitForActionButton(name: string) {
    const button = page().locator("button").filter({ hasText: buttonPattern(name) }).first();
    try {
        await button.waitFor({ state: "visible", timeout: PAGE_LOAD_MS });
    } catch (error) {
        const texts = (await page().locator("button").allInnerTexts().catch(() => [] as string[]))
            .map((t) => t.trim().replace(/\s+/g, " ")).filter(Boolean);
        throw new Error(`"${name}" button not found. URL: ${page().url()} | Buttons on page: ${texts.join(" | ")}`);
    }
    return button;
}

// Goes to the product page of the product saved by the "Create a product" test case.
When("User opens the product that was created earlier", async function () {
    if (!fixture.productUrl) {
        throw new Error("No product to open. Run the 'Create a product' test case first.");
    }
    await page().goto(fixture.productUrl, { waitUntil: "domcontentloaded", timeout: PAGE_LOAD_MS });
    // The page shows a loader first. The action buttons only appear once the product has loaded.
    await waitForActionButton("HOLD");
    fixture.logger.info("Opened product page: " + page().url());
});

// The list is searched by product name (searching by ID returns nothing). The same name is often used by
// several products, so when a product was created earlier in this run, rows are opened one by
// one until the one with that product ID is found.
When("User searches for the product {string} in the {string} tab and opens it",
    async function (name: string, tab: string) {
        await searchAndOpenProduct(name, tab);
    });

// Same search as above, but the product name comes from src/test/testdata/createProduct.json
When("User searches for the product from the test data in the {string} tab and opens it",
    async function (tab: string) {
        await searchAndOpenProduct(getProductName(), tab);
    });

async function searchAndOpenProduct(name: string, tab: string) {
        const maxRows = 8;
        for (let row = 0; row < maxRows; row++) {
            await page().goto(LIST_URL, { waitUntil: "domcontentloaded", timeout: PAGE_LOAD_MS });
            await page().waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);

            const tabButton = page().locator("button", { hasText: new RegExp(`^\\s*${escapeRegex(tab)}`) }).first();
            await tabButton.waitFor({ state: "visible", timeout: PAGE_LOAD_MS });
            await tabButton.click();

            const search = page().locator("input[placeholder='Search...']");
            await search.waitFor({ state: "visible", timeout: 30000 });
            await search.fill(name);

            // Rows from before the search are still shown for a moment, so only count rows with the name
            const matches = page().locator("tbody tr").filter({ hasText: name });
            await matches.first().waitFor({ state: "visible", timeout: 30000 });
            await page().waitForTimeout(1500);

            const count = await matches.count();
            if (row >= count) {
                throw new Error(`Product "${name}" with ID ${fixture.productId} was not found in the ${tab} tab ` +
                    `(checked ${count} matching rows)`);
            }
            // The product name is in the third column
            await matches.nth(row).locator("td").nth(2).click();
            await page().waitForURL(/\/shopping-list-management\/\d+/, { timeout: 30000, waitUntil: "domcontentloaded" });

            const openedId = productIdFromUrl(page().url());
            if (!fixture.productId || openedId === fixture.productId) {
                fixture.logger.info(`Opened "${name}" from the ${tab} tab. URL: ${page().url()}`);
                return;
            }
            fixture.logger.info(`Row ${row + 1} is product ${openedId}, looking for ${fixture.productId}`);
        }
        throw new Error(`Product ID ${fixture.productId} was not found in the first ${maxRows} "${name}" rows of the ${tab} tab`);
}

// Waits for the product page to finish loading, then clicks the named button
When("User clicks the {string} button on the product page", async function (name: string) {
    const button = await waitForActionButton(name);
    await expect(button).toBeEnabled({ timeout: 30000 });
    await button.click();
});

// Hold and Archive Idea ask for confirmation first. Reactivate Idea does not.
When("User clicks the Confirm button on the dialog box", async function () {
    const confirm = page().getByRole("button", { name: exactText("Confirm") }).first();
    await confirm.waitFor({ state: "visible", timeout: 30000 });
    await confirm.click();
});
