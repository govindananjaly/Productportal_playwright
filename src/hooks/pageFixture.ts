import { Page } from "@playwright/test";
import { Logger } from "winston";

export const fixture = {
    // @ts-ignore
    page: undefined as Page,
    logger: undefined as Logger,
    // Set when a product is saved, so later test cases can find the same product again
    productId: undefined as string,
    productUrl: undefined as string
}