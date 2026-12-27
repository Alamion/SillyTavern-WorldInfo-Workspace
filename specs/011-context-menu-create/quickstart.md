# Quickstart: Create Items from the Tree Context Menu

## Automated checks

```bash
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run build
```

Unit regression: `tests/unit/tree-operations.test.ts` covers `resolveCreateParent` for
folder, entry, image, root and missing targets.

## Browser check

With SillyTavern running on the local instance and the rebuilt `dist/index.js`:

```bash
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs \
CHROMIUM_PATH=/usr/bin/chromium-browser \
node tests/browser/tree-menu-create.mjs
```

The script virtualises server settings and world info (no user data is modified).
Verified on 2026-12-28:

- Right-clicking a folder shows `New` plus the edit/organize group, the folder-only
  export/caption group and Delete, separated by dividers.
- Choosing `New entry` in the New submenu inside the collapsed `Target folder` expands
  it, adds `New Entry` as its child, selects it and closes the menu and submenu.
- Choosing `New folder` on an entry and `New image` on an image create them in that
  item's parent folder.
- Opening the menu near the bottom-right viewport corner keeps it fully on-screen; the
  submenu flips left when needed.
- On a 393×737 touch viewport, long-press opens the menu and the submenu expands inline
  inside the viewport; tapping `New folder` creates inside the folder.
- Screenshots inspected: separators, submenu, icons and labels use the shared menu
  styling; both desktop and mobile render cleanly.
- Desktop result: `PASS` with top-level labels `New`, `Rename`, `Move to…`, `Move up`,
  `Move down`, `Duplicate`, `Export folder to markdown…`, `Caption images without
  captions…`, `Delete`; mobile result: `PASS_MOBILE`.
