import { describe, expect, it, vi } from "vitest";
import { createLorebookRenameController } from "../../src/core/books/renameDraft";

describe("lorebook rename sessions", () => {
    it("retains a background failure per folder and retries only on explicit confirmation", async () => {
        const rename = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ bookName: "New" });
        const error = vi.fn();
        const controller = createLorebookRenameController({ rename, onBackgroundError: error });
        const field = controller.forFolder("one", "Old");
        field.edit("New");
        await field.confirm();
        expect(error).toHaveBeenCalledExactlyOnceWith('Could not rename lorebook "Old": offline');
        expect(controller.forFolder("one", "Old")).toBe(field);
        expect(field.getSnapshot()).toMatchObject({ value: "New", error: "offline", busy: false });
        expect(controller.forFolder("two", "Other").getSnapshot().value).toBe("Other");
        field.leave();
        expect(rename).toHaveBeenCalledTimes(1);
        await field.confirm();
        expect(rename).toHaveBeenCalledTimes(2);
        expect(field.getSnapshot()).toMatchObject({ value: "New", error: "", busy: false });
    });

    it("keeps a cleanup warning with the resolved name without repeating a committed rename", async () => {
        const warning = vi.fn();
        const rename = vi.fn().mockResolvedValue({ bookName: "New (1)", warning: "Old cleanup unconfirmed" });
        const controller = createLorebookRenameController({ rename, onBackgroundWarning: warning });
        const field = controller.forFolder("one", "Old");
        field.edit("New");
        await field.confirm();
        expect(field.getSnapshot()).toMatchObject({ value: "New (1)", error: "", warning: "Old cleanup unconfirmed" });
        expect(warning).toHaveBeenCalledExactlyOnceWith("Old cleanup unconfirmed");
        // A parent render may publish the new binding after completion.
        field.setName("New (1)");
        expect(field.getSnapshot().warning).toBe("Old cleanup unconfirmed");
        field.leave();
        await field.confirm();
        expect(rename).toHaveBeenCalledTimes(1);
    });

    it("notifies mounted fields through snapshots without duplicate background toasts", async () => {
        const error = vi.fn();
        const warning = vi.fn();
        const rename = vi
            .fn()
            .mockRejectedValueOnce(new Error("offline"))
            .mockResolvedValueOnce({ bookName: "New", warning: "cleanup" });
        const field = createLorebookRenameController({
            rename,
            onBackgroundError: error,
            onBackgroundWarning: warning,
        }).forFolder("one", "Old");
        const changed = vi.fn();
        const unsubscribe = field.subscribe(changed);
        field.edit("New");
        await field.confirm();
        expect(field.getSnapshot().error).toBe("offline");
        expect(changed).toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
        await field.confirm();
        expect(field.getSnapshot().warning).toBe("cleanup");
        expect(warning).not.toHaveBeenCalled();
        unsubscribe();
    });

    it("blocks a second request while in flight and retains its result across reattachment", async () => {
        let resolve!: (value: { bookName: string }) => void;
        const rename = vi.fn(
            () =>
                new Promise<{ bookName: string }>((yes) => {
                    resolve = yes;
                }),
        );
        const controller = createLorebookRenameController({ rename });
        const field = controller.forFolder("one", "Old");
        field.edit("New");
        const pending = field.confirm();
        field.leave();
        controller.forFolder("one", "Old").edit("Duplicate");
        await field.confirm();
        expect(rename).toHaveBeenCalledExactlyOnceWith("one", "New");
        expect(field.getSnapshot()).toMatchObject({ busy: true, value: "New" });
        resolve({ bookName: "New (1)" });
        await pending;
        expect(field.getSnapshot()).toMatchObject({ busy: false, value: "New (1)" });
    });
});
