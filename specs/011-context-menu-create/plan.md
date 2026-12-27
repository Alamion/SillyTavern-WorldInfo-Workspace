# Implementation Plan: Create Items from the Tree Context Menu

**Date**: 2026-12-26 | **Spec**: [spec.md](spec.md)

## Summary

Add three creation actions to the existing tree context menu and reuse the toolbar's
creation flow. A pure helper resolves the clicked row to the receiving folder.

## Technical Context

Strict TypeScript/React, shared SCSS and Vitest unit tests; no runtime dependency,
persistence migration, hook or sync change. `dist/index.js` is rebuilt.

## Constitution Check

- I–II: target resolution is a pure core helper; UI wiring reuses existing operations.
- III–IV: strict types; existing menu item styling is reused (no new SCSS).
- V–VI: unit coverage for create-target resolution; browser check in the real host.
- VII: no hook changes.
- VIII: spec 011 covers the new capability; module map updated in AGENTS.md.
- IX: all artifacts and UI strings are English.

## Structure

- `src/core/tree/operations.ts`: `resolveCreateParent(state, targetId)`.
- `src/ui/StructureTree.tsx`: grouped menu items, New submenu (flyout/inline placement),
  viewport clamping and `TreeMenuAction` entries.
- `src/styles/wiw-theme.scss`: shared menu panel, submenu, inline variant and separator
  primitives.
- `src/ui/WorkspaceApp.tsx`: shared creation helper used by toolbar and menu actions.
- `tests/unit/tree-operations.test.ts`: regression cases for target resolution.
- `tests/browser/tree-menu-create.mjs`: live browser verification script.
