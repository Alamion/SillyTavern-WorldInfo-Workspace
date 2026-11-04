/** A committed rename may still need manual cleanup of its old file. */
export interface LorebookRenameResult {
    bookName: string;
    warning?: string;
}

export interface LorebookRenameSnapshot {
    value: string;
    busy: boolean;
    error: string;
    warning: string;
}

export interface LorebookRenameDraft {
    getSnapshot(): LorebookRenameSnapshot;
    subscribe(listener: () => void): () => void;
    setName(name: string): void;
    edit(value: string): void;
    confirm(): Promise<void>;
    leave(): void;
}

export interface LorebookRenameController {
    forFolder(folderId: string, name: string): LorebookRenameDraft;
}

interface RenamePorts {
    rename(folderId: string, name: string): Promise<LorebookRenameResult>;
    onBackgroundError?(message: string): void;
    onBackgroundWarning?(message: string): void;
}

/** Keep one transient rename session per folder for the Workspace's lifetime. */
export function createLorebookRenameController(ports: RenamePorts): LorebookRenameController {
    const drafts = new Map<string, LorebookRenameDraft>();
    return {
        forFolder(folderId, name) {
            let draft = drafts.get(folderId);
            if (!draft) {
                draft = createDraft(name, (next) => ports.rename(folderId, next), ports);
                drafts.set(folderId, draft);
            }
            return draft;
        },
    };
}

/** Own the request and draft independently of whether an input is subscribed. */
function createDraft(
    name: string,
    rename: (next: string) => Promise<LorebookRenameResult>,
    ports: RenamePorts,
): LorebookRenameDraft {
    let saved = name;
    let observedName = name;
    let dirty = false;
    let unconfirmed = false;
    let snapshot: LorebookRenameSnapshot = { value: name, busy: false, error: "", warning: "" };
    const listeners = new Set<() => void>();
    const update = (patch: Partial<LorebookRenameSnapshot>): void => {
        snapshot = { ...snapshot, ...patch };
        for (const listener of listeners) listener();
    };
    const reportError = (message: string, source: string): void => {
        if (listeners.size === 0) ports.onBackgroundError?.(`Could not rename lorebook "${source}": ${message}`);
    };
    const confirm = async (): Promise<void> => {
        if (snapshot.busy || !dirty) return;
        const next = snapshot.value;
        unconfirmed = false;
        if (next.trim() === "") {
            const message = "A lorebook name cannot be empty.";
            update({ error: message });
            reportError(message, saved);
            return;
        }
        if (next === saved) {
            dirty = false;
            update({ error: "" });
            return;
        }
        const source = saved;
        update({ busy: true, error: "", warning: "" });
        try {
            const result = await rename(next);
            saved = result.bookName;
            dirty = false;
            update({ value: result.bookName, error: "", warning: result.warning ?? "" });
            if (result.warning && listeners.size === 0) ports.onBackgroundWarning?.(result.warning);
        } catch (reason) {
            const message = reason instanceof Error ? reason.message : String(reason);
            update({ error: message });
            reportError(message, source);
        } finally {
            update({ busy: false });
        }
    };
    return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        setName(next) {
            // A remount may still receive the same render value that preceded
            // completion. Do not replace a resolved result with that stale prop.
            if (next === observedName) return;
            observedName = next;
            const changed = next !== saved;
            saved = next;
            if (changed && !dirty && !snapshot.busy) update({ value: next, error: "", warning: "" });
        },
        edit(value) {
            if (snapshot.busy) return;
            dirty = true;
            unconfirmed = true;
            update({ value, error: "", warning: "" });
        },
        confirm,
        leave() {
            if (unconfirmed) void confirm();
        },
    };
}
