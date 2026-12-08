import * as fs from "fs";
import * as path from "path";

// All test data for the Product Portal lives in one JSON file: src/test/testdata/Productportal.json
export const PRODUCT_PORTAL_DATA_FILE = path.join(__dirname, "..", "..", "test", "testdata", "Productportal.json");

export type ProductPortalData = {
    app: { url: string };
    user: { username: string; password: string };
    product: {
        name: string;
        specificationType: string;
        description: string;
        category: string;
        categoryHierarchy: string;
        categoryManager: string;
        productType: string;
        requiredAttributes: string[];
        sellingPeriod: string;
        reasonForDevelopment: string;
        statusNotes: string;
    };
    vendor: {
        corporateName: string;
        firstName: string;
        lastName: string;
        email: string;
        logistics: string;
        retailStructure: string;
    };
};

// Reads the file on every call, so a change to the JSON is picked up on the next run.
export function getTestData(): ProductPortalData {
    if (!fs.existsSync(PRODUCT_PORTAL_DATA_FILE)) {
        throw new Error(`Test data file not found: ${PRODUCT_PORTAL_DATA_FILE}`);
    }
    try {
        return JSON.parse(fs.readFileSync(PRODUCT_PORTAL_DATA_FILE, "utf8"));
    } catch (error) {
        throw new Error(`Test data file is not valid JSON: ${PRODUCT_PORTAL_DATA_FILE} (${(error as Error).message})`);
    }
}

// The service account password, from user.password in Productportal.json
export function getPassword(): string {
    const password = getTestData().user.password;
    if (!password) {
        throw new Error(`No "user.password" value in ${PRODUCT_PORTAL_DATA_FILE}`);
    }
    return password;
}

// The product name used by the create, search, archive, reactivate and vendor test cases
export function getProductName(): string {
    const name = getTestData().product.name?.trim();
    if (!name) {
        throw new Error(`No "product.name" value in ${PRODUCT_PORTAL_DATA_FILE}`);
    }
    return name;
}
