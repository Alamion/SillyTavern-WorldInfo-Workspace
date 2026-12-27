import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent as ReactDragEvent } from 'react';
import type { CreateKind } from '../core/tree/operations';
import {
    kindOfFilter,
    matchesSearch,
    sortChildrenView,
    type BrowseFilter,
    type SearchScope,
    type SortMode,
} from '../core/tree/browse';
import type { FolderNode, TreeNode } from '../core/state/schema';
import { VirtualList } from './VirtualList';
import { getSummary } from '../core/tree/summary';
import { memoryBadge } from '../core/interop/memoryBooks';

export type TreeMenuAction =
    | 'create-entry'
    | 'create-folder'
    | 'create-image'
    | 'rename'
    | 'move-to'
    | 'move-up'
    | 'move-down'
    | 'duplicate'
    | 'delete'
    | 'export-md'
    | 'caption-images';

export interface TreeMenuState {
    id: string;
    x: number;
    y: number;
}

export interface StructureTreeProps {
    root: FolderNode;
    sortMode: SortMode;
    onSort(mode: SortMode): void;
    selectedIds: ReadonlySet<string>;
    onSelect(id: string, additive: 'none' | 'toggle' | 'range'): void;
    onExpand(folderId: string, expanded: boolean): void;
    onCreate(kind: CreateKind): void;
    onMoveNode(nodeId: string, parentId: string, indexInParent?: number): void;
    onReorder(parentId: string, fromIndex: number, toIndex: number): void;
    menu: TreeMenuState | null;
    onOpenMenu(menu: TreeMenuState): void;
    onCloseMenu(): void;
    onMenuAction(action: TreeMenuAction, id: string): void;
    onImportFile(file: File): void;
}

interface RowProps {
    node: TreeNode;
    depth: number;
    siblingIndex: number;
    /**
     * Per-row booleans, NOT the whole selection/drag state. Passing the Sets made
     * every row re-render whenever any row was selected or dragged over; with
     * booleans a row only re-renders when its own state changed (spec 006 R5).
     */
    selected: boolean;
    isDragOver: boolean;
    isMenuTarget: boolean;
    allowReorder: boolean;
    setDragOverId(id: string | null): void;
    onSelect: StructureTreeProps['onSelect'];
    onExpand: StructureTreeProps['onExpand'];
    onMoveNode: StructureTreeProps['onMoveNode'];
    onOpenMenu: StructureTreeProps['onOpenMenu'];
}

/** One visible row, already resolved to its depth and position. */
interface RowSpec {
    node: TreeNode;
    depth: number;
    siblingIndex: number;
}

/**
 * Flattens the visible tree into render order.
 *
 * The rows were rendered by a RECURSIVE component, which made `React.memo`
 * unusable: a memo-skipped parent would never re-render its children, so a
 * child whose selection changed would silently freeze. The DOM was already a
 * flat list of sibling rows, so flattening changes the React structure only.
 * `sortChildrenView` is also called once per folder here instead of again
 * during each row's render (spec 006 R5).
 */
function flattenRows(
    root: FolderNode,
    visibleIds: ReadonlySet<string>,
    sortMode: SortMode
): RowSpec[] {
    const rows: RowSpec[] = [];
    const walk = (node: TreeNode, depth: number, siblingIndex: number): void => {
        if (!visibleIds.has(node.id)) {
            return;
        }
        rows.push({ node, depth, siblingIndex });
        if (node.kind !== 'folder' || !node.expanded) {
            return;
        }
        sortChildrenView(node.children, sortMode).forEach((child, childIndex) => {
            walk(child, depth + 1, childIndex);
        });
    };
    walk(root, 0, 0);
    return rows;
}

const LONG_PRESS_MS = 500;
const SEARCH_DEBOUNCE_MS = 150;

/**
 * A callback with a permanently stable identity that always invokes the latest
 * version passed in.
 *
 * `React.memo` on the rows is worthless while their handler props change every
 * render, and the handlers upstream close over selection and store state, so
 * memoizing them there would risk stale closures instead (spec 006 R5).
 */
function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
    const ref = useRef(fn);
    ref.current = fn;
    const stable = useRef((...args: A): R => ref.current(...args));
    return stable.current;
}

const KIND_ICONS: Record<BrowseFilter, string> = {
    folders: 'fa-folder',
    wiFolders: 'fa-folder-tree',
    entries: 'fa-book',
    images: 'fa-image',
};

const KIND_TITLES: Record<BrowseFilter, string> = {
    folders: 'Folders',
    wiFolders: 'World Info folders',
    entries: 'Entries',
    images: 'Images',
};

interface TreeMenuItem {
    action: TreeMenuAction;
    icon: string;
    label: string;
    folderOnly?: boolean;
}

const CREATE_MENU_ITEMS: ReadonlyArray<TreeMenuItem> = [
    { action: 'create-entry', icon: 'fa-square-plus', label: 'New entry' },
    { action: 'create-folder', icon: 'fa-folder-plus', label: 'New folder' },
    { action: 'create-image', icon: 'fa-image', label: 'New image' },
];

const MENU_GROUPS: ReadonlyArray<ReadonlyArray<TreeMenuItem>> = [
    [
        { action: 'rename', icon: 'fa-pen', label: 'Rename' },
        { action: 'move-to', icon: 'fa-folder-open', label: 'Move to…' },
        { action: 'move-up', icon: 'fa-arrow-up', label: 'Move up' },
        { action: 'move-down', icon: 'fa-arrow-down', label: 'Move down' },
        { action: 'duplicate', icon: 'fa-clone', label: 'Duplicate' },
    ],
    [
        { action: 'export-md', icon: 'fa-file-export', label: 'Export folder to markdown…', folderOnly: true },
        {
            action: 'caption-images',
            icon: 'fa-closed-captioning',
            label: 'Caption images without captions…',
            folderOnly: true,
        },
    ],
    [{ action: 'delete', icon: 'fa-trash-can', label: 'Delete' }],
];

function isFolderId(root: FolderNode, id: string): boolean {
    const stack: TreeNode[] = [root];
    while (stack.length > 0) {
        const node = stack.pop()!;
        if (node.id === id) {
            return node.kind === 'folder';
        }
        if (node.kind === 'folder') {
            stack.push(...node.children);
        }
    }
    return false;
}

const STICKY_MENU_ACTIONS: ReadonlySet<TreeMenuAction> = new Set(['move-up', 'move-down']);

function RowImpl({
    node,
    depth,
    siblingIndex,
    selected,
    isDragOver,
    isMenuTarget,
    allowReorder,
    setDragOverId,
    onSelect,
    onExpand,
    onMoveNode,
    onOpenMenu,
}: RowProps): JSX.Element {
    const isFolder = node.kind === 'folder';
    const expanded = isFolder && node.expanded;
    const indentStyle: CSSProperties = { paddingLeft: `${depth * 12 + 4}px` };
    let pressTimer: number | null = null;
    const kindIcon =
        node.kind === 'folder'
            ? expanded
                ? 'fa-folder-open'
                : 'fa-folder'
            : node.kind === 'entry'
              ? 'fa-book'
              : 'fa-image';
    const handleDrop = (event: ReactDragEvent): void => {
        event.preventDefault();
        event.stopPropagation();
        setDragOverId(null);
        const draggedId = event.dataTransfer.getData('text/wiw-node');
        if (!draggedId || draggedId === node.id) {
            return;
        }
        if (isFolder) {
            onMoveNode(draggedId, node.id);
            return;
        }
        if (allowReorder && node.parentId !== null) {
            onMoveNode(draggedId, node.parentId, siblingIndex);
        }
    };
    return (
        <div
            data-vrow=""
            className={`wiw-tree-row${selected ? ' wiw-selected' : ''}${isDragOver ? ' wiw-drag-over' : ''}${isMenuTarget ? ' wiw-menu-target' : ''}`}
                style={indentStyle}
                draggable={allowReorder}
                onDragStart={(event) => {
                    event.dataTransfer.setData('text/wiw-node', node.id);
                    event.dataTransfer.setData('text/wiw-index', String(siblingIndex));
                    event.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(event) => {
                    event.preventDefault();
                    setDragOverId(node.id);
                }}
                onDragLeave={() => setDragOverId(null)}
                onDrop={handleDrop}
                onPointerDown={(event) => {
                    if (event.pointerType === 'mouse') {
                        return;
                    }
                    const startX = event.clientX;
                    const startY = event.clientY;
                    pressTimer = window.setTimeout(() => {
                        pressTimer = null;
                        onOpenMenu({ id: node.id, x: event.clientX, y: event.clientY });
                    }, LONG_PRESS_MS);
                    const cancel = (moveEvent: PointerEvent): void => {
                        if (Math.abs(moveEvent.clientX - startX) > 10 || Math.abs(moveEvent.clientY - startY) > 10) {
                            cancelLongPress();
                        }
                    };
                    const cancelLongPress = (): void => {
                        if (pressTimer !== null) {
                            window.clearTimeout(pressTimer);
                            pressTimer = null;
                            window.removeEventListener('pointermove', cancel);
                            window.removeEventListener('pointerup', cancelLongPress);
                        }
                    };
                    window.addEventListener('pointermove', cancel);
                    window.addEventListener('pointerup', cancelLongPress, { once: true });
                }}
                onContextMenu={(event) => {
                    event.preventDefault();
                    onOpenMenu({ id: node.id, x: event.clientX, y: event.clientY });
                }}
            >
                {isFolder ? (
                    <span
                        className="wiw-tree-toggle"
                        role="button"
                        tabIndex={0}
                        title="Collapse / expand"
                        onClick={() => onExpand(node.id, !expanded)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                                onExpand(node.id, !expanded);
                            }
                        }}
                    >
                        <i
                            className={`fa-solid ${expanded ? 'fa-chevron-down' : 'fa-chevron-right'} wiw-tree-caret`}
                        />
                        <i className={`fa-solid ${kindIcon}`} />
                    </span>
                ) : (
                    <span className="wiw-tree-leaf-icon">
                        <i className={`fa-solid ${kindIcon}${node.kind === 'entry' && node.native.disable ? ' wiw-entry-off' : ''}`} />
                    </span>
                )}
                <span
                    className="wiw-tree-name"
                    role="button"
                    tabIndex={0}
                    title={node.kind === 'entry' ? getSummary(node.native) || undefined : undefined}
                    onClick={(event) => {
                        if (event.shiftKey) {
                            onSelect(node.id, 'range');
                        } else if (event.ctrlKey || event.metaKey) {
                            onSelect(node.id, 'toggle');
                        } else {
                            onSelect(node.id, 'none');
                        }
                    }}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            onSelect(node.id, 'none');
                        }
                    }}
                >
                    {node.name}
                </span>
                {node.kind === 'entry' && memoryBadge(node.native) !== null && (
                    <span className="wiw-badge wiw-badge-memory" title="Memory Books entry">
                        {memoryBadge(node.native)?.label}
                    </span>
                )}
                {node.kind === 'entry' && node.native.disable && (
                    <span className="wiw-badge wiw-badge-off" title="Disabled">
                        off
                    </span>
                )}
            {isFolder && (node as FolderNode).isWiRoot && (
                <span className="wiw-badge wiw-badge-book">WI</span>
            )}
        </div>
    );
}

const Row = memo(RowImpl);

function collectVisible(
    root: FolderNode,
    kinds: ReadonlySet<BrowseFilter>,
    query: string,
    scope: SearchScope,
    sortMode: SortMode
): Set<string> {
    const result = new Set<string>();
    const walk = (node: TreeNode): boolean => {
        let childVisible = false;
        if (node.kind === 'folder') {
            for (const child of sortChildrenView(node.children, sortMode)) {
                if (walk(child)) {
                    childVisible = true;
                }
            }
        }
        const self =
            node === root ||
            (matchesSearch(node, query, scope) &&
                (kinds.size === 0 || kinds.has(kindOfFilter(node))));
        if (self || childVisible) {
            result.add(node.id);
        }
        return self || childVisible;
    };
    walk(root);
    return result;
}

export function StructureTree(props: StructureTreeProps): JSX.Element {
    const { root, sortMode, onSort, selectedIds, onCreate, menu, onImportFile } = props;
    const [kinds, setKinds] = useState<ReadonlySet<BrowseFilter>>(
        new Set<BrowseFilter>(['folders', 'wiFolders', 'entries', 'images'])
    );
    const [query, setQuery] = useState('');
    const [scope, setScope] = useState<SearchScope>('title+prompt');
    const [dragOverId, setDragOverId] = useState<string | null>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const submenuRef = useRef<HTMLDivElement>(null);
    const submenuWrapRef = useRef<HTMLDivElement>(null);
    const pointerTypeRef = useRef('');
    const treeRef = useRef<HTMLDivElement>(null);
    const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
    const [submenuOpen, setSubmenuOpen] = useState(false);
    const [submenuSide, setSubmenuSide] = useState<'right' | 'left' | 'inline'>('right');
    const [submenuTop, setSubmenuTop] = useState(0);
    const closeMenuRef = useRef(props.onCloseMenu);
    closeMenuRef.current = props.onCloseMenu;
    const menuOpen = menu !== null;
    useEffect(() => {
        setSubmenuOpen(false);
        setSubmenuSide('right');
        setSubmenuTop(0);
    }, [menu?.id, menu?.x, menu?.y]);
    // Keep the fixed menu inside the viewport: pointer coordinates near a
    // screen edge would otherwise push rows off-screen, especially on phones.
    useLayoutEffect(() => {
        if (!menu || !menuRef.current) {
            setMenuPos(null);
            return;
        }
        const margin = 8;
        const rect = menuRef.current.getBoundingClientRect();
        // The tree can live inside a transformed host container, where
        // position: fixed is offset from viewport coordinates. Measure that
        // offset from the current style so clamping still lands on-screen.
        const currentX = menuPos?.x ?? menu.x;
        const currentY = menuPos?.y ?? menu.y;
        const offsetX = rect.left - currentX;
        const offsetY = rect.top - currentY;
        const x =
            Math.max(margin, Math.min(menu.x + offsetX, window.innerWidth - rect.width - margin)) - offsetX;
        const y =
            Math.max(margin, Math.min(menu.y + offsetY, window.innerHeight - rect.height - margin)) - offsetY;
        setMenuPos((prev) => (prev && prev.x === x && prev.y === y ? prev : { x, y }));
    }, [menu, submenuOpen, submenuSide]);
    // Flyout placement: open to the right unless it would leave the viewport,
    // then flip left; when neither side has room (phones), expand inline.
    useLayoutEffect(() => {
        if (
            !submenuOpen ||
            !menu ||
            submenuSide === 'inline' ||
            !submenuRef.current ||
            !submenuWrapRef.current
        ) {
            return;
        }
        const margin = 8;
        const subRect = submenuRef.current.getBoundingClientRect();
        const wrapRect = submenuWrapRef.current.getBoundingClientRect();
        const availableRight = window.innerWidth - margin - wrapRect.right;
        const availableLeft = wrapRect.left - margin;
        const side: 'right' | 'left' | 'inline' =
            subRect.width <= availableRight
                ? 'right'
                : subRect.width <= availableLeft
                  ? 'left'
                  : 'inline';
        if (side !== 'inline') {
            const desiredTop = Math.max(
                margin,
                Math.min(wrapRect.top, window.innerHeight - subRect.height - margin)
            );
            const top = desiredTop - wrapRect.top;
            setSubmenuTop((prev) => (prev === top ? prev : top));
        }
        setSubmenuSide((prev) => (prev === side ? prev : side));
    }, [submenuOpen, menu, menuPos, submenuSide]);
    useEffect(() => {
        if (!menuOpen) {
            return;
        }
        // Any press outside the menu closes it — anywhere on the page, not only
        // inside the tree (the menu is position: fixed and outlives scrolling).
        const onPointerDown = (event: PointerEvent): void => {
            if (!(event.target instanceof Node) || !menuRef.current?.contains(event.target)) {
                closeMenuRef.current();
            }
        };
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key === 'Escape') {
                closeMenuRef.current();
            }
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [menuOpen]);
    // The search box drives a full-tree walk; let typing settle first so a long
    // query does not re-walk 2000 nodes per keystroke (spec 006 R5).
    const [appliedQuery, setAppliedQuery] = useState('');
    useEffect(() => {
        const timer = setTimeout(() => setAppliedQuery(query.trim()), SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [query]);
    const visibleIds = useMemo(
        () => collectVisible(root, kinds, appliedQuery, scope, sortMode),
        [root, kinds, appliedQuery, scope, sortMode]
    );
    const allowReorder = sortMode === 'custom';
    const rows = useMemo(
        () => flattenRows(root, visibleIds, sortMode),
        [root, visibleIds, sortMode]
    );
    const menuTargetId = menu?.id ?? null;
    // Stable identities: without these, React.memo on Row could never hit.
    const selectRow = useStableCallback(props.onSelect);
    const expandRow = useStableCallback(props.onExpand);
    const moveRow = useStableCallback(props.onMoveNode);
    const openRowMenu = useStableCallback(props.onOpenMenu);
    const toggleKind = (kind: BrowseFilter): void => {
        setKinds((prev) => {
            const next = new Set(prev);
            if (next.has(kind)) {
                next.delete(kind);
            } else {
                next.add(kind);
            }
            return next;
        });
    };
    const isMenuFolder = menu !== null && isFolderId(props.root, menu.id);
    const visibleGroups = MENU_GROUPS.map((group) =>
        group.filter((item) => !item.folderOnly || isMenuFolder)
    ).filter((group) => group.length > 0);
    const chooseMenuAction = (action: TreeMenuAction): void => {
        const targetId = menu?.id;
        if (targetId === undefined) {
            return;
        }
        // Reordering is repeated step by step on touch devices:
        // the menu stays open until an outside tap.
        if (!STICKY_MENU_ACTIONS.has(action)) {
            props.onCloseMenu();
        }
        props.onMenuAction(action, targetId);
    };
    const renderMenuItem = (item: TreeMenuItem): JSX.Element => (
        <button
            key={item.action}
            type="button"
            className="wiw-tree-menu-item"
            onClick={() => chooseMenuAction(item.action)}
        >
            <i className={`fa-solid ${item.icon}`} /> {item.label}
        </button>
    );
    return (
        <div className="wiw-tree" ref={treeRef}>
            <div className="wiw-tree-toolbar">
                <select
                    className="wiw-tree-sort"
                    title="Sort entries"
                    value={sortMode}
                    onChange={(event) => onSort(event.target.value as SortMode)}
                >
                    <option value="custom">Custom order</option>
                    <option value="title">Title (A-Z)</option>
                    <option value="position">Position</option>
                    <option value="depth">Depth</option>
                    <option value="order">Order</option>
                    <option value="trigger">Trigger %</option>
                </select>
                <div className="wiw-tree-filters">
                    {(['folders', 'wiFolders', 'entries', 'images'] as const).map((kind) => (
                        <button
                            key={kind}
                            type="button"
                            className={`wiw-filter-chip${kinds.has(kind) ? ' wiw-filter-on' : ''}`}
                            title={KIND_TITLES[kind]}
                            onClick={() => toggleKind(kind)}
                        >
                            <i className={`fa-solid ${KIND_ICONS[kind]}`} />
                        </button>
                    ))}
                    <select
                        className="wiw-tree-scope"
                        title="Search in"
                        value={scope}
                        onChange={(event) => setScope(event.target.value as SearchScope)}
                    >
                        <option value="title">Title</option>
                        <option value="prompt">Prompt</option>
                        <option value="title+prompt">Title+Prompt</option>
                    </select>
                </div>
                <input
                    className="wiw-tree-search"
                    type="text"
                    placeholder="Search..."
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                />
                <div className="wiw-tree-create">
                    <span className="wiw-tree-create-label">New:</span>
                    <button
                        type="button"
                        className="wiw-filter-chip"
                        title="Create folder in the selected folder"
                        onClick={() => onCreate('folder')}
                    >
                        <i className="fa-solid fa-folder-plus" />
                    </button>
                    <button
                        type="button"
                        className="wiw-filter-chip"
                        title="Create entry in the selected folder"
                        onClick={() => onCreate('entry')}
                    >
                        <i className="fa-solid fa-square-plus" />
                    </button>
                    <button
                        type="button"
                        className="wiw-filter-chip"
                        title="Create image in the selected folder"
                        onClick={() => onCreate('image')}
                    >
                        <i className="fa-solid fa-image" />
                    </button>
                    <label
                        className="wiw-filter-chip"
                        title="Import a world file (.json / .lorebook) into the selected folder"
                    >
                        <i className="fa-solid fa-file-import" />
                        <input
                            type="file"
                            accept=".json,.lorebook"
                            hidden
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = '';
                                if (file) {
                                    onImportFile(file);
                                }
                            }}
                        />
                    </label>
                </div>
            </div>
            <VirtualList
                items={rows}
                scrollRef={treeRef}
                keyOf={(row) => row.node.id}
                renderItem={(row) => (
                    <Row
                        node={row.node}
                        depth={row.depth}
                        siblingIndex={row.siblingIndex}
                        selected={selectedIds.has(row.node.id)}
                        isDragOver={dragOverId === row.node.id}
                        isMenuTarget={menuTargetId === row.node.id}
                        allowReorder={allowReorder}
                        setDragOverId={setDragOverId}
                        onSelect={selectRow}
                        onExpand={expandRow}
                        onMoveNode={moveRow}
                        onOpenMenu={openRowMenu}
                    />
                )}
            />
            {menu && (
                <div
                    ref={menuRef}
                    className="wiw-tree-menu"
                    style={{ left: menuPos?.x ?? menu.x, top: menuPos?.y ?? menu.y }}
                    onClick={(event) => event.stopPropagation()}
                >
                    <div
                        ref={submenuWrapRef}
                        className="wiw-tree-menu-sub"
                        onPointerEnter={(event) => {
                            if (event.pointerType === 'mouse') {
                                setSubmenuOpen(true);
                            }
                        }}
                        onPointerLeave={(event) => {
                            if (event.pointerType === 'mouse') {
                                setSubmenuOpen(false);
                            }
                        }}
                    >
                        <button
                            type="button"
                            className="wiw-tree-menu-item wiw-tree-menu-parent"
                            aria-haspopup="menu"
                            aria-expanded={submenuOpen}
                            onPointerDown={(event) => {
                                pointerTypeRef.current = event.pointerType;
                            }}
                            onClick={() => {
                                if (pointerTypeRef.current === 'mouse') {
                                    setSubmenuOpen(true);
                                } else {
                                    setSubmenuOpen((open) => !open);
                                }
                            }}
                        >
                            <i className="fa-solid fa-plus" /> New
                            <i
                                className={`fa-solid fa-chevron-${
                                    submenuOpen
                                        ? submenuSide === 'inline'
                                            ? 'down'
                                            : submenuSide === 'left'
                                              ? 'left'
                                              : 'right'
                                        : 'right'
                                } wiw-tree-menu-chevron`}
                            />
                        </button>
                        {submenuOpen && (
                            <div
                                ref={submenuRef}
                                className={`wiw-tree-submenu${submenuSide === 'inline' ? ' wiw-tree-submenu-inline' : ''}`}
                                role="menu"
                                aria-label="New"
                                style={
                                    submenuSide === 'inline'
                                        ? undefined
                                        : {
                                              top: submenuTop,
                                              ...(submenuSide === 'left'
                                                  ? { right: '100%', left: 'auto' }
                                                  : { left: '100%' }),
                                          }
                                }
                            >
                                {CREATE_MENU_ITEMS.map(renderMenuItem)}
                            </div>
                        )}
                    </div>
                    {visibleGroups.map((group, index) => (
                        <Fragment key={group[0]?.action ?? index}>
                            <div className="wiw-tree-menu-separator" role="separator" />
                            {group.map(renderMenuItem)}
                        </Fragment>
                    ))}
                </div>
            )}
        </div>
    );
}