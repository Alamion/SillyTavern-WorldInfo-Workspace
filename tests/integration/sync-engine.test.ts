// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativeWorldInfoEntry } from '../../src/global';
import {
    isFreshRecovery,
    migrate,
    createEntryNode,
    createFolderNode,
    createImageNode,
} from '../../src/core/state/schema';
import { bulkSetDisable, commitEntryField, reorderChild } from '../../src/core/tree/operations';
import { fingerprintEntry } from '../../src/core/sync/fingerprint';
import { onSaveEvent } from '../../src/adapters/saveEvents';
import { buildRig, type Rig } from '../support/fakeHost';


/**
 * Integration harness: the REAL sync engine + adapters driven against a host
 * fake that mirrors the app's verified mechanics (research R1):
 * - loadWorldInfo clones on get (StructuredCloneMap cloneOnGet),
 * - saveWorldInfo stores the CALLER'S reference (cloneOnSet: false) and emits
 *   WORLDINFO_UPDATED(name, data) with that same reference,
 * - world_names updates through updateWorldInfoList.
 * No human in the loop: every scenario below is one of the user's manual steps.
 */

const NOW = '2026-09-08T00:00:00.000Z';

/** Adds root 'R' (WI root bound to 'Book') with one in-sync entry (uid 5). */
function seedSyncedRoot(rig: Rig, bookName = 'Book'): string {
    const state = rig.store.getState();
    const root = createFolderNode({ id: 'R', parentId: state.root.id, name: 'Root', now: NOW });
    root.isWiRoot = true;
    root.book = { bookName, orphans: [], tombstones: [] };
    const entry = createEntryNode({ id: 'e1', parentId: 'R', name: 'Alpha', now: NOW, nativeUid: 5 });
    entry.sync = {
        books: {
            [bookName]: { uid: 5, hash: fingerprintEntry(entry.native), status: 'in-sync' },
        },
    };
    root.children.push(entry);
    rig.store.update((draft) => {
        draft.root.children.push(root);
    });
    rig.host.books.set(bookName, {
        entries: { '5': structuredClone(entry.native) },
    });
    void rig.host.updateWorldInfoList();
    return bookName;
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('sync engine integration (FakeWorldHost)', () => {
    it.each(['missing', 'unlinked'])('rejects renaming a %s folder without changing state or books', async (kind) => {
        const rig = buildRig();
        const before = rig.store.getState();
        const id = kind === 'missing' ? 'removed-folder' : before.root.id;
        const save = vi.spyOn(rig.host, 'saveWorldInfo');
        await expect(rig.engine.renameRootBook(id, 'New')).rejects.toThrow(
            'This folder is no longer linked to a lorebook.'
        );
        expect(rig.store.getState()).toBe(before);
        expect(save).not.toHaveBeenCalled();
        expect(rig.events).toHaveLength(0);
    });

    it('a missing rename source reports its bound name and preserves the workspace', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig, 's');
        rig.host.books.delete('s');
        await rig.host.updateWorldInfoList();
        const before = rig.store.getState();
        const save = vi.spyOn(rig.host, 'saveWorldInfo');
        await expect(rig.engine.renameRootBook('R', 'New')).rejects.toThrow('The linked lorebook "s" is missing');
        expect(rig.store.getState()).toBe(before);
        expect(save).not.toHaveBeenCalled();
        expect(rig.events.filter(({ payload }) => (payload as { action?: string }).action === 'book-renamed')).toHaveLength(0);
    });

    it('renaming preserves entry sync identity before deleting the original book', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        rig.store.update((draft) => {
            const folder = draft.root.children[0];
            const entry = folder?.kind === 'folder' ? folder.children[0] : undefined;
            if (entry?.kind === 'entry') {
                entry.sync.books.Other = { uid: 19, hash: 'independent', status: 'in-sync' };
            }
            if (folder?.kind === 'folder' && folder.book) {
                folder.book.orphans = [{ uid: 20, name: 'Retained' }];
                folder.book.tombstones = [30];
            }
        });
        rig.host.books.get('Book')!.extensions = { custom: 'keep' };
        const before = structuredClone(rig.store.getState().root.children[0]);
        let boundAtDelete: string | undefined;
        vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
            const body = JSON.parse(String(init.body)) as { fileName?: string; name?: string };
            if (url === '/api/files/sanitize-filename') {
                return { ok: true, json: async () => ({ fileName: body.fileName }) } as Response;
            }
            if (url === '/api/worldinfo/delete' && body.name) {
                const folder = rig.store.getState().root.children[0];
                boundAtDelete = folder?.kind === 'folder' ? folder.book?.bookName : undefined;
                rig.host.books.delete(body.name);
                rig.host.server.delete(body.name);
                return { ok: true } as Response;
            }
            throw new Error(`Unexpected fetch: ${url}`);
        });
        try {
            await rig.engine.renameRootBook('R', 'Renamed');
            expect(boundAtDelete).toBe('Renamed');
            const folder = rig.store.getState().root.children[0];
            if (folder?.kind !== 'folder' || before?.kind !== 'folder') throw new Error('Missing root');
            const entry = folder.children[0];
            const original = before.children[0];
            if (entry?.kind !== 'entry' || original?.kind !== 'entry') throw new Error('Missing entry');
            expect(entry.sync.books.Renamed).toEqual(original.sync.books.Book);
            expect(entry.sync.books.Book).toBeUndefined();
            expect(entry.sync.books.Other).toEqual(original.sync.books.Other);
            expect(folder.book?.orphans).toEqual(before.book?.orphans);
            expect(folder.book?.tombstones).toEqual(before.book?.tombstones);
            expect(rig.host.server.get('Renamed')?.extensions).toEqual({ custom: 'keep' });
            rig.store.update((draft) => {
                const root = draft.root.children[0];
                const child = root?.kind === 'folder' ? root.children[0] : undefined;
                if (child?.kind === 'entry') {
                    child.native.content = 'after rename';
                    child.sync.books.Renamed!.status = 'dirty';
                }
            });
            await rig.advanceTimers();
            const book = rig.host.server.get('Renamed');
            expect(Object.keys(book?.entries ?? {})).toEqual(['5']);
            expect(book?.entries['5']?.content).toBe('after rename');
            expect(rig.host.books.has('Book')).toBe(false);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('cleanup failure preserves the committed binding, sync identity and one rename hook', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        vi.stubGlobal('fetch', async (url: string) => url === '/api/files/sanitize-filename'
            ? { ok: true, json: async () => ({ fileName: 'Renamed' }) } as Response
            : { ok: false, status: 500 } as Response);
        try {
            const result = await rig.engine.renameRootBook('R', 'Renamed');
            expect(result).toMatchObject({ bookName: 'Renamed', warning: expect.stringContaining('"Book"') });
            const folder = rig.store.getState().root.children[0];
            if (folder?.kind !== 'folder' || folder.children[0]?.kind !== 'entry') throw new Error('Missing fixture');
            expect(folder.book?.bookName).toBe('Renamed');
            expect(folder.children[0].sync.books.Renamed?.uid).toBe(5);
            expect(folder.children[0].sync.books.Book).toBeUndefined();
            expect(rig.host.books.has('Book')).toBe(true);
            expect(rig.host.server.has('Renamed')).toBe(true);
            expect(rig.events.filter(({ payload }) => (payload as { action?: string }).action === 'book-renamed')).toHaveLength(1);
        } finally { vi.unstubAllGlobals(); }
    });

    it('an identity rename changes no state and emits no rename hook', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        const before = rig.store.getState();
        vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ fileName: 'Book' }) }) as Response);
        try {
            expect(await rig.engine.renameRootBook('R', 'Book ')).toEqual({ bookName: 'Book' });
            expect(rig.store.getState()).toBe(before);
            expect(rig.host.books.has('Book')).toBe(true);
            expect(rig.events.filter(({ payload }) => (payload as { action?: string }).action === 'book-renamed')).toHaveLength(0);
        } finally { vi.unstubAllGlobals(); }
    });

    it('a failed rename copy keeps the original binding and book intact', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        const before = rig.store.getState();
        rig.host.offline = true;
        const calls: string[] = [];
        vi.stubGlobal('fetch', async (url: string) => {
            calls.push(url);
            return { ok: true, json: async () => ({ fileName: 'Renamed' }) } as Response;
        });
        try {
            await expect(rig.engine.renameRootBook('R', 'Renamed')).rejects.toThrow();
            expect(rig.store.getState()).toBe(before);
            expect(rig.host.books.has('Book')).toBe(true);
            expect(rig.host.server.has('Renamed')).toBe(false);
            expect(calls).not.toContain('/api/worldinfo/delete');
        } finally { vi.unstubAllGlobals(); }
    });

    it('A: workspace edit reaches the native book (debounced push)', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);

        rig.store.update((draft) => {
            const node = draft.root.children[0]!;
            if (node.kind === 'folder') {
                const entry = node.children[0]!;
                if (entry.kind === 'entry') {
                    entry.native.content = 'workspace edit';
                    entry.sync.books['Book']!.status = 'dirty';
                }
            }
        });
        await rig.advanceTimers();

        const book = rig.host.books.get('Book')!;
        expect(book.entries['5']?.content).toBe('workspace edit');
        const entry = rig.store.getState().root.children[0]!;
        expect(
            entry.kind === 'folder' &&
                entry.children[0]!.kind === 'entry' &&
                ((entry.children[0] as { sync: { books: Record<string, { status: string }> } }).sync.books['Book']
                    ?.status ?? 'new')
        ).toBe('in-sync');
    });

    it('B: native edit of a clean entry refreshes the workspace silently (no banner)', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);

        await rig.host.nativeSave('Book', (book) => {
            book.entries['5']!.content = 'native edit';
            book.entries['5']!.comment = 'Renamed natively';
        });
        await rig.advanceTimers();

        const root = rig.store.getState().root.children[0]!;
        const entry =
            root.kind === 'folder'
                ? (root.children[0] as {
                      kind: string;
                      native: { content: string; comment: string };
                      name: string;
                      sync: { books: Record<string, { status: string }> };
                  })
                : null;
        expect(entry?.native.content).toBe('native edit');
        expect(entry?.name).toBe('Renamed natively');
        expect(entry?.sync.books['Book']?.status).toBe('in-sync');
        expect(rig.engine.getReports().size).toBe(0);
    });

    it('C: native ADD is auto-imported with its uid (no duplicates, no banner)', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);

        const alien = createEntryNode({
            id: 'alien',
            parentId: 'R',
            name: 'Native made',
            now: NOW,
            nativeUid: 9,
        });
        alien.native.comment = 'Native made';
        await rig.host.nativeSave('Book', (book) => {
            book.entries['9'] = structuredClone(alien.native);
        });
        await rig.advanceTimers();

        const root = rig.store.getState().root.children[0]!;
        if (root.kind !== 'folder') {
            throw new Error('expected folder');
        }
        const entries = root.children.filter((node) => node.kind === 'entry');
        expect(entries).toHaveLength(2);
        const uids = entries
            .map((node) => (node.kind === 'entry' ? (node.sync.books['Book']?.uid ?? null) : null))
            .sort();
        expect(uids).toEqual([5, 9]);
        expect(rig.engine.getReports().size).toBe(0);
    });

    it('D: workspace delete is honored — tombstone prevents resurrection, push removes the native copy', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);

        rig.store.update((draft) => {
            const root = draft.root.children[0]!;
            if (root.kind === 'folder') {
                root.children.splice(0, 1);
            }
        });
        rig.engine.recordEntityDeletions([{ bookName: 'Book', uid: 5 }]);
        rig.engine.markBooksDirty(['Book']);
        await rig.advanceTimers();

        const book = rig.host.books.get('Book')!;
        expect(book.entries['5']).toBeUndefined();
        expect(book.entries).toEqual({});
        const root = rig.store.getState().root.children[0]!;
        expect(root.kind === 'folder' && root.book?.tombstones).toEqual([]);
    });

    it('D2: deletion intent survives the UI delete order (record → replace-from-current)', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);

        // Fixed UI order: record tombstones (store.update), then replace built
        // from the CURRENT state (thunk-based applyOperation) — never from a
        // stale render snapshot, which would erase the tombstone and let the
        // auto-merge resurrect the deleted entity.
        rig.engine.recordEntityDeletions([{ bookName: 'Book', uid: 5 }]);
        const current = rig.store.getState();
        const currentRoot = current.root.children[0]!;
        if (currentRoot.kind === 'folder') {
            currentRoot.children = currentRoot.children.filter((node) => node.id !== 'e1');
        }
        rig.store.replace(current);

        const root = rig.store.getState().root.children[0]!;
        expect(root.kind === 'folder' && (root.book?.tombstones ?? [])).toEqual([5]);

        rig.engine.markBooksDirty(['Book']);
        await rig.advanceTimers();
        const book = rig.host.books.get('Book')!;
        expect(book.entries['5']).toBeUndefined();
        const after = rig.store.getState().root.children[0]!;
        expect(after.kind === 'folder' && after.children.some((node) => node.id === 'e1')).toBe(false);
    });

    it('E: native delete of a clean entry mirrors into the workspace; dirty copies survive', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        rig.store.update((draft) => {
            const root = draft.root.children[0]!;
            if (root.kind === 'folder') {
                const dirty = createEntryNode({
                    id: 'e2',
                    parentId: 'R',
                    name: 'Dirty',
                    now: NOW,
                    nativeUid: 6,
                });
                dirty.sync = {
                    books: { Book: { uid: 6, hash: 'stale', status: 'dirty' } },
                };
                root.children.push(dirty);
            }
        });

        await rig.host.nativeSave('Book', (book) => {
            delete book.entries['5'];
            delete book.entries['6'];
        });
        await rig.advanceTimers();

        const root = rig.store.getState().root.children[0]!;
        if (root.kind !== 'folder') {
            throw new Error('expected folder');
        }
        const ids = root.children.map((node) => node.id);
        expect(ids).toEqual(['e2']); // clean mirrors out, dirty survives
    });

    it('F: both-sides-edited blocks with a banner (conflict), resolution applies', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        rig.store.update((draft) => {
            const root = draft.root.children[0]!;
            if (root.kind === 'folder') {
                const entry = root.children[0]!;
                if (entry.kind === 'entry') {
                    entry.native.content = 'workspace version';
                    entry.sync.books['Book']!.status = 'dirty';
                }
            }
        });
        await rig.host.nativeSave('Book', (book) => {
            book.entries['5']!.content = 'native version';
        });

        await rig.engine.pushPendingNow('test');
        const report = rig.engine.getReports().get('Book');
        expect(report?.blocked).toBe(true);
        expect(report?.driftedUids).toEqual([5]);

        const plan = await rig.engine.planBoundImportFor('Book');
        expect(plan?.conflicts).toHaveLength(1);
        await rig.engine.applyBoundImport('Book', plan!, new Map([['e1', 'take-native' as const]]));
        const root = rig.store.getState().root.children[0]!;
        const entry = root.kind === 'folder' ? root.children[0] : null;
        expect(entry?.kind === 'entry' && entry.native.content).toBe('native version');
        expect(entry?.kind === 'entry' && entry.sync.books['Book']?.status).toBe('in-sync');
    });

    it('G: adopt merges the native book ONCE — re-import adds nothing (no duplicate folders/entities)', async () => {
        const rig = buildRig();
        const seed = createEntryNode({ id: 't', parentId: 'x', name: 'x', now: NOW, nativeUid: 1 });
        seed.native.comment = 'First';
        rig.host.books.set('Alder', { entries: { '1': structuredClone(seed.native) } });
        await rig.host.updateWorldInfoList();
        rig.store.update((draft) => {
            draft.root.children.push(
                createFolderNode({ id: 'F', parentId: draft.root.id, name: 'Alder', now: NOW })
            );
        });

        await rig.engine.designateRoot('F', 'adopt', 'Alder');
        const plan1 = await rig.engine.planBoundImportFor('Alder');
        await rig.engine.applyBoundImport('Alder', plan1!, new Map());

        const root = rig.store.getState().root.children[0]!;
        if (root.kind !== 'folder') {
            throw new Error('expected folder');
        }
        expect(root.children).toHaveLength(1);
        expect(
            root.children[0]!.kind === 'entry' && root.children[0]!.sync.books['Alder']?.uid
        ).toBe(1);

        // Re-import must be a no-op (identity by uid), not a second folder/copy.
        await rig.engine.importUnboundBook('Alder').catch(() => undefined);
        const roots = rig.store.getState().root.children.filter(
            (node) => node.kind === 'folder' && node.isWiRoot
        );
        expect(roots).toHaveLength(1);
        expect(root.children).toHaveLength(1);
    });

    it('H: raw native entries missing fields (no role) never block the push', async () => {
        const rig = buildRig();
        const bookName = seedSyncedRoot(rig);
        rig.host.books.set(bookName, {
            entries: {
                '5': { uid: 5, key: [], comment: 'Raw', content: 'x' } as unknown as NativeWorldInfoEntry,
            },
        });

        rig.engine.markBooksDirty([bookName]);
        await rig.advanceTimers();

        const book = rig.host.books.get(bookName)!;
        const entry = book.entries['5']!;
        expect((entry as { role?: number }).role).toBe(0);
        expect((entry as { position?: number }).position).toBe(0);
        expect(Object.keys(book.entries)).toEqual(['5']);
    });

    it('I: book file deleted natively (updateWorldInfoList drop) — loadBook gate reports missing, no crash', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        rig.host.books.delete('Book');
        rig.host.world_names = rig.host.world_names.filter((name) => name !== 'Book');

        rig.engine.markBooksDirty(['Book']);
        await rig.advanceTimers();
        expect(rig.store.getState().root.children).toHaveLength(1);
    });

    it('K: workspace-created entity under a fresh root reaches the book (trace regression)', async () => {
        const rig = buildRig();
        const root = createFolderNode({ id: 'R', parentId: 'workspace-root', name: 'The new being', now: NOW });
        rig.store.update((draft) => {
            draft.root.children.push(root);
        });
        rig.host.books.set('Seed', { entries: {} });
        await rig.host.updateWorldInfoList();

        await rig.engine.designateRoot('R', 'create');
        const entry = createEntryNode({
            id: 'e1',
            parentId: 'R',
            name: 'New being',
            now: NOW,
            nativeUid: 900001,
        });
        rig.store.update((draft) => {
            const r = draft.root.children[0]!;
            if (r.kind === 'folder') {
                entry.parentId = r.id;
                r.children.push(entry);
            }
        });
        await rig.advanceTimers();

        const book = rig.host.books.get('The new being')!;
        expect(Object.keys(book.entries).length).toBeGreaterThanOrEqual(1);
        const pushed = Object.values(book.entries)[0]!;
        expect(pushed.role).toBe(0);
        expect(pushed.comment).toBe('New being');
        const after = rig.store.getState().root.children[0]!;
        const child =
            after.kind === 'folder'
                ? (after.children[0] as { sync: { books: Record<string, { status: string }> } })
                : null;
        expect(child?.sync.books['The new being']?.status).toBe('in-sync');
    });

    it('L: native editor re-save with role NaN → silent heal, push proceeds, no banner (trace regression)', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);

        await rig.host.nativeSave('Book', (book) => {
            (book.entries['5'] as unknown as Record<string, unknown>)['role'] = Number.NaN;
            book.entries['5']!.content = 'edited natively';
        });
        await rig.advanceTimers();

        const root = rig.store.getState().root.children[0]!;
        const entry =
            root.kind === 'folder'
                ? (root.children[0] as { kind: string; native: { role: number; content: string }; sync: { books: Record<string, { status: string }> } })
                : null;
        expect(entry?.native.role).toBe(0); // healed by normalization
        expect(entry?.native.content).toBe('edited natively');
        expect(entry?.sync.books['Book']?.status).toBe('in-sync');
        expect(rig.engine.getReports().size).toBe(0);

        // A workspace write pushes the healed entry back into the book.
        rig.store.update((draft) => {
            const r = draft.root.children[0]!;
            if (r.kind === 'folder') {
                const e = r.children[0]!;
                if (e.kind === 'entry') {
                    e.native.content = 'workspace touch';
                    e.sync.books['Book']!.status = 'dirty';
                }
            }
        });
        await rig.advanceTimers();
        const book = rig.host.books.get('Book')!;
        expect((book.entries['5'] as unknown as { role: number }).role).toBe(0);
    });

    it('N: adopt → first push never wipes the adopted book (merge-under-force regression)', async () => {
        const rig = buildRig();
        const seed = createEntryNode({ id: 't', parentId: 'x', name: 'x', now: NOW, nativeUid: 1 });
        seed.native.comment = 'Native lore';
        rig.host.books.set('Alder', { entries: { '1': structuredClone(seed.native) } });
        await rig.host.updateWorldInfoList();
        rig.store.update((draft) => {
            draft.root.children.push(
                createFolderNode({ id: 'F', parentId: draft.root.id, name: 'Alder', now: NOW })
            );
        });

        await rig.engine.designateRoot('F', 'adopt', 'Alder');
        await rig.advanceTimers();

        const book = rig.host.books.get('Alder')!;
        expect(book.entries['1']).toBeDefined();
        const root = rig.store.getState().root.children[0]!;
        expect(root.kind === 'folder' && root.children).toHaveLength(1);
    });
});

describe('images and nested WI (workspace-only images; two-book intersection)', () => {
    it('M: images are workspace-only — never exported, never counted as entries', async () => {
        const rig = buildRig();
        const root = createFolderNode({ id: 'R', parentId: 'workspace-root', name: 'Root', now: NOW });
        const entry = createEntryNode({ id: 'e1', parentId: 'R', name: 'Text', now: NOW, nativeUid: 1 });
        const image = createImageNode({ id: 'img1', parentId: 'R', name: 'Map', now: NOW });
        image.src = 'https://x/map.png';
        image.caption = 'The Span';
        root.children.push(entry, image);
        rig.store.update((draft) => {
            draft.root.children.push(root);
        });

        await rig.engine.designateRoot('R', 'create');
        await rig.advanceTimers();
        const stateRoot = rig.store.getState().root.children[0]!;
        if (stateRoot.kind !== 'folder') {
            throw new Error('expected folder');
        }
        const bookName = stateRoot.book?.bookName ?? '';
        expect(bookName).not.toBe('');
        const book = rig.host.books.get(bookName);
        expect(book).toBeDefined();
        // ONLY the entry exports; the image is workspace-only.
        const values = Object.values(book!.entries);
        expect(values).toHaveLength(1);
        expect(values[0]!.comment).toBe('Text');

        // Deleting the image does not touch the book at all.
        rig.store.update((draft) => {
            const r = draft.root.children[0]!;
            if (r.kind === 'folder') {
                r.children = r.children.filter((node) => node.id !== 'img1');
            }
        });
        await rig.advanceTimers();
        expect(Object.values(rig.host.books.get(bookName)!.entries)).toHaveLength(1);
    });

    it('M2: nested WI — an entry under a nested root appears in BOTH books and mirrors natively', async () => {
        const rig = buildRig();
        const parent = createFolderNode({ id: 'P', parentId: 'workspace-root', name: 'World', now: NOW });
        const nested = createFolderNode({ id: 'N', parentId: 'P', name: 'Region', now: NOW });
        parent.children.push(nested);
        rig.store.update((draft) => {
            draft.root.children.push(parent);
        });

        await rig.engine.designateRoot('P', 'create');
        await rig.engine.designateRoot('N', 'create');
        const entry = createEntryNode({ id: 'e1', parentId: 'N', name: 'Shared', now: NOW, nativeUid: 900001 });
        rig.store.update((draft) => {
            const n = draft.root.children[0]!;
            if (n.kind === 'folder') {
                const nestedNode = n.children[0]!;
                if (nestedNode.kind === 'folder') {
                    entry.parentId = nestedNode.id;
                    nestedNode.children.push(entry);
                }
            }
        });
        await rig.advanceTimers();

        const parentBook = rig.host.books.get('World')!;
        const nestedBook = rig.host.books.get('Region')!;
        expect(Object.values(parentBook.entries)).toHaveLength(1);
        expect(Object.values(nestedBook.entries)).toHaveLength(1);
        const regionUid = Object.keys(nestedBook.entries)[0]!;

        // Native edit of the shared entry mirrors into the workspace, and both
        // books reflect it after the next workspace-side push.
        await rig.host.nativeSave('Region', (book) => {
            book.entries[regionUid]!.content = 'native edit';
        });
        await rig.advanceTimers();
        rig.store.update((draft) => {
            const n = draft.root.children[0]!;
            if (n.kind === 'folder') {
                const nestedNode = n.children[0]!;
                if (nestedNode.kind === 'folder') {
                    const e = nestedNode.children[0]!;
                    if (e.kind === 'entry') {
                        e.sync.books['World']!.status = 'dirty';
                    }
                }
            }
        });
        await rig.advanceTimers();
        expect(rig.host.books.get('World')!.entries[regionUid]!.content).toBe('native edit');
        expect(rig.host.books.get('Region')!.entries[regionUid]!.content).toBe('native edit');
    });
});

describe('moves across WI boundaries and reload stability', () => {
    it('P: move-in exports the entity; move-out removes it from the book (tombstone)', async () => {
        const rig = buildRig();
        // Root 'R' (WI root) + a plain folder 'Holding' outside it.
        const root = createFolderNode({ id: 'R', parentId: 'workspace-root', name: 'Root', now: NOW });
        const holding = createFolderNode({ id: 'H', parentId: 'workspace-root', name: 'Holding', now: NOW });
        const entry = createEntryNode({ id: 'e1', parentId: 'H', name: 'Nomad', now: NOW, nativeUid: 900001 });
        root.children.push();
        holding.children.push(entry);
        rig.store.update((draft) => {
            draft.root.children.push(root, holding);
        });

        // Designate R as a WI root first (creates + binds an empty book).
        await rig.engine.designateRoot('R', 'create');
        await rig.advanceTimers();

        // Move the entity INTO the root → the book gains it.
        rig.store.update((draft) => {
            const from = draft.root.children[1]!;
            if (from.kind === 'folder') {
                const moved = from.children.splice(0, 1)[0]!;
                moved.parentId = 'R';
                const to = draft.root.children[0]!;
                if (to.kind === 'folder') {
                    to.children.push(moved);
                }
            }
        });
        rig.engine.refreshStructure();
        await rig.advanceTimers();

        const stateRoot = rig.store.getState().root.children[0]!;
        if (stateRoot.kind !== 'folder') {
            throw new Error('expected folder');
        }
        const bookName = stateRoot.book?.bookName ?? '';
        const book = rig.host.books.get(bookName)!;
        expect(Object.values(book.entries)).toHaveLength(1);

        // Move it back OUT → tombstone → the next push removes it.
        rig.store.update((draft) => {
            const from = draft.root.children[0]!;
            if (from.kind === 'folder') {
                const moved = from.children.splice(0, 1)[0]!;
                moved.parentId = 'H';
                const to = draft.root.children[1]!;
                if (to.kind === 'folder') {
                    to.children.push(moved);
                }
            }
        });
        rig.engine.refreshStructure();
        await rig.advanceTimers();
        expect(Object.values(rig.host.books.get(bookName)!.entries)).toHaveLength(0);
        // The entity lives on in the workspace, un-synced.
        const holding2 = rig.store.getState().root.children[1]!;
        expect(holding2.kind === 'folder' && holding2.children).toHaveLength(1);
    });

    it('Q: reload round-trip — migrate(JSON(state)) never triggers recovery (incl. legacy v1 sync)', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        const serialized = JSON.parse(JSON.stringify(rig.store.getState()));

        const migrated = migrate(serialized);
        expect(migrated._recovered).toBeUndefined();
        expect(migrated.root.children).toHaveLength(1);

        // Legacy v1 sync shape must migrate to per-book v2, not fail.
        const legacyRaw = {
            version: 1,
            root: {
                id: 'workspace-root',
                parentId: null,
                kind: 'folder',
                name: 'Workspace',
                createdAt: NOW,
                updatedAt: NOW,
                expanded: true,
                isWiRoot: false,
                book: null,
                children: [
                    {
                        id: 'R',
                        parentId: 'workspace-root',
                        kind: 'folder',
                        name: 'Root',
                        createdAt: NOW,
                        updatedAt: NOW,
                        expanded: true,
                        isWiRoot: true,
                        book: { bookName: 'Book', orphans: [] },
                        children: [
                            {
                                id: 'e1',
                                parentId: 'R',
                                kind: 'entry',
                                name: 'Old',
                                createdAt: NOW,
                                updatedAt: NOW,
                                native: { uid: 5, key: [], comment: 'Old', content: '' },
                                sync: {
                                    bookName: 'Book',
                                    uid: 5,
                                    status: 'in-sync',
                                    lastExportedHash: 'h',
                                    lastExportedAt: NOW,
                                    nativeDrift: false,
                                },
                            },
                        ],
                    },
                ],
            },
            settings: { sortMode: 'custom' },
        };
        const migratedLegacy = migrate(legacyRaw);
        expect(migratedLegacy._recovered).toBeUndefined();
        const legacyEntry = migratedLegacy.root.children[0]!;
        expect(
            legacyEntry.kind === 'folder' &&
                legacyEntry.children[0]!.kind === 'entry' &&
                legacyEntry.children[0]!.sync.books['Book']?.uid
        ).toBe(5);
    });

    it('R: deleting a folder inside a root removes its entries from the parent book', async () => {
        const rig = buildRig();
        const root = createFolderNode({ id: 'R', parentId: 'workspace-root', name: 'Root', now: NOW });
        const folder = createFolderNode({ id: 'F', parentId: 'R', name: 'Group', now: NOW });
        const entry = createEntryNode({ id: 'e1', parentId: 'F', name: 'Doomed', now: NOW, nativeUid: 900001 });
        const keeper = createEntryNode({ id: 'e2', parentId: 'R', name: 'Keeper', now: NOW, nativeUid: 900002 });
        root.children.push(folder, keeper);
        folder.children.push(entry);
        rig.store.update((draft) => {
            draft.root.children.push(root);
        });

        await rig.engine.designateRoot('R', 'create');
        await rig.advanceTimers();
        const stateRoot = rig.store.getState().root.children[0]!;
        if (stateRoot.kind !== 'folder') {
            throw new Error('expected folder');
        }
        const bookName = stateRoot.book?.bookName ?? '';
        expect(Object.values(rig.host.books.get(bookName)!.entries)).toHaveLength(2);

        // The UI delete order: tombstones over the subtree, then bulk delete.
        const deletions: Array<{ bookName: string; uid: number }> = [];
        const doomed = rig.store.getState().root.children[0]!;
        if (doomed.kind === 'folder') {
            const doomedFolder = doomed.children[0]!;
            const walk = (node: typeof doomedFolder): void => {
                if (node.kind === 'entry') {
                    for (const [bookName, bookSync] of Object.entries(node.sync.books)) {
                        if (bookSync.uid !== null) {
                            deletions.push({ bookName, uid: bookSync.uid });
                        }
                    }
                    return;
                }
                if (node.kind === 'folder') {
                    node.children.forEach(walk);
                }
            };
            walk(doomedFolder);
        }
        rig.engine.recordEntityDeletions(deletions);
        rig.store.update((draft) => {
            const r = draft.root.children[0]!;
            if (r.kind === 'folder') {
                r.children = r.children.filter((node) => node.id !== 'F');
            }
        });
        rig.engine.markBooksDirty([bookName]);
        await rig.advanceTimers();

        const book = rig.host.books.get(bookName)!;
        const comments = Object.values(book.entries).map((entry) => entry.comment);
        expect(comments).toEqual(['Keeper']);
    });

    it('T: bulk disable reaches the native book like a single toggle', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);

        rig.store.replace(bulkSetDisable(rig.store.getState(), ['e1'], true));
        await rig.advanceTimers();

        expect(rig.host.books.get('Book')!.entries['5']?.disable).toBe(true);
    });

    it('U: triggers and character filter edits reach the book in the native shape', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);

        let next = commitEntryField(rig.store.getState(), 'e1', 'triggers', ['normal', 'swipe']);
        next = commitEntryField(next, 'e1', 'characterFilter', { isExclude: true, names: ['alice'], tags: ['7'] });
        rig.store.replace(next);
        await rig.advanceTimers();

        const native = rig.host.books.get('Book')!.entries['5']! as unknown as Record<string, unknown>;
        expect(native['triggers']).toEqual(['normal', 'swipe']);
        expect(native['characterFilter']).toEqual({ isExclude: true, names: ['alice'], tags: ['7'] });
        expect('characterFilterNames' in native).toBe(false);
    });

    it('V: importing a book into a folder inside a root places it there and feeds the parent book', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        rig.store.update((draft) => {
            const root = draft.root.children[0]!;
            if (root.kind === 'folder') {
                root.children.push(createFolderNode({ id: 'G', parentId: 'R', name: 'Group', now: NOW }));
            }
        });
        const imported = createEntryNode({ id: 'x', parentId: 'x', name: 'Imported', now: NOW, nativeUid: 3 });
        rig.host.books.set('Other', { entries: { '3': structuredClone(imported.native) } });
        await rig.host.updateWorldInfoList();

        await rig.engine.importUnboundBook('Other', 'G');
        await rig.advanceTimers();

        const group = rig.store.getState().root.children[0]!;
        const groupFolder = group.kind === 'folder' ? group.children.find((node) => node.id === 'G') : undefined;
        const otherFolder = groupFolder?.kind === 'folder' ? groupFolder.children[0] : undefined;
        expect(otherFolder?.name).toBe('Other');
        expect(otherFolder?.parentId).toBe('G');
        expect(rig.store.getState().root.children).toHaveLength(1);
        const parentComments = Object.values(rig.host.books.get('Book')!.entries).map((entry) => entry.comment);
        expect(parentComments).toContain('Imported');
    });

    it('W: a push that failed offline is retried without a false divergence and reports success', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        const events: string[] = [];
        const off = onSaveEvent((event) => events.push(event.kind));

        rig.host.offline = true;
        rig.store.replace(commitEntryField(rig.store.getState(), 'e1', 'content', 'written offline'));
        await rig.advanceTimers();
        expect(events).toContain('failure');
        expect(rig.host.server.get('Book')).toBeUndefined();

        rig.host.offline = false;
        events.length = 0;
        await rig.engine.pushPendingNow('retry');

        expect(rig.engine.getReports().size).toBe(0);
        expect(rig.host.server.get('Book')?.entries['5']?.content).toBe('written offline');
        expect(events).toEqual(['success']);
        const root = rig.store.getState().root.children[0]!;
        const entry = root.kind === 'folder' ? root.children[0] : undefined;
        expect(entry?.kind === 'entry' && entry.sync.books['Book']?.status).toBe('in-sync');
        off();
    });

    it('S: a backup from an earlier recovery is kept but is not a fresh recovery', async () => {
        const rig = buildRig();
        seedSyncedRoot(rig);
        const serialized = JSON.parse(JSON.stringify(rig.store.getState()));
        // A valid payload that carries the backup of a previous recovery (e.g.
        // written by a stale bundle on another device).
        (serialized as { _recovered: unknown })._recovered = { version: 1, root: {} };

        const migrated = migrate(serialized);
        expect(migrated._recovered).toEqual({ version: 1, root: {} });
        expect(isFreshRecovery(serialized, migrated)).toBe(false);
        expect(migrated.root.children).toHaveLength(1);
    });
});

describe('Memory Books books (spec 007 FR-014/FR-015)', () => {
    const MB_FIELDS = {
        stmemorybooks: true,
        STMB_start: 1,
        STMB_end: 4,
        STMB_chatId: 'Seraphina - 2026-10-07',
        STMB_sp_plot_lastMsgId: 12,
    };

    function seedMemoryBook(rig: Rig): void {
        const state = rig.store.getState();
        const root = createFolderNode({ id: 'MB', parentId: state.root.id, name: 'Memories', now: NOW });
        root.isWiRoot = true;
        root.book = { bookName: 'Chat Book', orphans: [], tombstones: [] };
        const entries: Record<string, NativeWorldInfoEntry> = {};
        const names = ['001 - Arrival', '002 - Crossing', '003 - Temple'];
        names.forEach((name, index) => {
            const uid = index + 1;
            const entry = createEntryNode({ id: `m${String(uid)}`, parentId: 'MB', name, now: NOW, nativeUid: uid });
            Object.assign(entry.native, MB_FIELDS, { displayIndex: uid, order: uid, content: `Memory ${String(uid)}.` });
            entry.sync = { books: { 'Chat Book': { uid, hash: fingerprintEntry(entry.native), status: 'in-sync' } } };
            root.children.push(entry);
            entries[String(uid)] = structuredClone(entry.native);
        });
        const plain = createEntryNode({ id: 'p1', parentId: 'MB', name: 'Seraphina', now: NOW, nativeUid: 9 });
        plain.native.displayIndex = 3;
        plain.sync = { books: { 'Chat Book': { uid: 9, hash: fingerprintEntry(plain.native), status: 'in-sync' } } };
        root.children.push(plain);
        entries['9'] = structuredClone(plain.native);
        rig.store.update((draft) => {
            draft.root.children.push(root);
        });
        rig.host.books.set('Chat Book', { entries });
        void rig.host.updateWorldInfoList();
    }

    it('X1: editing a memory keeps every Memory Books field and its native order', async () => {
        const rig = buildRig();
        seedMemoryBook(rig);
        const before = structuredClone(rig.host.books.get('Chat Book')!.entries['2']!);
        rig.store.replace(commitEntryField(rig.store.getState(), 'm2', 'content', 'Edited in the workspace.'));
        await rig.advanceTimers();
        const after = rig.host.books.get('Chat Book')!.entries['2']! as unknown as Record<string, unknown>;
        expect(after['content']).toBe('Edited in the workspace.');
        for (const [key, value] of Object.entries(MB_FIELDS)) {
            expect(after[key]).toEqual(value);
        }
        expect(after['displayIndex']).toBe(before.displayIndex);
        expect(after['order']).toBe(before.order);
        expect(after['comment']).toBe('002 - Crossing');
    });

    it('X2: reordering memories in the tree does not change their native order; other entries follow the tree', async () => {
        const rig = buildRig();
        seedMemoryBook(rig);
        rig.store.replace(reorderChild(rig.store.getState(), 'MB', 3, 0)); // plain entry first
        rig.store.replace(reorderChild(rig.store.getState(), 'MB', 3, 1)); // memory 3 before memory 1
        // A same-folder reorder reaches the book with the next push of that book.
        rig.engine.markBooksDirty(['Chat Book']);
        await rig.advanceTimers();
        const book = rig.host.books.get('Chat Book')!.entries;
        expect([1, 2, 3].map((uid) => book[String(uid)]?.displayIndex)).toEqual([1, 2, 3]);
        expect(book['9']?.displayIndex).toBe(0);
    });
});
