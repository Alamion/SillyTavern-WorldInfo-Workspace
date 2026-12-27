# Feature Specification: Create Items from the Tree Context Menu

**Feature Branch**: current working tree (no branch change requested)

**Created**: 2026-12-26

**Status**: Implemented

**Input**: User request: in the workspace tree context menu (right-click on an entity),
allow creating a note/entry, folder or image inside it.

## User Scenarios & Testing

### User Story 1 - Create inside a folder from its menu (Priority: P1)

The user right-clicks (or long-presses on touch) a folder row and chooses New entry, New
folder or New image. The new item appears inside that folder, the folder expands, and the
new item is selected.

**Why this priority**: this is the direct request — creating nested items without first
selecting the folder and using the toolbar.

**Independent Test**: right-click a folder, choose each of the three menu items, and
observe the created item inside the clicked folder.

**Acceptance Scenarios**:

1. **Given** a collapsed folder, **When** New entry/New folder/New image is chosen from
   its context menu, **Then** the folder expands and contains the new item of that kind.
2. **Given** the new item was created from the menu, **When** creation finishes, **Then**
   it is selected and shown in the editor (on mobile the editor sheet opens).
3. **Given** the menu is open, **When** a creation item is chosen, **Then** the menu
   closes and the creation is applied like the toolbar creation path.

### User Story 2 - Create beside a non-folder item (Priority: P2)

The user opens the context menu on an entry or image. The same creation items appear and
create the new item in that item's parent folder, because entries and images cannot
contain children.

**Why this priority**: right-clicking any entity offers the same creation affordance.

**Independent Test**: right-click an entry or image and create an item; it lands in the
same folder as the clicked item.

**Acceptance Scenarios**:

1. **Given** an entry inside folder A, **When** New folder is chosen from its menu,
   **Then** the new folder is created inside folder A.
2. **Given** an image inside folder A, **When** New entry is chosen from its menu,
   **Then** the new entry is created inside folder A.

### Edge Cases

- The target row disappeared before the action is applied: creation falls back to the
  workspace root.
- The clicked row is not the currently selected row: creation uses the clicked row, not
  the selection.
- The root folder is targeted: creation happens inside the root.
- A filter or search hides the new kind: the item is still created using the normal
  creation rules.

## Requirements

### Functional Requirements

- **FR-001**: The tree context menu MUST group actions with separators and expose
  creation through one **New** submenu containing New entry, New folder and New image
  for every tree entity. The submenu floats beside the menu on wide screens (flipping
  left near the right edge) and expands inline when neither side has room.
- **FR-002**: For a folder target, the new item MUST be created as its child; for an
  entry/image target, in its parent folder; an unknown target MUST fall back to the root.
- **FR-003**: Creation MUST reuse the existing tree creation path: base name, placeholder
  uid, sync marking, expansion, selection and mobile editor sheet.
- **FR-004**: The menu MUST stay inside the viewport when opened near a screen edge.
- **FR-005**: No persistence schema, native sync semantics, markdown convention,
  assistant protocol or hook payload changes.

### Key Entities

- **Tree entity**: folder, entry or image row in the workspace tree.
- **Creation target**: the folder receiving the new child, resolved from the clicked row.

## Success Criteria

### Measurable Outcomes

- **SC-001**: Right-clicking or long-pressing a folder and choosing any of the three items
  creates it inside that folder in one action.
- **SC-002**: Non-folder targets resolve to their parent folder; unit regression tests
  cover folder, entry, image, root and missing targets.
- **SC-003**: All existing gates (typecheck, lint, tests, build) pass and the real tree
  menu is checked in the browser.
