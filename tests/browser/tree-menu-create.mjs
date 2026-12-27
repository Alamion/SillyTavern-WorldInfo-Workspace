/* global process, console, URL, MouseEvent, window, innerWidth, innerHeight, document */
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
const now = "2026-12-26T00:00:00.000Z";

function fixture() {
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
                    id: "menu-folder",
                    parentId: "workspace-root",
                    kind: "folder",
                    name: "Menu fixture",
                    createdAt: now,
                    updatedAt: now,
                    expanded: true,
                    isWiRoot: false,
                    book: null,
                    children: [
                        {
                            id: "target-folder",
                            parentId: "menu-folder",
                            kind: "folder",
                            name: "Target folder",
                            createdAt: now,
                            updatedAt: now,
                            expanded: false,
                            isWiRoot: false,
                            book: null,
                            children: [],
                        },
                        {
                            id: "target-entry",
                            parentId: "menu-folder",
                            kind: "entry",
                            name: "Target entry",
                            createdAt: now,
                            updatedAt: now,
                            native: { uid: 0, comment: "Target entry", content: "", key: [] },
                            sync: { books: {} },
                        },
                        {
                            id: "target-image",
                            parentId: "menu-folder",
                            kind: "image",
                            name: "Target image",
                            createdAt: now,
                            updatedAt: now,
                            src: "",
                            caption: "",
                            sync: { books: {} },
                        },
                    ],
                },
            ],
        },
        settings: { sortMode: "custom", layout: { treeWidth: 300, treeCollapsed: false, assistantWidth: 360, previewWidth: 360 } },
    };
}

try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    let workspace = fixture();
    // Virtual server state only; no user settings or lorebooks are modified.
    await page.route("**/api/settings/save", async (route) => {
        workspace = route.request().postDataJSON().extension_settings.WorldInfoWorkspace;
        await route.fulfill({ json: { result: "ok" } });
    });
    await page.route("**/api/settings/get", async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        const settings = JSON.parse(body.settings);
        settings.extension_settings.WorldInfoWorkspace = workspace;
        const disabled = new Set(settings.extension_settings.disabledExtensions);
        disabled.add("third-party/SillyTavern-AstraProjecta");
        settings.extension_settings.disabledExtensions = [...disabled];
        body.settings = JSON.stringify(settings);
        body.world_names = [];
        await route.fulfill({ response, json: body });
    });
    await page.route(/\/api\/worldinfo\/(get|edit|delete|list|import)$/, async (route) => {
        const data = route.request().postDataJSON();
        const operation = new URL(route.request().url()).pathname.split("/").pop();
        await route.fulfill({
            json: operation === "get" ? { entries: {} } : operation === "list" ? [] : { name: data?.name },
        });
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
    await page.locator("#WI-SP-button").click();
    await page.locator("#wiw_open_workspace").click();
    await page.locator(".wiw-tree-row").filter({ hasText: "Target folder" }).waitFor();

    const rows = page.locator(".wiw-tree-row");
    const row = (name) => rows.filter({ hasText: name }).first();
    const waitSaved = async (predicate) => {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
            if (predicate(workspace)) return;
            await page.waitForTimeout(100);
        }
        throw new Error("saved workspace did not reach expected state");
    };
    const menu = page.locator(".wiw-tree-menu");
    const menuLabels = async () => (await menu.locator(".wiw-tree-menu-item").allInnerTexts()).map((text) => text.trim());

    // Folder target: creates inside the clicked folder and expands it.
    await row("Target folder").click({ button: "right" });
    await menu.waitFor();
    const labels = await menuLabels();
    assert.equal(labels[0], "New");
    assert.ok(!labels.includes("New entry"), "Creation items are not nested in the submenu");
    assert.equal(await menu.locator(".wiw-tree-menu-separator").count(), 3);
    await menu.locator(".wiw-tree-menu-parent").click();
    const submenu = page.locator(".wiw-tree-submenu");
    await submenu.waitFor();
    assert.deepEqual(
        (await submenu.locator(".wiw-tree-menu-item").allInnerTexts()).map((text) => text.trim()),
        ["New entry", "New folder", "New image"],
    );
    if (process.env.WIW_SCREENSHOT) {
        await page.screenshot({ path: process.env.WIW_SCREENSHOT });
    }
    await submenu.getByText("New entry", { exact: true }).click();
    await waitSaved((state) => {
        const folder = state.root.children[0].children.find((node) => node.id === "target-folder");
        return folder?.expanded === true && folder.children.some((node) => node.kind === "entry" && node.name === "New Entry");
    });
    assert.equal(await menu.count(), 0, "Menu stayed open after creation");
    assert.equal(await submenu.count(), 0, "Submenu stayed open after creation");
    await row("New Entry").waitFor();
    assert.match(await row("New Entry").getAttribute("class"), /wiw-selected/);
    const folderIndent = await row("Target folder").evaluate((el) => el.style.paddingLeft);
    const newIndent = await row("New Entry").evaluate((el) => el.style.paddingLeft);
    assert.notEqual(newIndent, folderIndent);

    // Entry target: creates a folder beside it in the same parent folder; no folder-only group.
    await row("Target entry").click({ button: "right" });
    const entryLabels = await menuLabels();
    assert.ok(!entryLabels.includes("Export folder to markdown…"));
    assert.equal(await menu.locator(".wiw-tree-menu-separator").count(), 2);
    await menu.locator(".wiw-tree-menu-parent").click();
    await submenu.getByText("New folder", { exact: true }).click();
    await waitSaved((state) => {
        const folder = state.root.children[0];
        const target = folder.children.find((node) => node.id === "target-entry");
        return (
            folder.children.some((node) => node.kind === "folder" && node.name === "New Folder") &&
            target?.kind === "entry" &&
            !Array.isArray(target.children)
        );
    });

    // Image target: creates an image beside it in the same parent folder.
    await row("Target image").click({ button: "right" });
    await menu.locator(".wiw-tree-menu-parent").click();
    await submenu.getByText("New image", { exact: true }).click();
    await waitSaved((state) => {
        const folder = state.root.children[0];
        return folder.children.some((node) => node.kind === "image" && node.name === "New Image");
    });

    // Pointer near a viewport corner must not push the menu off-screen.
    await row("Target folder").evaluate((el) => {
        el.dispatchEvent(
            new MouseEvent("contextmenu", {
                bubbles: true,
                cancelable: true,
                clientX: window.innerWidth - 2,
                clientY: window.innerHeight - 2,
            }),
        );
    });
    await menu.waitFor();
    const bounds = await menu.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
            styleLeft: el.style.left,
            styleTop: el.style.top,
            viewportWidth: innerWidth,
            viewportHeight: innerHeight,
        };
    });
    assert.ok(
        bounds.right <= bounds.viewportWidth && bounds.bottom <= bounds.viewportHeight,
        `Menu left the viewport: ${JSON.stringify(bounds)}`,
    );
    await page.keyboard.press("Escape");

    console.log(JSON.stringify({ result: "PASS", profile, labels, entryLabels, bounds }));
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await context.close();

    // Narrow touch viewport: long-press opens the menu and the submenu expands
    // inline instead of clipping past the screen edge.
    const mobile = await browser.newContext({
        viewport: { width: 393, height: 737 },
        isMobile: true,
        hasTouch: true,
    });
    const mobilePage = await mobile.newPage();
    let mobileWorkspace = fixture();
    await mobilePage.route("**/api/settings/save", async (route) => {
        mobileWorkspace = route.request().postDataJSON().extension_settings.WorldInfoWorkspace;
        await route.fulfill({ json: { result: "ok" } });
    });
    await mobilePage.route("**/api/settings/get", async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        const settings = JSON.parse(body.settings);
        settings.extension_settings.WorldInfoWorkspace = mobileWorkspace;
        const disabled = new Set(settings.extension_settings.disabledExtensions);
        disabled.add("third-party/SillyTavern-AstraProjecta");
        settings.extension_settings.disabledExtensions = [...disabled];
        body.settings = JSON.stringify(settings);
        body.world_names = [];
        await route.fulfill({ response, json: body });
    });
    await mobilePage.route(/\/api\/worldinfo\/(get|edit|delete|list|import)$/, async (route) => {
        const data = route.request().postDataJSON();
        const operation = new URL(route.request().url()).pathname.split("/").pop();
        await route.fulfill({
            json: operation === "get" ? { entries: {} } : operation === "list" ? [] : { name: data?.name },
        });
    });
    await mobilePage.goto(process.env.ST_BASE_URL || "http://127.0.0.1:8634/");
    const mobileBundle = mobilePage.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith("/SillyTavern-WorldInfo-Workspace/dist/index.js"),
    );
    await mobilePage.locator("#userList .userHandle").getByText(profile, { exact: true }).click();
    assert.equal(
        createHash("sha256").update(await (await mobileBundle).body()).digest("hex"),
        expectedHash,
        `Profile ${profile} serves an outdated Workspace bundle`,
    );
    await mobilePage.locator("#wiw_open_workspace").waitFor({ state: "attached" });
    await mobilePage.locator("#WI-SP-button").click();
    await mobilePage.locator("#wiw_open_workspace").click();
    const mobileRow = mobilePage.locator(".wiw-tree-row").filter({ hasText: "Target folder" }).first();
    await mobileRow.waitFor();
    const box = await mobileRow.boundingBox();
    await mobileRow.dispatchEvent("pointerdown", {
        pointerType: "touch",
        pointerId: 1,
        clientX: Math.round(box.x + box.width / 2),
        clientY: Math.round(box.y + box.height / 2),
    });
    const mobileMenu = mobilePage.locator(".wiw-tree-menu");
    await mobileMenu.waitFor({ timeout: 2000 });
    await mobileMenu.locator(".wiw-tree-menu-parent").tap();
    const mobileSubmenu = mobilePage.locator(".wiw-tree-submenu-inline");
    await mobileSubmenu.waitFor();
    const mobileBounds = await mobilePage.evaluate(() => {
        const menu = document.querySelector(".wiw-tree-menu").getBoundingClientRect();
        const submenu = document.querySelector(".wiw-tree-submenu-inline").getBoundingClientRect();
        return {
            menu: { left: menu.left, right: menu.right, top: menu.top, bottom: menu.bottom },
            submenu: { left: submenu.left, right: submenu.right, top: submenu.top, bottom: submenu.bottom },
            viewport: { width: innerWidth, height: innerHeight },
        };
    });
    for (const rect of [mobileBounds.menu, mobileBounds.submenu]) {
        assert.ok(
            rect.left >= 0 &&
                rect.right <= mobileBounds.viewport.width &&
                rect.top >= 0 &&
                rect.bottom <= mobileBounds.viewport.height,
            `Mobile menu left the viewport: ${JSON.stringify(mobileBounds)}`,
        );
    }
    if (process.env.WIW_MOBILE_SCREENSHOT) {
        await mobilePage.screenshot({ path: process.env.WIW_MOBILE_SCREENSHOT });
    }
    await mobileSubmenu.getByText("New folder", { exact: true }).tap();
    await mobilePage.waitForFunction(() => !document.querySelector(".wiw-tree-menu"));
    const deadline = Date.now() + 5000;
    while (
        Date.now() < deadline &&
        !mobileWorkspace.root.children[0].children
            .find((node) => node.id === "target-folder")
            ?.children.some((node) => node.kind === "folder" && node.name === "New Folder")
    ) {
        await mobilePage.waitForTimeout(100);
    }
    assert.ok(
        mobileWorkspace.root.children[0].children
            .find((node) => node.id === "target-folder")
            ?.children.some((node) => node.kind === "folder" && node.name === "New Folder"),
        "Mobile submenu action did not create inside the folder",
    );
    console.log(JSON.stringify({ result: "PASS_MOBILE", profile, mobileBounds }));
    await mobilePage.unrouteAll({ behavior: "ignoreErrors" });
    await mobile.close();
} finally {
    await browser.close();
}
