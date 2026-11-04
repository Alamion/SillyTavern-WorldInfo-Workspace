# Research: Reliable Lorebook Renaming

## R1 — Confirmation boundary

**Decision**: confirm on blur or Enter, as selected by the owner. Keep a local draft,
prevent editing/submitting during the request, and display the resolved name returned
by the operation. Remove the 700 ms timer.

**Why**: serializing requests alone does not prevent sanitization of unfinished words
and spaces, and the resulting server name can still replace the draft during a pause.

**Rejected**: another debounce or an explanatory paragraph. The owner rejected the
separate Rename button in favor of blur/Enter.

## R2 — Identity rename must be a no-op

**Evidence**: two new contract tests fail against the preceding implementation:
`Old → Old` and `Old → Old ` with server sanitization both save a copy under `Old`
and delete `Old`. SillyTavern's sanitizer delegates to `sanitize-filename`, which removes
trailing spaces. Reference: roadmap research R3 and vendored `endpoints/files.js`.

**Decision**: compare the resolved destination to the current name before writing or
deleting anything. Return the current name without a rename hook for identity operations.

## R3 — Preserve the binding and its sync identity

**Decision**: honor spec 003's save-copy → rebind → delete-old order. Rekey existing
per-entry sync records from the old name to the resolved name atomically with the folder
binding. Preserve other memberships, uid/hash/status, root orphans and tombstones.

**Why**: updating only `folder.book.bookName` leaves every existing entry keyed by the
old name, so the next sync cannot recognize its previous entries.

## R4 — One user-facing term

**Decision**: "Lorebook" is the object name. "Workspace folder" is its organizational
source. Use "SillyTavern editor" only when distinguishing the editing surface.
Internal NativeWorldInfoEntry types, sync keys, protocol vocabulary and hook contracts
are unchanged. No additional paragraph is needed below the Lorebook field.

## R5 — Mobile modal layer (preceding pass)

**Decision**: keep the Lorebooks panel in the browser's native dialog top layer, with
explicit viewport height and scrollable content. The owner confirmed this fix.

**Why**: Astra's ported drawer exceeds its visible scroll area, and its footer can
intercept taps even on a fixed-position overlay. Ordinary z-index cannot escape that
stacking context. Native dialog preserves React/theme/input boundaries. A body portal
would need additional input-boundary handling and must account for ST's transformed root.

## R6 — Documentation placement

**Decision**: current instructions and descriptions stay in README/docs. Reproduction
history and validation results go into this spec's quickstart. The retrospective
`docs/mobile-lorebooks-triage.md` is removed at the owner's request.

## R7 — Missing source diagnostics

**Evidence**: the astra profile's `Realm of Aldermeer` folder references `s`, which is
absent from the profile's book list and worlds directory. All 27,342 entries carrying
that sync membership match the existing `Realm of Aldermeer` book by UID, content,
comment and keys. This establishes a broken binding, not how it originated. The other
similarly named book contains only 7,812 entries and is not interchangeable by name alone.

**Decision**: fail before any mutation when the source is absent from the host list,
and identify the missing name in the inline error. A null/rejected host load has a
separate diagnostic: a failed read is not proof that a file is missing. Preserve the
draft, binding and existing files. Replace the fallback's inaccurate claim that an
original book was kept. Do not guess a replacement binding or recreate a missing book.

**Why**: `loadBook` deliberately refuses stale cached books whose names have disappeared
from the host list. Removing that guard would mask the broken binding and could rename
stale data. The profile's files and settings were inspected read-only; recovery is a
separate data operation requiring an explicit choice of the intended source.

## R8 — Review remediation: outcome and draft ownership (2026-11-04)

**Evidence**: post-implementation analysis reproduced HTTP 500 deletion returning plain
success without a diagnostic, and an async failure after field unmount losing both the
draft and the error. The first regression pass reproduces eight failures before repair.

**Decision**: a pure controller owns one transient session per folder for the Workspace
instance; fields subscribe to snapshots and notify background errors through logger ports.
After rebinding, an unconfirmed cleanup returns a warning with the committed name. It
never restores the old binding or repeats the rename on another blur. A successful
parent binding update must not erase that warning. Before rebinding, reject and identify
any saved copy. Cleanup warnings do not enter the generic save Retry banner: that action
pushes entries and cannot retry deletion.

**Rejected**: storing rename drafts in settings (changes the schema and adds cross-tab
draft conflicts), retaining state in the mounted input (loses it on selection changes),
automatic deletion retries or rollback (the server may already have deleted the old file).
The existing Lorebooks panel supplies manual cleanup; no new action is introduced.

**Records**: AGENTS.md now maps all new modules/outcomes; static name-field layout uses
shared SCSS. The stray editor text in spec 006's requirements checklist is removed.
