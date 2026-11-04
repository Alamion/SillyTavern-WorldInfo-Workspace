/* global process, console, structuredClone, URL, document */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const profile = process.env.ST_TEST_PROFILE || "dev";
const expectedHash = createHash("sha256")
    .update(await readFile(new URL("../../dist/index.js", import.meta.url)))
    .digest("hex");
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
        const originalName = "WIW Rename Fixture";
        const books = new Map([[originalName, { entries: {} }], ["Async source", { entries: {} }]]);
        const writes = [];
        const deletes = [];
        let failDelete = false;
        let releaseSave;
        let saveStarted;
        const pendingSave = new Promise((resolve) => { saveStarted = resolve; });
        const saveReleased = new Promise((resolve) => { releaseSave = resolve; });
        let workspace;
        // Run the real app client, adapter, engine and field; only server state
        // is virtual. No profile settings or lorebook files are changed.
        await page.route("**/api/settings/save", async (route) => {
            workspace = route.request().postDataJSON().extension_settings.WorldInfoWorkspace;
            await route.fulfill({ json: { result: "ok" } });
        });
        await page.route("**/api/settings/get", async (route) => {
            const response = await route.fetch();
            const body = await response.json();
            const settings = JSON.parse(body.settings);
            if (!workspace) {
                workspace = structuredClone(settings.extension_settings.WorldInfoWorkspace);
                workspace.root.children = [
                    {
                        id: "rename-fixture",
                        parentId: workspace.root.id,
                        kind: "folder",
                        name: "Rename fixture",
                        expanded: true,
                        isWiRoot: true,
                        book: { bookName: originalName, orphans: [] },
                        children: [],
                        createdAt: "2026-11-02T00:00:00.000Z",
                        updatedAt: "2026-11-02T00:00:00.000Z",
                    },
                ];
                workspace.root.children.push({
                    ...structuredClone(workspace.root.children[0]),
                    id: "async-fixture",
                    name: "Async fixture",
                    book: { bookName: "Async source", orphans: [] },
                });
                delete workspace._save;
            }
            settings.extension_settings.WorldInfoWorkspace = workspace;
            const disabled = new Set(settings.extension_settings.disabledExtensions);
            if (astra) disabled.delete("third-party/SillyTavern-AstraProjecta");
            else disabled.add("third-party/SillyTavern-AstraProjecta");
            settings.extension_settings.disabledExtensions = [...disabled];
            body.settings = JSON.stringify(settings);
            body.world_names = [...books.keys()];
            await route.fulfill({ response, json: body });
        });
        await page.route(/\/api\/worldinfo\/(get|edit|delete|list|import)$/, async (route) => {
            const body = route.request().postDataJSON();
            const operation = new URL(route.request().url()).pathname.split("/").pop();
            if (operation === "edit" && body.name === "Delayed fixture") {
                saveStarted();
                await saveReleased;
                await route.abort("failed");
                return;
            }
            if (operation === "edit") {
                books.set(body.name, body.data);
                writes.push(body.name);
            }
            if (operation === "delete") {
                deletes.push(body.name);
                if (failDelete) {
                    await route.fulfill({ status: 500, json: {} });
                    return;
                }
                books.delete(body.name);
            }
            await route.fulfill({ json: operation === "get" ? books.get(body.name) || { entries: {} } : {} });
        });
        await page.goto(process.env.ST_BASE_URL || "http://127.0.0.1:8634/");
        const loadedBundle = page.waitForResponse((response) =>
            new URL(response.url()).pathname.endsWith("/SillyTavern-WorldInfo-Workspace/dist/index.js"),
        );
        await page.locator("#userList .userHandle").getByText(profile, { exact: true }).click();
        assert.equal(
            createHash("sha256").update(await (await loadedBundle).body()).digest("hex"),
            expectedHash,
            `Profile ${profile} serves an outdated Workspace bundle`,
        );
        await page.locator("#wiw_open_workspace").waitFor({ state: "attached" });
        if (astra) {
            await page.getByRole("button", { name: "Open Main UI", exact: true }).click();
            await page.getByRole("button", { name: "Lorebook", exact: true }).click();
        } else await page.locator("#WI-SP-button").click();
        await page.locator("#wiw_open_workspace").click();
        await page.getByText("Rename fixture", { exact: true }).click();
        const input = page.locator('.wiw-root-settings input[type="text"]');
        await input.fill(`${originalName} `);
        // Reproduce the pause after a word, long enough for the old debounce.
        await page.waitForTimeout(1500);
        assert.equal(await input.inputValue(), `${originalName} `, "Typing pause replaced the trailing space");
        assert.equal(writes.length, 0, "Typing started a file write");
        assert.equal(deletes.length, 0, "Typing deleted a lorebook");
        await input.press("Tab");
        await page.waitForFunction((name) => {
            const field = document.querySelector(".wiw-root-settings input");
            return field.value === name && !field.disabled;
        }, originalName);
        assert.equal(books.has(originalName), true, "Identity rename deleted its source");
        assert.equal(writes.length, 0);
        assert.equal(deletes.length, 0);
        await input.fill("Renamed fixture");
        await input.press("Enter");
        await page.waitForFunction(() => {
            const field = document.querySelector(".wiw-root-settings input");
            return field.value === "Renamed fixture" && !field.disabled;
        });
        assert.deepEqual(writes, ["Renamed fixture"]);
        assert.deepEqual(deletes, [originalName]);
        assert.equal(books.has(originalName), false);
        assert.equal(books.has("Renamed fixture"), true);
        failDelete = true;
        await input.fill("Partial fixture");
        await input.press("Enter");
        await page.waitForFunction(() => {
            const field = document.querySelector(".wiw-root-settings input");
            return field.value === "Partial fixture" && !field.disabled;
        });
        const warning = page.locator('.wiw-root-settings [role="status"]');
        assert.match(await warning.innerText(), /old lorebook "Renamed fixture" could not be confirmed/);
        assert.equal(books.has("Renamed fixture"), true);
        assert.equal(books.has("Partial fixture"), true);
        assert.equal(await page.locator(".wiw-save-banner").count(), 0);
        await input.press("Enter");
        await input.press("Tab");
        assert.deepEqual(writes, ["Renamed fixture", "Partial fixture"]);
        assert.deepEqual(deletes, [originalName, "Renamed fixture"]);
        failDelete = false;
        books.delete("Partial fixture");
        await page.evaluate(() => globalThis.SillyTavern.getContext().updateWorldInfoList());
        await input.fill("Another name");
        await input.press("Enter");
        const alert = page.locator('.wiw-root-settings [role="alert"]');
        await alert.waitFor();
        assert.match(await alert.innerText(), /The linked lorebook "Partial fixture" is missing/);
        assert.equal(await input.inputValue(), "Another name", "Missing source discarded the draft");
        assert.deepEqual(writes, ["Renamed fixture", "Partial fixture"], "Missing source wrote a book");
        assert.deepEqual(deletes, [originalName, "Renamed fixture"], "Missing source deleted a book");
        const selectFolder = async (name) => {
            // Mobile editors cover the tree; leave through the real sheet control.
            await page.locator(".wiw-sheet-bar button").click();
            await page.getByText(name, { exact: true }).click();
        };
        await selectFolder("Async fixture");
        await input.fill("Delayed fixture");
        await input.press("Enter");
        await pendingSave;
        await selectFolder("Rename fixture");
        await selectFolder("Async fixture");
        assert.equal(await input.isDisabled(), true, "Remount enabled a pending rename");
        assert.equal(await input.inputValue(), "Delayed fixture");
        await selectFolder("Rename fixture");
        releaseSave();
        await page.locator(".toast-message").filter({ hasText: 'Could not rename lorebook "Async source"' }).waitFor();
        await selectFolder("Async fixture");
        assert.equal(await input.inputValue(), "Delayed fixture", "Background failure discarded its draft");
        assert.ok((await alert.innerText()).length > 0);
        assert.equal(await input.isDisabled(), false);
        console.log(`PASS ${astra ? "Astra" : "native"}: typing, identity, rename, cleanup warning, missing source, pending remount, background failure`);
        await context.setOffline(true);
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
    }
} finally {
    await browser.close();
}
