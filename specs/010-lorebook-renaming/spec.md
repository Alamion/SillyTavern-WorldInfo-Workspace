# Feature Specification: Reliable Lorebook Renaming

**Feature Branch**: current working tree (no branch change requested)

**Created**: 2026-11-02

**Status**: Implemented; automated/browser release checks passed. Physical-device
keyboard/IME validation remains manual.

**Input**: Mobile ST + AstraProjecta reports: book names change during editing, unclear
"Native book" terminology, broken Lorebooks panel. Owner follow-up: panel is fixed,
renaming still fails; retrospective evidence belongs in specs, not docs. Owner choice:
confirm renames on leaving the field or Enter.

## User Scenarios & Testing

### User Story 1 - Finish a name before renaming (Priority: P1)

The user edits the linked lorebook's name without the application replacing partial
words or changing files while they type. Leaving the field or pressing Enter confirms it.

**Why this priority**: the previous automatic operation can remove a book when a partial
name normalizes to its existing name.

**Independent Test**: type a name slowly, including spaces and pauses; confirm once;
the linked book has the completed name and its entries remain intact.

**Acceptance Scenarios**:

1. **Given** a linked lorebook, **When** its name is edited with pauses, **Then** no rename
   starts until blur or Enter and the draft remains verbatim.
2. **Given** a name that resolves to the existing name, **When** confirmed, **Then** the
   existing book, binding and entries remain unchanged.
3. **Given** a successful rename, **When** the next entry edit is synchronized, **Then**
   the same entries and identifiers are updated in the renamed book without duplication.
4. **Given** an in-progress rename, **When** another confirmation occurs, **Then** the
   application performs that rename once and shows its progress.
5. **Given** a failed rename, **When** the operation ends, **Then** the draft remains
   available, any existing original book is preserved, and the failure is visible.
6. **Given** a binding to a missing lorebook, **When** renaming is confirmed, **Then**
   the error identifies that source by name and no copy, deletion or rebinding occurs.
7. **Given** a rename that fails after leaving the folder, **When** the user returns,
   **Then** its draft and error remain available; the error is also announced when it
   arrives while that folder's name field is absent.
8. **Given** the copy and binding have changed, **When** old-file cleanup fails or cannot
   be confirmed, **Then** the resolved new name remains authoritative, a warning names
   both books, and another blur/Enter does not repeat the rename.

### User Story 2 - Use one term for lorebooks (Priority: P2)

The folder editor, Lorebooks panel and user documentation call the same object a
"lorebook". A workspace folder and its linked lorebook may have different names.

**Independent Test**: locate the linked Lorebook field and the same named item in
Lorebooks without learning an additional "Native book" concept.

**Acceptance Scenarios**:

1. **Given** a linked folder, **When** its editor is shown, **Then** its linked book is
   labeled "Lorebook", with no added explanatory paragraph beneath the name.
2. **Given** import/update/delete messages, **When** shown, **Then** books are called
   lorebooks; editor distinctions name Workspace or SillyTavern when needed.

### Edge Cases

- A trailing space or unsupported filename character normalizes to the current name.
- A requested name is already taken; the resulting collision-resolved name is shown.
- Enter is pressed during IME composition; this must not confirm an unfinished name.
- The field loses focus because its folder is being left or the workspace is closing.
- Saving a copy fails; the old book must not be deleted or rebound.
- The linked source is absent from the host list or cannot be loaded; distinguish these
  failures without claiming that a nonexistent original was kept.
- A folder was removed or unlinked before confirmation; reject with a specific reason
  before any book operation.
- Nested roots have independent sync records; renaming one preserves all other records.
- Leaving and returning to a folder while its rename is still running must not permit
  a second request or lose its eventual result.
- A copy is saved but the list refresh or rebind fails: retain the source and identify
  the saved copy in the error, without deleting either file automatically.

## Requirements

### Functional Requirements

- **FR-001**: Rename MUST start only on blur or Enter outside IME composition.
- **FR-002**: Typing MUST remain a local verbatim draft until confirmation.
- **FR-003**: Confirmation resolving to the current name MUST perform no book write,
  deletion, binding change or rename hook.
- **FR-004**: A real rename MUST preserve entries, identifiers, sync records and unknown
  metadata, including independent memberships in other lorebooks.
- **FR-005**: The new copy MUST be saved before rebinding; the old file MUST be deleted
  only after rebinding, as required by spec 003.
- **FR-006**: The UI MUST prevent duplicate submissions, show progress, retain a failed
  draft, and show the actual collision-resolved name after success.
- **FR-007**: User-facing book terminology MUST be "Lorebook" / "Lorebooks"; persistence
  keys, markdown fields, hook names/payloads and assistant protocol MUST remain compatible.
- **FR-008**: Historical investigation and validation evidence MUST live under specs.
- **FR-009**: Per-folder drafts, in-flight status, errors and cleanup warnings MUST survive
  field unmount/remount within the current Workspace instance. Background failures MUST
  be announced through the existing logger. Failed requests MUST require explicit
  confirmation to retry. These transient drafts do not survive a page reload.
- **FR-010**: Rename MUST distinguish failure before rebinding from an unconfirmed cleanup
  after rebinding. The latter MUST return the resolved name with a visible warning,
  retain the new binding/sync identity, and avoid automatic rollback, cleanup retry or
  repeated rename. The warning directs the user to refresh Lorebooks and remove the old
  copy if it remains. Pre-rebind failures after saving identify the retained copy.

### Key Entities

- **Workspace folder**: organizational container with an optional linked lorebook.
- **Lorebook**: the SillyTavern book used for World Info; "native book" is not a second kind.
- **Rename draft**: a transient proposed name, separate from the confirmed binding.

## Success Criteria

### Measurable Outcomes

- **SC-001**: All typing scenarios produce zero rename operations before confirmation.
- **SC-002**: Both identical-name and normalized-identical-name confirmations preserve
  the original book with zero writes and zero deletions.
- **SC-003**: Entry counts, identifiers, contents and unrelated memberships match before
  and after rename and a subsequent edit/sync in regression scenarios.
- **SC-004**: The mobile Lorebooks panel remains usable at all 12 previously tested
  size/library/Astra combinations.
- **SC-005**: Regression scenarios cover HTTP/network cleanup failure, post-delete list
  refresh failure, pre-rebind list refresh failure, and failure after leaving a folder;
  committed renames emit one rename hook and preserve entry identity in partial success.

## Assumptions

- The owner selected blur/Enter instead of a separate Rename button on 2026-11-02.
- Lorebook names follow SillyTavern's existing sanitization and collision rules.
- Existing activation/binding features are reused; this work adds no new binding UI.
- No schema migration, new hook field or assistant protocol change is required.
