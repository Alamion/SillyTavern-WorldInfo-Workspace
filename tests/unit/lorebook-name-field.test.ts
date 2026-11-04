// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LorebookNameField } from "../../src/ui/LorebookNameField";
import { createLorebookRenameController, type LorebookRenameController } from "../../src/core/books/renameDraft";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
let controller: LorebookRenameController;
const callbacks = new Map<string, Rename>();
const backgroundError = vi.fn();
type Rename = (next: string) => Promise<string>;
beforeEach(() => {
    vi.useFakeTimers();
    callbacks.clear();
    backgroundError.mockClear();
    controller = createLorebookRenameController({
        rename: async (folderId, name) => {
            const result = await callbacks.get(folderId)!(name);
            return { bookName: result };
        },
        onBackgroundError: backgroundError,
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    act(() => {
        root = createRoot(container);
    });
});
afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
});
function render(name: string, onRename: Rename, key = "folder"): void {
    callbacks.set(key, onRename);
    const draft = controller.forFolder(key, name);
    act(() => root.render(createElement(LorebookNameField, { name, draft, key })));
}
function input(): HTMLInputElement {
    return container.querySelector("input")!;
}
function type(value: string): void {
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
        input().dispatchEvent(new Event("input", { bubbles: true }));
    });
}
async function blur(): Promise<void> {
    await act(async () => {
        input().dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
}
async function enter(isComposing = false): Promise<void> {
    await act(async () => {
        input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing }));
    });
}

describe("lorebook name confirmation (spec 010)", () => {
    it("preserves words and trailing spaces through long typing pauses without renaming", async () => {
        const rename = vi.fn(async (name: string) => name);
        render("Old", rename);
        type("Old ");
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000);
        });
        expect(input().value).toBe("Old ");
        expect(rename).not.toHaveBeenCalled();
        type("Old name");
        await blur();
        expect(rename).toHaveBeenCalledExactlyOnceWith("Old name");
    });
    it("confirms on Enter and shows the resolved server name without waiting for a parent render", async () => {
        const rename = vi.fn(async () => "New book (1)");
        render("Old", rename);
        type("New/book");
        await enter();
        expect(rename).toHaveBeenCalledExactlyOnceWith("New/book");
        expect(input().value).toBe("New book (1)");
        await blur();
        expect(rename).toHaveBeenCalledTimes(1);
    });
    it("does not confirm Enter during IME composition", async () => {
        const rename = vi.fn(async (name: string) => name);
        render("Old", rename);
        type("unfinished");
        await enter(true);
        expect(rename).not.toHaveBeenCalled();
        await enter();
        expect(rename).toHaveBeenCalledExactlyOnceWith("unfinished");
    });
    it("prevents duplicate submissions and editing while the rename is in flight", async () => {
        let resolve!: (name: string) => void;
        const rename = vi.fn(
            () =>
                new Promise<string>((yes) => {
                    resolve = yes;
                }),
        );
        render("Old", rename);
        type("New");
        await enter();
        expect(input().disabled).toBe(true);
        expect(container.querySelector('[role="status"]')?.textContent).toBe("Renaming…");
        await blur();
        expect(rename).toHaveBeenCalledTimes(1);
        await act(async () => resolve("New"));
        expect(input().disabled).toBe(false);
        expect(input().value).toBe("New");
    });
    it("confirms the outgoing draft through its own folder callback on unmount", async () => {
        const first = vi.fn(async (name: string) => name);
        const second = vi.fn(async (name: string) => name);
        render("First", first);
        type("Renamed first");
        await act(async () => render("Second", second, "second-folder"));
        expect(first).toHaveBeenCalledExactlyOnceWith("Renamed first");
        expect(second).not.toHaveBeenCalled();
        expect(input().value).toBe("Second");
    });
    it("keeps failed text and an inline reason, without retrying when the field unmounts", async () => {
        const rename = vi.fn(async () => {
            throw new Error("offline");
        });
        render("Old", rename);
        type("New");
        await blur();
        expect(input().value).toBe("New");
        expect(input().disabled).toBe(false);
        expect(container.querySelector('[role="alert"]')?.textContent).toBe("offline");
        await act(async () => root.render(createElement("div")));
        expect(rename).toHaveBeenCalledTimes(1);
    });
    it("restores a failed draft after leaving the item before its request finishes", async () => {
        let reject!: (error: Error) => void;
        const rename = vi.fn(
            () =>
                new Promise<string>((_resolve, no) => {
                    reject = no;
                }),
        );
        render("Old", rename);
        type("My draft");
        await act(async () => root.render(createElement("div")));
        expect(rename).toHaveBeenCalledExactlyOnceWith("My draft");
        await act(async () => reject(new Error("missing source")));
        expect(backgroundError).toHaveBeenCalledExactlyOnceWith('Could not rename lorebook "Old": missing source');
        render("Old", rename);
        expect(input().value).toBe("My draft");
        expect(container.querySelector('[role="alert"]')?.textContent).toBe("missing source");
        await act(async () => root.render(createElement("div")));
        expect(rename).toHaveBeenCalledTimes(1);
    });
    it("keeps a remounted field busy until its original request completes", async () => {
        let resolve!: (name: string) => void;
        const rename = vi.fn(
            () =>
                new Promise<string>((yes) => {
                    resolve = yes;
                }),
        );
        render("Old", rename);
        type("New");
        await enter();
        await act(async () => root.render(createElement("div")));
        render("Old", rename);
        expect(input().disabled).toBe(true);
        await enter();
        expect(rename).toHaveBeenCalledTimes(1);
        await act(async () => resolve("New"));
        expect(input().value).toBe("New");
        expect(input().disabled).toBe(false);
    });
    it("retains the resolved name and cleanup warning through the parent binding update", async () => {
        const rename = vi.fn(async () => ({ bookName: "New", warning: "Old cleanup unconfirmed" }));
        const draft = createLorebookRenameController({ rename }).forFolder("partial", "Old");
        act(() => root.render(createElement(LorebookNameField, { name: "Old", draft })));
        type("New");
        await enter();
        act(() => root.render(createElement(LorebookNameField, { name: "New", draft })));
        expect(input().value).toBe("New");
        expect(input().getAttribute("aria-invalid")).toBe("false");
        expect(container.querySelector('[role="status"]')?.textContent).toBe("Old cleanup unconfirmed");
        await enter();
        await blur();
        expect(rename).toHaveBeenCalledTimes(1);
    });
    it("shows a rejected precondition and permits another explicit confirmation", async () => {
        const rename = vi
            .fn<Rename>()
            .mockRejectedValueOnce(new Error("This folder is no longer linked to a lorebook."))
            .mockResolvedValueOnce("New");
        render("Old", rename);
        type("New");
        await blur();
        expect(input().value).toBe("New");
        expect(container.querySelector('[role="alert"]')?.textContent).toBe(
            "This folder is no longer linked to a lorebook.",
        );
        await enter();
        expect(rename).toHaveBeenCalledTimes(2);
        expect(container.querySelector('[role="alert"]')).toBeNull();
    });
    it("retains an invalid blank draft with a reason, without submitting it", async () => {
        const rename = vi.fn(async (name: string) => name);
        render("Old", rename);
        type("  ");
        await blur();
        expect(rename).not.toHaveBeenCalled();
        expect(input().value).toBe("  ");
        expect(input().getAttribute("aria-invalid")).toBe("true");
    });
    it("reflects idle external renames without overwriting an unconfirmed draft", () => {
        const rename = vi.fn(async (name: string) => name);
        render("Old", rename);
        render("External", rename);
        expect(input().value).toBe("External");
        type("My draft");
        render("Another external name", rename);
        expect(input().value).toBe("My draft");
    });
    it("uses the Lorebook label without the previous explanatory paragraph", () => {
        render("Old", async (name) => name);
        expect(input().getAttribute("aria-label")).toBe("Lorebook");
        expect(container.querySelector(".wiw-field-label")?.textContent).toBe("Lorebook");
        expect(container.querySelector(".wiw-hint")).toBeNull();
        expect(container.querySelector("label")?.getAttribute("style")).toBeNull();
    });
});
