import { Given, When, Then, setDefaultTimeout } from "@cucumber/cucumber";
import { expect, Page } from "@playwright/test";
import { fixture } from "../../hooks/pageFixture";
import { getProductName, getTestData } from "../../helper/data/testData";

setDefaultTimeout(60 * 1000 * 3);

// The tsconfig has no DOM lib, so the browser-side code in page.evaluate is typed loosely here.
declare const document: any;
declare const getComputedStyle: any;

const page = (): Page => fixture.page;

// The form labels are linked to their inputs with a `for` attribute.
// Returns the wrapper <div> that contains the label and its control.
const field = (id: string) => page().locator(`div:has(> label[for='${id}'])`).last();

const exactText = (text: string) => new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`);

// react-select style dropdowns (Category, Category Manager, Required Attributes)
async function pickReactSelect(id: string, option: string) {
    await field(id).locator("[class*='-control']").first().click();
    await page().locator("[class*='-option']").filter({ hasText: exactText(option) }).first().click();
}

// Custom dropdowns (Product Specification Type, Product Type, Selling Period)
async function pickCustomDropdown(id: string, option: string) {
    await field(id).locator(".sc-fbJfz").first().click();
    await page().getByText(option, { exact: true }).last().click();
}

// The Category Hierarchy is a cascading menu. Each level opens on hover,
// so move the mouse onto each level in turn and click the last item.
async function pickCategoryHierarchy(path: string) {
    // The menu sometimes renders late, so retry the whole selection up to three times
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            await selectCategoryHierarchyOnce(path);
            return;
        } catch (error) {
            if (attempt === 3) throw error;
            fixture.logger.info(`Category Hierarchy attempt ${attempt} failed, retrying`);
            await page().keyboard.press("Escape");
            await page().waitForTimeout(1000);
        }
    }
}

async function selectCategoryHierarchyOnce(path: string) {
    const levels = path.split(">").map((level) => level.trim());
    await field("categoryHierarchy").locator("span[aria-label]").click();

    // Wait until the first menu item is visible before hovering over it
    await page().waitForFunction((label: string) =>
        Array.from(document.querySelectorAll("p")).some((p: any) =>
            p.offsetParent !== null && (p.textContent || "").replace(/[\u200B-\u200D]/g, "").trim() === label),
        levels[0], { timeout: 10000 });
    await page().waitForTimeout(500);

    // The menu opens below the field, so only consider items under the field's top edge.
    // This stops a match on the same text in the Category field above.
    const fieldTop = (await field("categoryHierarchy").boundingBox())?.y ?? 0;
    const findCenter = (label: string, isLast: boolean) =>
        page().evaluate(({ label, isLast, fieldTop }) => {
            const want = isLast ? label : label + " >";
            const matches = (Array.from(document.querySelectorAll("div, p, span")) as any[])
                .filter((e) => e.offsetParent !== null && e.getBoundingClientRect().top > fieldTop &&
                    (e.textContent || "").replace(/[\u200B-\u200D]/g, "").replace(/\s+/g, " ").trim() === want)
                .sort((a, b) => (a.textContent || "").length - (b.textContent || "").length);
            if (matches.length === 0) return null;
            const box = matches[0].getBoundingClientRect();
            return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        }, { label, isLast, fieldTop });

    for (let i = 0; i < levels.length - 1; i++) {
        const center = await findCenter(levels[i], false);
        if (!center) throw new Error(`Category Hierarchy level not found: ${levels[i]}`);
        await page().mouse.move(center.x, center.y, { steps: 5 });
        await page().waitForTimeout(1000);
    }
    const last = await findCenter(levels[levels.length - 1], true);
    if (!last) throw new Error(`Category Hierarchy item not found: ${levels[levels.length - 1]}`);
    await page().mouse.click(last.x, last.y);
    await page().waitForTimeout(800);

    // Confirm the hierarchy really was set, so a missed click fails here and not later
    const shown = await field("categoryHierarchy").innerText();
    if (!shown.includes(levels[levels.length - 1])) {
        await page().screenshot({ path: "test-results/hierarchy-failed.png" });
        throw new Error(`Category Hierarchy was not selected. Field shows: "${shown.replace(/\s+/g, " ")}"`);
    }
}

When("User navigates to the Create Product section", async function () {
    await page().getByRole("link", { name: "Create Product" }).first().click();
    await page().getByRole("link", { name: "Shopping List Management" }).first().click();
});

When("User clicks the Create Product button on the Shopping List Management page", async function () {
    await page().locator("button.create-product-button").click();
});

When("User selects {string} as the Product Specification Type", async function (option: string) {
    await page().locator(".MuiModal-root .sc-fbJfz").first().click();
    await page().locator(".MuiModal-root").getByText(option, { exact: true }).click();
});

When("User clicks Proceed", async function () {
    await page().locator(".MuiModal-root button", { hasText: "PROCEED" }).click();
    await page().waitForURL("**/create");
});

When("User enters {string} in the Name field", async function (value: string) {
    await field("productName").locator("input").fill(value);
});

// Same as above, but the product name comes from src/test/testdata/createProduct.json
When("User enters the product name from the test data in the Name field", async function () {
    await field("productName").locator("input").fill(getProductName());
});

When("User enters {string} in the Description field", async function (value: string) {
    await field("description").locator("input").fill(value);
});

When("User selects {string} as the Category", async function (option: string) {
    await pickReactSelect("category", option);
    await page().waitForTimeout(800);
});

When("User selects {string} as the Category Hierarchy", async function (path: string) {
    await pickCategoryHierarchy(path);
});

When("User selects {string} as the Category Manager", async function (option: string) {
    await pickReactSelect("categoryManagerUser", option);
});

When("User selects {string} as the Product Type", async function (option: string) {
    await pickCustomDropdown("productType", option);
});

// Multi-select: type each value and press Enter to select it
When("User selects {string} and {string} under Required Attributes", async function (first: string, second: string) {
    const input = field("requiredAttributes").locator("input").first();
    for (const value of [first, second]) {
        await input.fill(value);
        await input.press("Enter");
        await page().waitForTimeout(500);
    }
});

When("User selects {string} as the Selling Period", async function (option: string) {
    await pickCustomDropdown("sellingPeriod", option);
});

When("User enters {string} in the Reason for Development field", async function (value: string) {
    await field("reasonForDevelopment").locator("input").fill(value);
});

// The date input is read-only, so open the calendar from its wrapper or icon and pick today.
When("User sets the Launch Date to the current date", async function () {
    const today = page().locator(".react-datepicker__day--today");
    await field("launchDate").locator(".react-datepicker-wrapper").click();
    if (!(await today.isVisible().catch(() => false))) {
        await field("launchDate").locator("svg").first().click();
    }
    await today.click();
});

When("User enters {string} in the Status Notes field", async function (value: string) {
    await field("statusNotes").locator("textarea").fill(value);
});

// Saves the whole page, including parts below the fold, to test-results/screenshots
When("User takes a full page screenshot", async function () {
    // The form scrolls inside its own container, so a normal full-page capture stops at the
    // visible area. Grow the viewport to fit the whole form, capture it, then restore the size.
    const needed = await page().evaluate(() => {
        const scrollers = (Array.from(document.querySelectorAll("*")) as any[]).filter((e) => {
            const overflow = getComputedStyle(e).overflowY;
            return (overflow === "auto" || overflow === "scroll") && e.scrollHeight > e.clientHeight + 20;
        });
        scrollers.sort((a, b) => b.scrollHeight - a.scrollHeight);
        // Also measure the whole document, so buttons outside the scrolling area (BACK / SAVE) are included
        const documentHeight = document.documentElement.scrollHeight;
        if (scrollers.length === 0) return documentHeight;
        scrollers[0].scrollTop = 0;
        return Math.max(documentHeight, scrollers[0].scrollHeight + scrollers[0].getBoundingClientRect().top);
    });
    const original = page().viewportSize();
    if (needed > (original?.height ?? 0)) {
        await page().setViewportSize({ width: original?.width ?? 1280, height: Math.ceil(needed) + 40 });
        await page().waitForTimeout(800);
    }
    const path = `test-results/screenshots/create-product-${Date.now()}.png`;
    await page().screenshot({ path });
    if (original) await page().setViewportSize(original);
    fixture.logger.info("Full page screenshot saved: " + path);
});

When("User clicks the Save button", async function () {
    // Match the button by its exact trimmed text, then click by index
    const buttons = await page().locator("button").allInnerTexts();
    const index = buttons.findIndex((b) => b.trim() === "SAVE");
    if (index < 0) {
        await page().screenshot({ path: "test-results/save-not-found.png", fullPage: true });
        throw new Error("Save button not found. Buttons on page: " + buttons.map((b) => b.trim()).filter(Boolean).join(" | "));
    }
    await page().locator("button").nth(index).click();
    // Saving redirects to .../shopping-list-management/<productId>
    await page().waitForURL(/\/\d+$/, { timeout: 30000 });
    await page().waitForLoadState("networkidle");
    fixture.productUrl = page().url();
    fixture.productId = /\/(\d+)(?:\?|$)/.exec(fixture.productUrl)?.[1];
    fixture.logger.info("Product saved. URL: " + page().url());
});

Then("the product should be created successfully", async function () {
    await expect(page()).not.toHaveURL(/\/create$/, { timeout: 30000 });
    fixture.logger.info("Product created. URL: " + page().url());
});

Then("all mandatory field values should be saved correctly", async function () {
    await expect(field("productName").locator("input")).toHaveValue(getProductName());
    await expect(field("description").locator("input")).toHaveValue(getTestData().product.description);
});

Then("the application URL should include the newly created Product ID", async function () {
    expect(page().url()).toMatch(/\/[A-Za-z0-9-]*\d[A-Za-z0-9-]*/);
});

// The app shows "Idea Saved Successfully." (full stop), so trailing punctuation is ignored
Then("the success message {string} should be displayed", async function (message: string) {
    const toast = page().getByText(message.replace(/[.!]+$/, ""), { exact: false }).first();
    await expect(toast).toBeVisible({ timeout: 15000 });
    fixture.logger.info("Success message shown: " + (await toast.innerText()).trim());
});

// The page also has a status button called "Vendor Information Requested", so find the tab
// by its exact trimmed text instead of a partial name match.
When("User navigates to the Vendor Information tab", async function () {
    const buttons = await page().locator("button").allInnerTexts();
    const index = buttons.findIndex((text) => text.trim() === "Vendor Information");
    if (index < 0) throw new Error("Vendor Information tab not found");
    await page().locator("button").nth(index).click();
});

// Choosing New Vendor opens an "Add Vendor" dialog; CONTINUE opens the vendor details form.
When("User selects the New Vendor radio button", async function () {
    await page().locator("label", { hasText: /^\s*New Vendor\s*$/ }).first().click();
    await expect(page().locator("input[type='radio'][value='new']")).toBeChecked();
    await page().locator(".MuiModal-root button").filter({ hasText: /continue/i }).first().click();
    await page().locator("#vendorCorporateName-0").waitFor({ state: "visible" });
});

When("User enters the vendor details {string}, {string}, {string} and {string}",
    async function (corporateName: string, firstName: string, lastName: string, email: string) {
        await page().locator("#vendorCorporateName-0").fill(corporateName);
        await page().locator("#vendorFirstName-0").fill(firstName);
        await page().locator("#vendorLastName-0").fill(lastName);
        await page().locator("#vendorEmailAddress-0").fill(email);
    });

// Logistics options: Domestic | Import - Trader Joe's Importer of Record | Import - Vendor Importer of Record Importing
When("User completes the required Logistics information with {string}", async function (option: string) {
    await pickCustomDropdown("logistics-0", option);
});

// "Retail Structure" is the "Will Product be Distributed Nationally or Regionally?" field.
// Options: NATIONAL | REGIONAL
When("User completes the required Retail Structure information with {string}", async function (option: string) {
    await pickCustomDropdown("retailStructure-0", option);
});

When("User clicks Proceed to Vendor Assessment", async function () {
    const buttons = await page().locator("button").allInnerTexts();
    const index = buttons.findIndex((text) => text.trim().toLowerCase() === "proceed to vendor assessment");
    if (index < 0) throw new Error("Proceed To Vendor Assessment button not found");
    const urlBefore = page().url();
    await page().locator("button").nth(index).click();
    // Clicking alone doesn't prove anything happened. Wait for the URL to change, or for the
    // button to disappear, and fail the step if neither happens.
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
        if (page().url() !== urlBefore) break;
        const stillThere = await page().locator("button").allInnerTexts();
        if (!stillThere.some((text) => text.trim().toLowerCase() === "proceed to vendor assessment")) break;
        await page().waitForTimeout(500);
    }
    const changed = page().url() !== urlBefore;
    const stillThere = (await page().locator("button").allInnerTexts()).some(
        (text) => text.trim().toLowerCase() === "proceed to vendor assessment");
    if (!changed && stillThere) {
        await page().screenshot({ path: "test-results/proceed-no-change.png", fullPage: true });
        throw new Error("Clicked Proceed to Vendor Assessment, but the page did not change. URL: " + urlBefore);
    }
    fixture.logger.info("After Proceed to Vendor Assessment. URL: " + page().url());
});

// ---------- Steps that read their values from src/test/testdata/Productportal.json ----------
// These do the same actions as the steps above, but the value comes from the test data file.

When("User selects the product specification type from the test data", async function () {
    const option = getTestData().product.specificationType;
    await page().locator(".MuiModal-root .sc-fbJfz").first().click();
    await page().locator(".MuiModal-root").getByText(option, { exact: true }).click();
});

When("User enters the description from the test data", async function () {
    await field("description").locator("input").fill(getTestData().product.description);
});

When("User selects the category from the test data", async function () {
    await pickReactSelect("category", getTestData().product.category);
    await page().waitForTimeout(800);
});

When("User selects the category hierarchy from the test data", async function () {
    await pickCategoryHierarchy(getTestData().product.categoryHierarchy);
});

When("User selects the category manager from the test data", async function () {
    await pickReactSelect("categoryManagerUser", getTestData().product.categoryManager);
});

When("User selects the product type from the test data", async function () {
    await pickCustomDropdown("productType", getTestData().product.productType);
});

When("User selects the required attributes from the test data", async function () {
    const input = field("requiredAttributes").locator("input").first();
    for (const value of getTestData().product.requiredAttributes) {
        await input.fill(value);
        await input.press("Enter");
        await page().waitForTimeout(500);
    }
});

When("User selects the selling period from the test data", async function () {
    await pickCustomDropdown("sellingPeriod", getTestData().product.sellingPeriod);
});

When("User enters the reason for development from the test data", async function () {
    await field("reasonForDevelopment").locator("input").fill(getTestData().product.reasonForDevelopment);
});

When("User enters the status notes from the test data", async function () {
    await field("statusNotes").locator("textarea").fill(getTestData().product.statusNotes);
});

When("User enters the vendor details from the test data", async function () {
    const vendor = getTestData().vendor;
    await page().locator("#vendorCorporateName-0").fill(vendor.corporateName);
    await page().locator("#vendorFirstName-0").fill(vendor.firstName);
    await page().locator("#vendorLastName-0").fill(vendor.lastName);
    await page().locator("#vendorEmailAddress-0").fill(vendor.email);
});

When("User completes the required Logistics information from the test data", async function () {
    await pickCustomDropdown("logistics-0", getTestData().vendor.logistics);
});

When("User completes the required Retail Structure information from the test data", async function () {
    await pickCustomDropdown("retailStructure-0", getTestData().vendor.retailStructure);
});
