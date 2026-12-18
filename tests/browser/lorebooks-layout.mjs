/* global process, console, SillyTavern, document, innerHeight, innerWidth */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Optional live regression: requires a running ST test instance and Playwright.
// PLAYWRIGHT_MODULE may point to an existing installation's index.mjs.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const bookCount = Number(process.env.BOOK_COUNT || 60);
const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});

try {
    for (const astra of [false, true]) {
        const context = await browser.newContext({
            viewport: { width: 393, height: 737 },
            isMobile: true,
            hasTouch: true,
        });
        const page = await context.newPage();
        if (process.env.WIW_BUNDLE) {
            const body = await readFile(process.env.WIW_BUNDLE, "utf8");
            await page.route("**/SillyTavern-WorldInfo-Workspace/dist/index.js*", (route) =>
                route.fulfill({ contentType: "application/javascript", body }),
            );
        }
        // Test data and extension enablement exist only in this browser context.
        // Prevent all persistence, activation changes and world mutations.
        await page.route("**/api/settings/save", (route) => route.fulfill({ json: { result: "ok" } }));
        await page.route(/\/api\/worldinfo\/(edit|delete|import)$/, (route) => route.abort());
        await page.route("**/api/settings/get", async (route) => {
            const response = await route.fetch();
            const body = await response.json();
            const settings = JSON.parse(body.settings);
            const disabled = new Set(settings.extension_settings.disabledExtensions);
            const extension = "third-party/SillyTavern-AstraProjecta";
            if (astra) disabled.delete(extension);
            else disabled.add(extension);
            settings.extension_settings.disabledExtensions = [...disabled];
            body.settings = JSON.stringify(settings);
            await route.fulfill({ response, json: body });
        });
        await page.goto(process.env.ST_BASE_URL || "http://127.0.0.1:8634/");
        await page.locator("#userList .userHandle").getByText("dev", { exact: true }).click();
        await page.locator("#wiw_open_workspace").waitFor({ state: "attached" });
        if (astra) {
            await page.getByRole("button", { name: "Open Main UI", exact: true }).click();
            await page.getByRole("button", { name: "Lorebook", exact: true }).click();
        } else {
            await page.locator("#WI-SP-button").click();
        }
        const nativePicker = page.locator("#world_editor_select ~ .select2-container");
        await nativePicker.waitFor({ state: "visible" });
        const nativePickerWidth = await nativePicker.evaluate((el) => el.getBoundingClientRect().width);
        assert.ok(nativePickerWidth >= 80, `Native lorebook picker crushed: ${nativePickerWidth}px`);
        await page.locator("#wiw_open_workspace").click();
        await page.getByTitle("Lorebooks: activation, import and deletion").click();
        await page.evaluate((count) => {
            const original = SillyTavern.getContext;
            const names = original().getWorldInfoNames();
            while (names.length < count) names.push(`Mobile layout fixture ${names.length}`);
            SillyTavern.getContext = () => ({ ...original(), getWorldInfoNames: () => names });
            original().eventSource.emit(original().eventTypes.WORLDINFO_SETTINGS_UPDATED);
        }, bookCount);
        await page.locator(".wiw-book-row").nth(19).waitFor();
        for (const viewport of [
            { width: 393, height: 737 },
            { width: 360, height: 640 },
            { width: 393, height: 350 },
        ]) {
            await page.setViewportSize(viewport);
            await page.getByRole("button", { name: "Close", exact: true }).scrollIntoViewIfNeeded();
            const layout = await page.evaluate(() => {
                const panel = document.querySelector(".wiw-books-panel").getBoundingClientRect();
                const list = document.querySelector(".wiw-book-list");
                const filters = list.querySelector(".wiw-book-filters");
                const picker = list.querySelector(".wiw-folder-picker");
                const close = document.querySelector(".wiw-panel-actions button").getBoundingClientRect();
                return {
                    panelFits:
                        panel.top >= 0 && panel.bottom <= innerHeight && panel.left >= 0 && panel.right <= innerWidth,
                    closeFits: close.top >= 0 && close.bottom <= innerHeight,
                    filtersFit: filters.scrollHeight <= filters.clientHeight + 1,
                    rowHeight: picker.querySelector(".wiw-book-row").getBoundingClientRect().height,
                    pickerHeight: picker.clientHeight,
                    listScrolls: list.scrollHeight > list.clientHeight,
                };
            });
            assert.ok(layout.panelFits, `Panel outside viewport: ${JSON.stringify(layout)}`);
            assert.ok(layout.closeFits, `Close outside viewport: ${JSON.stringify(layout)}`);
            assert.ok(layout.filtersFit, `Filter chips overflow: ${JSON.stringify(layout)}`);
            assert.ok(layout.rowHeight >= 24 && layout.pickerHeight >= 70, `Crushed rows: ${JSON.stringify(layout)}`);
            // Exercise real row scrolling and pagination, including search controls
            // above a list that itself needs to scroll on keyboard-sized screens.
            await page.locator(".wiw-book-row").nth(19).scrollIntoViewIfNeeded();
            if (bookCount > 50) {
                await page.getByTitle("Next page", { exact: true }).click();
                assert.match(await page.locator(".wiw-book-pager").innerText(), /2 \/ 2/);
                await page.getByTitle("Previous page", { exact: true }).click();
            }
            console.log(`PASS ${astra ? "Astra" : "native"} ${viewport.width}×${viewport.height}, ${bookCount} books`);
        }
        await page.locator('.wiw-tree-search[type="search"]').last().fill("no matching fixture");
        await page.getByText("No lorebooks match.", { exact: true }).waitFor();
        await page.getByRole("button", { name: "Close", exact: true }).click();
        assert.equal(await page.locator(".wiw-books-panel").count(), 0);
        await page.getByTitle("Lorebooks: activation, import and deletion").click();
        await page.keyboard.press("Escape");
        await page.locator(".wiw-books-panel").waitFor({ state: "detached" });
        await page.getByTitle("Lorebooks: activation, import and deletion").click();
        await page.locator(".wiw-overlay").click({ position: { x: 3, y: 3 } });
        await page.locator(".wiw-books-panel").waitFor({ state: "detached" });
        await context.setOffline(true);
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
    }
} finally {
    await browser.close();
}
