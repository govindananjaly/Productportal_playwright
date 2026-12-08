# Product Portal Test Automation Framework

## 1. What it is

An end-to-end UI test framework for the Product Portal (QA). Tests are written in plain English (Cucumber/Gherkin) and run in a real browser by Playwright, with the code in TypeScript. Every run produces an execution report (HTML and PDF) with a result for each step, charts, and a screenshot after every step.

| Part | Technology |
|---|---|
| Test language | Cucumber (Gherkin `.feature` files) |
| Browser automation | Playwright (`@playwright/test`) |
| Code | TypeScript, run directly by `ts-node` |
| Logging | Winston |
| Report | Custom HTML and PDF generator (`executionReport.ts`) |

## 2. Folder structure

```
Playwright_Cucumber_TS-main/
├── config/
│   └── cucumber.js                  Cucumber profiles (which features and steps to load)
├── src/
│   ├── test/
│   │   ├── features/
│   │   │   ├── createProduct.feature    Product flow: create, hold, archive, reactivate, vendor
│   │   │   └── login.feature            Login success and failure
│   │   ├── steps/
│   │   │   ├── loginSteps.ts            Sign-in steps (Microsoft login)
│   │   │   ├── createProductSteps.ts    Create-product form and vendor steps
│   │   │   └── ideaActionSteps.ts       Hold / Archive / Reactivate and product search steps
│   │   └── testdata/
│   │       └── Productportal.json       URL, login, product and vendor data
│   ├── hooks/
│   │   ├── hooks.ts                     Browser setup/teardown, screenshots, session sharing
│   │   └── pageFixture.ts               Shared page, logger and product ID for the steps
│   └── helper/
│       ├── browsers/browserManager.ts   Launches the browser
│       ├── data/testData.ts             Reads Productportal.json
│       ├── env/env.ts, .env.qa          Loads environment settings
│       ├── report/executionReport.ts    Builds the HTML/PDF report
│       ├── report/run-and-report.js     Runs the tests, then the report
│       ├── types/env.d.ts               Types for environment variables
│       └── util/logger.ts               Winston log file setup
├── test-results/                    Generated on each run (not source code)
│   ├── cucumber-report.json         Raw results the report is built from
│   ├── reports/                     HTML + PDF reports (timestamped)
│   ├── logs/                        One log file per scenario
│   └── screenshots/, trace/         Per-scenario screenshot and Playwright trace
├── package.json                     Scripts and dependencies
├── tsconfig.json                    TypeScript settings
└── readme.md
```

## 3. How a test run works

1. **Command.** `npm run test:createProduct` starts `run-and-report.js`. It runs Cucumber with the `createProduct` profile.
2. **Profile.** `config/cucumber.js` tells Cucumber which feature to run and to load every file in `src/test/steps` plus `hooks.ts`.
3. **Before everything** (`BeforeAll`): loads the environment and opens the browser.
4. **For each scenario** (`Before`): opens a fresh browser session. The exception is scenarios tagged `@continueSession`, which reuse the previous one.
5. **For each step**: Cucumber finds the matching function in the step files and runs it. After each step, `AfterStep` takes a screenshot and attaches it to the result.
6. **After each scenario** (`After`): saves a final screenshot and the Playwright trace, then closes the session. A scenario tagged `@keepSession` that passed leaves it open for the next one.
7. **Results.** Cucumber writes `test-results/cucumber-report.json`.
8. **Report.** `executionReport.ts` reads that JSON and writes the HTML and PDF. The test command's pass/fail result is kept, so a failed run still fails the script.

## 4. Key parts explained

### Feature files

The test cases, written as steps such as `When User clicks the "HOLD" button on the product page`. They contain no data. Steps that need data say "from the test data".

### Step definitions

The code behind each sentence. `createProductSteps.ts` contains helpers for the form's dropdowns (`pickReactSelect`, `pickCustomDropdown`) and for the cascading Category Hierarchy menu, which retries up to 3 times. `ideaActionSteps.ts` finds a product by name in the Active, On Hold, or Archived tab and checks the row's product ID against the one created earlier. This matters because many products share a name.

### Login steps

They handle the Microsoft sign-in page. The password is typed with real key presses and retried if the page says it is empty, and a "Stay signed in?" prompt is handled. If login fails, the error includes the URL and what the page was showing.

### Test data

`Productportal.json` holds `app` (URL), `user` (username and password), `product` (name, category, type, and so on), and `vendor` (vendor details). `testData.ts` reads it on every call, so edits take effect on the next run without any code change.

### Hooks and shared state

`pageFixture.ts` holds the current page, the logger, and the saved product's ID and URL. Later steps use these to find the same product again.

### Session sharing

Controlled by two tags:

- `@keepSession` keeps the browser open after a passing scenario.
- `@continueSession` starts in that browser.

This lets one product flow be split into five separate test cases without logging in again each time.

### The five test cases

| # | Scenario | What it does |
|---|---|---|
| 1 | Create a product | Login, fill the creation form, save |
| 2 | Hold Idea | Open the product, click HOLD, confirm, check the success message |
| 3 | Archive Idea | Find it in the On Hold tab, click Archive, confirm, check the message |
| 4 | Reactivate Idea | Find it in the Archived tab, click Reactivate, check the message |
| 5 | Proceed to Vendor Assessment | Find it in the Active tab, add a new vendor, set logistics and retail structure, proceed |

### The execution report

It contains the summary (date, duration, pass rate), a donut chart of step results, a bar chart of durations, a table of scenarios, and a section per scenario with a step table. Each scenario has a collapsed Screenshots section with one screenshot per step. The PDF is made by opening the HTML in Edge and printing it with all sections expanded. Every run saves a timestamped copy, and it also tries to refresh the fixed `execution-report.pdf` and `.html` copies, skipping a file that is open in a viewer.

### Logging

Each scenario writes its own log file under `test-results/logs/`, with lines such as "Product saved. URL: ...".

## 5. Scripts

| Command | Purpose |
|---|---|
| `npm run test:createProduct` | The five-scenario product flow, then the report |
| `npm run test:qa` | The login feature |
| `npm test` | Every feature in `src/test/features`, then the report |
| `npm run report:execution` | Rebuild the report from the last run |
| `npm run test:failed` | Re-run the scenarios that failed last time |

## 6. Adding a new test

1. Add a scenario in a `.feature` file.
2. Write each new step as a function in a file under `src/test/steps` (use `When` for actions and `Then` for checks). The text must match exactly, and `{string}` captures quoted values.
3. Put any data in `Productportal.json` and read it through `testData.ts`.
4. Run it, and the report picks it up automatically.

## 7. Things to know

- **Windows and Edge.** The scripts use Microsoft Edge (`BROWSER_CHANNEL=msedge`) and open a visible browser window.
- **Live data.** Tests run against the QA system and create new products on every run.
- **Order matters.** Scenarios 2 to 5 depend on scenario 1, so run them in order and in full. The `rerun` profile runs in parallel, which breaks that dependency.
- **Selectors.** Some selectors use generated class names that can change when the app is rebuilt. Test IDs added by the developers would make them more stable.
- **Credentials.** The service-account password is in `Productportal.json`. Remove or replace it before sharing the code outside the team.
