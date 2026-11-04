/* global process, console, document, innerHeight, URL */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const profile = process.env.ST_TEST_PROFILE || "astra";
const count = Number(process.env.WIW_ENTRY_COUNT || 10000);
const bundle = await readFile(new URL("../../dist/index.js", import.meta.url));
const expectedHash = createHash("sha256").update(bundle).digest("hex");
const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const now = "2026-11-02T00:00:00.000Z";

function fixture() {
    const entries = Array.from({ length: count }, (_, i) => ({
        id: `window-entry-${i}`,
        parentId: "window-root",
        kind: "entry",
        name: `Entry ${i}`,
        createdAt: now,
        updatedAt: now,
        native: { uid: i, comment: `Entry ${i}`, content: `Windowing fixture ${i}.`, key: [] },
        sync: { books: { "Windowing fixture": { uid: i, hash: null, status: "in-sync" } } },
    }));
    return {
        version: 1,
        root: {
            id: "workspace-root",
            parentId: null,
            kind: "folder",
            name: "Workspace",
            createdAt: now,
            updatedAt: now,
            expanded: true,
            isWiRoot: false,
            book: null,
            children: [
                {
                    id: "window-root",
                    parentId: "workspace-root",
                    kind: "folder",
                    name: "Windowing fixture",
                    createdAt: now,
                    updatedAt: now,
                    expanded: true,
                    isWiRoot: true,
                    book: { bookName: "Windowing fixture", orphans: [] },
                    children: entries,
                },
            ],
        },
        settings: { sortMode: "custom" },
    };
}

try {
    for (const astra of [false, true]) {
        const context = await browser.newContext({
            viewport: { width: 393, height: 737 },
            isMobile: true,
            hasTouch: true,
        });
        const page = await context.newPage();
        let server = fixture();
        const books = new Map([
            [
                "Windowing fixture",
                { entries: Object.fromEntries(server.root.children[0].children.map((e) => [e.native.uid, e.native])) },
            ],
        ]);
        await page.route("**/api/settings/save", async (route) => {
            server = route.request().postDataJSON().extension_settings.WorldInfoWorkspace;
            await route.fulfill({ json: { result: "ok" } });
        });
        await page.route("**/api/settings/get", async (route) => {
            const response = await route.fetch();
            const body = await response.json();
            const settings = JSON.parse(body.settings);
            settings.extension_settings.WorldInfoWorkspace = server;
            const disabled = new Set(settings.extension_settings.disabledExtensions);
            const name = "third-party/SillyTavern-AstraProjecta";
            if (astra) disabled.delete(name);
            else disabled.add(name);
            settings.extension_settings.disabledExtensions = [...disabled];
            body.settings = JSON.stringify(settings);
            body.world_names = [...books.keys()];
            await route.fulfill({ response, json: body });
        });
        await page.route(/\/api\/worldinfo\/(get|edit|delete|import)$/, async (route) => {
            const data = route.request().postDataJSON();
            const operation = new URL(route.request().url()).pathname.split("/").pop();
            if (operation === "edit") books.set(data.name, data.data);
            if (operation === "delete") books.delete(data.name);
            await route.fulfill({ json: operation === "get" ? books.get(data.name) || { entries: {} } : {} });
        });
        await page.goto(process.env.ST_BASE_URL || "http://127.0.0.1:8634/");
        const loadedBundle = page.waitForResponse((r) =>
            new URL(r.url()).pathname.endsWith("/SillyTavern-WorldInfo-Workspace/dist/index.js"),
        );
        await page.locator("#userList .userHandle").getByText(profile, { exact: true }).click();
        assert.equal(
            createHash("sha256")
                .update(await (await loadedBundle).body())
                .digest("hex"),
            expectedHash,
            `Profile ${profile} serves an outdated Workspace bundle`,
        );
        await page.locator("#wiw_open_workspace").waitFor({ state: "attached" });
        if (astra) {
            await page.getByRole("button", { name: "Open Main UI", exact: true }).click();
            await page.getByRole("button", { name: "Lorebook", exact: true }).click();
        } else await page.locator("#WI-SP-button").click();
        const start = Date.now();
        await page.locator("#wiw_open_workspace").click({ noWaitAfter: true });
        // Wait past the native drawer's opening animation; a tiny transient
        // height must not make a collapsed tree count as a successful window.
        await page.waitForFunction(() => document.querySelector(".wiw-tree")?.clientHeight >= 200);
        const layout = await page.locator(".wiw-tree").evaluate((tree) => ({
            rows: tree.querySelectorAll(".wiw-tree-row").length,
            height: tree.clientHeight,
            viewport: innerHeight,
            scrolls: tree.scrollHeight > tree.clientHeight,
        }));
        assert.ok(layout.rows < 100, `Unbounded DOM: ${JSON.stringify(layout)}`);
        assert.ok(
            layout.height <= layout.viewport && layout.height >= 200,
            `Unbounded tree height: ${JSON.stringify(layout)}`,
        );
        assert.ok(layout.scrolls);
        const openMs = Date.now() - start;
        await page.locator(".wiw-tree").getByText("Entry 0", { exact: true }).click();
        const renameStart = Date.now();
        await page.locator(".wiw-node-name").fill("Renamed windowed entry");
        await page.locator(".wiw-tree").getByText("Renamed windowed entry", { exact: true }).waitFor({ timeout: 5000 });
        const renameMs = Date.now() - renameStart;
        await page.locator(".wiw-sheet-bar button").click();
        await page.locator(".wiw-tree").evaluate((tree) => {
            tree.scrollTop = tree.scrollHeight;
        });
        await page
            .locator(".wiw-tree")
            .getByText(`Entry ${count - 1}`, { exact: true })
            .waitFor({ timeout: 5000 });
        assert.ok((await page.locator(".wiw-tree-row").count()) < 100, "Scrolling expanded the entire DOM");
        console.log(JSON.stringify({ result: "PASS", profile, astra, count, openMs, renameMs, ...layout }));
        await context.setOffline(true);
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
    }
} finally {
    await browser.close();
}
