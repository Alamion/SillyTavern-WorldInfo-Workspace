# Implementation Plan: Reliable Lorebook Renaming

**Date**: 2026-11-02 | **Spec**: [spec.md](spec.md)

## Summary

Replace live renaming with blur/Enter confirmation, guard identity renames at the app
boundary, preserve sync identity when rebinding, and use Lorebook terminology consistently.
Keep the owner-confirmed mobile panel fix.

## Technical Context

Strict TypeScript/React, shared SCSS, existing app adapters; Vitest contract/integration
tests plus live Chromium checks. No runtime dependency or persistence migration.

## Constitution Check

- I–II: the session controller is pure and independently testable; app access remains
  through existing adapters and `getContext()` surfaces, with no host code imports.
- III–IV: module ports/results are strictly typed; static layout uses shared SCSS;
  typecheck/lint and production build are required gates.
- V–VI: failing regressions precede each repair; adapter/engine tests cover native
  read/save/delete boundaries, no-op deletion, partial outcomes and post-rename sync.
- VII: namespaced public hook names/payloads remain unchanged; committed renames emit
  one existing hook, including cleanup-warning outcomes.
- VIII: spec 010 covers the native lifecycle changes; windowing stays on spec 006's
  bounded maintenance path. AGENTS.md maps all new modules and result semantics.
- IX: all artifacts/UI are English; retrospective records are confined to specs.

## Structure and Contracts

- `core/books/renameDraft.ts`: pure per-folder session controller and typed rename result
  `{ bookName, warning? }`; cached drafts, subscriptions, async confirmation and background
  notification ports, with no host/React dependency.
- `ui/LorebookNameField.tsx`: subscribes to its session; blur/Enter/IME and unmount
  confirmation, progress, errors and cleanup warnings; layout uses shared SCSS only.
- `ui/WorkspaceApp.tsx`: owns the controller for its lifetime; connects the sync engine
  and namespaced logger, supplies each root's cached session.
- `adapters/worldInfoAdapter.ts`: resolved identity guard; rebind callback before deletion.
- `adapters/syncEngine.ts`: atomic name/sync-key transition; typed result, carrying
  cleanup warnings without undoing committed bindings or repeating rename hooks.
- `ui/ViewportOverlay.tsx`, `ui/LorebooksPanel.tsx`, shared SCSS: browser top-layer modal.
- `adapters/workspaceViewport.ts`, shell and VirtualList: maintenance windowing fix,
  rationale and validation in spec 006 R13/M1–M6.
- `tests/contract/native-wi.test.ts`, `tests/integration/sync-engine.test.ts`, field and
  browser regressions. `dist/index.js` rebuilt after all source changes.

The rename lifecycle contract is spec 003's create-copy → rebind → delete-old. An identical
resolved name is an explicit no-op; a rename does not create new entry identities.

## Failure boundaries (2026-11-04 review remediation)

Before rebinding, failures reject and keep the source; if a copy was saved its name is
included in the error. After rebinding, failed/unconfirmed old-file removal returns a
cleanup warning alongside the new name. Do not claim both files exist after a network
failure: the server may have completed the deletion. No automatic retry or rollback.

Session state belongs to the Workspace instance, not to a mounted input or persisted
settings. Subscribers receive immutable snapshots. Only an unconfirmed edited draft
commits on leave; a previously failed draft waits for another explicit confirmation.
If its input has no subscribers at completion, failure/warning ports notify the user.

The living module/API map in AGENTS.md is updated in this batch (constitution I/VIII and
workflow). Static field layout moves into the shared SCSS system (amendment 1.2.0).

The final Ponytail review removes nullable rename outcomes: successful/partial renames
return a result; invalid folders and pre-rebind failures reject with a specific reason.
Quickstart retains final reproducible checks instead of intermediate execution logs.
