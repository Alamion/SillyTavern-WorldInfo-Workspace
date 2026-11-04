# Quickstart: Reliable Lorebook Renaming

## Environment and commands

Local ST at `http://127.0.0.1:8634`, passwordless dev/astra test accounts with the current
bundle/manifest installed. Verified host: ST 1.19.0 staging (`bc81b9f7e`) and
AstraProjecta 1.0.0 (`e7ab01f`), system Chromium. No Astra update was required.

```bash
pnpm run typecheck
pnpm run lint
pnpm run test
pnpm run build
ST_TEST_PROFILE=astra node tests/browser/lorebook-rename.mjs
ST_TEST_PROFILE=astra node tests/browser/workspace-windowing.mjs
BOOK_COUNT=40 node tests/browser/lorebooks-layout.mjs
BOOK_COUNT=60 node tests/browser/lorebooks-layout.mjs
```

Browser scripts require Playwright resolvable by Node, or `PLAYWRIGHT_MODULE` pointing
to its module, and optionally `CHROMIUM_PATH` (tested with `/usr/bin/chromium-browser`).
`ST_BASE_URL` overrides the server URL. Rename/windowing checks verify the served bundle
hash; layout checks accept `WIW_BUNDLE` to compare an earlier bundle.
All settings/book mutations are intercepted in memory; real profile data is unchanged.
The server filename sanitizer is used normally. Mobile navigation closes the editor
sheet through its actual button before selecting another folder, without forced clicks.

If pnpm attempts an automatic dependency install against an inaccessible store, use
`pnpm --config.verify-deps-before-run=false run <script>` with existing dependencies.
This disables automatic installation, not the script's checks.

## Scenarios

| # | Scenario | Expected | Coverage |
| --- | --- | --- | --- |
| L1 | Type slowly, pausing at spaces | Verbatim draft; no file operation before blur/Enter | Unit + browser |
| L2 | Confirm unchanged or normalized-identical name | Zero writes/deletions; original book and binding retained | Contract + browser |
| L3 | Rename, edit an entry and sync | Same UID/count/metadata; unrelated memberships retained; one rename hook | Integration |
| L4 | Enter then blur; leave/return during the request | One operation; busy status survives; resolved name shown | Unit + browser |
| L5 | Enter during IME composition | No confirmation | Unit |
| L6 | Save/load/precondition failure, including after leaving | Draft/error retained; background failure announced; explicit retry only | Unit + integration + browser |
| L7 | Inspect editor and book messages | One term, Lorebook; no extra explanatory paragraph | Unit + source inspection |
| L8 | Search/page/close/Escape/backdrop in Lorebooks | Usable with 40/60 books at 393×737, 360×640, 393×350, Astra on/off | Browser, 12 combinations |
| L9 | Old-file cleanup fails or its refresh fails | New binding/UIDs kept; named warning survives parent update; no generic save Retry or repeated rename | Contract + integration + browser |
| L10 | Copy saved but refresh/rebind fails | Error identifies copy; source is not deleted | Contract |
| L11 | Removed/unlinked folder confirmed | Specific error; no state or book mutation | Integration |
| L12 | Open/edit/scroll a 10,000-entry tree | Bounded scroll area, fewer than 100 DOM rows, last item reachable | Unit + browser |

## Final validation — 2026-11-04

- PASS: typecheck, lint, 939 tests + 14 performance checks, production build and diff check.
- PASS: rename scenarios in astra with Astra on/off; all 12 Lorebooks layout combinations.
- PASS: 10,000-entry windowing, final entry reachable; native/Astra mount 29/24 rows,
  open in 706/988 ms and rename an entry in 314/332 ms (includes 250 ms debounce).
- Final astra runtime matches the tested bundle SHA-256 `436bf7385ec6f067…`, version 0.6.1.
- Two recorded assistant fixtures had workspace-only CRLF changes; their original HEAD
  bytes were restored before the passing full run. Parser/tests were not weakened.
- Release scope: 42 substantive files; line-ending-only workspace changes are excluded.

The regressions first reproduced same-name deletion, lost sync identity, unbounded tree
mounting, lost background drafts and unreported cleanup failure. The implementation
keeps the source until rebinding and explicitly separates cleanup warnings from failures.
Design decisions and rejected alternatives are in research.md.

## Profile findings and limits

The astra account has its own extension installation; checking dev alone previously hid
an outdated astra bundle. Runtime updates back up and replace only bundle/manifest.

The profile's `Realm of Aldermeer` folder references missing book `s`. All 27,342 entries
with that sync membership matched the existing full `Realm of Aldermeer` book by UID,
content, comment and keys. The binding's origin is unknown; no data repair was performed.

Synthetic-tree measurements do not replace the full-profile residual settings costs in
spec 006 R13/M1–M6. Physical-device keyboard/IME and the reporter's exact create-book
sequence remain manual owner checks; reduced browser viewports do not reproduce a real
mobile keyboard. Draft sessions last until the Workspace instance is discarded, not
across page reloads. No persistence, markdown, assistant protocol or hook-payload change.
