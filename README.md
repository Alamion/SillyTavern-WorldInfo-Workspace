# World Info Workspace

One place for your lore in **SillyTavern**: a folder tree of any depth, kept in sync with
real World Info books, with a markdown folder on disk and an AI lore assistant attached to
the same tree.

![The workspace: tree, entry editor with summary and live preview, and the assistant's proposals](docs/images/workspace.png)

> Replaces the SillyTavern Worlds/Lorebooks editor while it is enabled — the SillyTavern editor is
> always one button away, and nothing is converted until you ask for it.

## What it does

- **Organises lore as a tree.** Folders, lore entries and images, nested however you like.
  Multi-select for bulk actions, drag to move, and a context menu (right-click or long
  press) for actions and creating new items.
- **Turns any folder into a real lorebook.** Everything beneath it is flattened into one
  SillyTavern lorebook and pushed automatically as you edit — no export step.
- **Writes and reads markdown folders.** Export a subtree, import a vault, or link one
  folder for continuous two-way sync. Obsidian vaults work as they are.
- **Puts an AI assistant next to the tree.** It proposes entries, edits and
  reorganisations; nothing is applied until you accept it, and any batch can be undone.
  A context preview shows exactly what it is sent and why.
- **Lets a model pick the lore for your chat** (optional): before each reply it reads the
  recent chat and the summaries of your active entries, and activates what the scene
  needs through World Info itself.
- **Makes pictures and captions** for image items with SillyTavern's Image Generation
  extension and a picture-reading model — previewed, kept only when you say so.
- **Keeps every native field.** Keys, strategy, order, position, depth, role, character
  filters, triggers — the full World Info entry, grouped so the common fields are up front.

## In one pass

A folder becomes a World Info root, its entries are edited in the workspace, and the same
entries turn up in the SillyTavern Worlds/Lorebooks editor — no export step in between.

![Designating a folder as a World Info root, editing an entry, and finding it in the lorebook](docs/images/walkthrough.gif)

## Install

In SillyTavern: **Extensions → Install extension**, and paste

```
https://github.com/Alamion/SillyTavern-WorldInfo-Workspace
```

Reload the page, open the **World Info** drawer, and press **Workspace** in the book row.
The workspace header has a **Worlds/Lorebooks** button that switches back at any time.

## The tree

Three kinds of item, nested to any depth:

| Item | What it is |
| --- | --- |
| **Folder** | Organises everything else. Can be designated a World Info root. |
| **Entry** | A lore card — every native World Info field, editable. |
| **Image** | A picture with a caption, for your own reference. |

Right-click an item (or long-press it on touch devices) and open **New** to create an
entry, folder or image inside it — or beside an entry or image, in its parent folder.
The menu groups its actions with separators and stays on-screen near the viewport edge.

Edits are saved as you make them. **Images and folders are workspace-only:** they are never
written into a World Info book and never come back from one, because books have no concept
of either.

### Writing with live preview

The content field is markdown, rendered as you type — headings, emphasis, lists, tables,
callouts, and Obsidian-style `[[wikilinks]]` and `![[embeds]]` that resolve against your own
tree.

![Markdown source beside its live preview: a callout, a table, wikilinks and an embedded image](docs/images/markdown-preview.png)

Lore is usually written line by line, so **every line is its own paragraph** — you do not
need a blank line between them. Wikilinks resolve against your tree, and `![[an image]]`
embeds an image item you already have.

## World Info sync

A folder becomes a real lorebook when you designate it a **World Info root**.

- The book is created immediately and left **inactive**. Activate it from the Lorebooks
  panel when you want it in play.
- Everything beneath the folder, at any depth, is flattened into that one book.
- The workspace is the source of truth. Edits are pushed about a second after you stop
  typing, and always before a message is generated.
- The linked **Lorebook** field shows the book name. Edit it, then leave the field or
  press Enter to confirm. Renaming the workspace folder keeps the lorebook name.
- A failed rename keeps its draft when you switch items. If removal of the old copy
  cannot be confirmed, a warning keeps the new name and tells you to check Lorebooks.
- Moving an entry out removes it from the book on the next sync; moving one in adds it.
- Deleting tells you first exactly what will disappear from which book.

![A folder designated as a World Info root, bound to the lorebook it fills](docs/images/wi-root.png)

Changes made outside the workspace merge in silently when they do not collide. If the same
entry changed on both sides you get a conflict banner and decide. If a save fails, a banner
offers **Retry** and nothing is lost.

**Several tabs and devices.** The workspace is stored in SillyTavern's settings, which every
open tab saves as a whole. The workspace checks what is saved when you come back to a tab,
before it saves, and every two minutes while the tab is visible:

- changes made elsewhere are picked up quietly when you have not changed anything here
  (your open folders and panel sizes stay as they are);
- if both sides changed, a banner lists the differences and you choose which version to
  keep — nothing from this tab is saved or pushed to a lorebook until you do;
- if an older tab saved its outdated copy, the newest open tab writes its version back.

What remains: an outdated tab can still be saved by SillyTavern for its own reasons (a chat
switch, another extension). That is repaired only while a newer tab is open; otherwise
reload old tabs before using them. Your lorebooks keep every change that was pushed either
way.

<table>
  <tr>
    <td><img src="docs/images/lorebooks.png" alt="The Lorebooks panel listing every lorebook with activation and import controls" width="430"></td>
    <td valign="top">
      <b>The Lorebooks panel</b><br><br>
      Every lorebook in one list: activate globally, see character and chat bindings, import one
      into the tree, update its folder from the lorebook, or delete it. Search, filters and paging for
      large libraries.
    </td>
  </tr>
</table>

## Markdown folders

Export any subtree to markdown, import any markdown folder, or link **one** folder for
continuous two-way sync.

- A directory is a folder, a `.md` file is an entry, image files are image items.
- Entry fields live in YAML front matter under `wi_`-prefixed keys; the body below is your
  prose, kept verbatim.
- Every key is optional, defaults are never written, and keys the convention does not own —
  your own front matter, unknown `wi_*` keys — survive the round trip.

While linked, workspace edits are written to disk automatically and disk changes are pulled
in when you open the workspace or press Sync. If both sides changed the same item you
choose per item: keep workspace, keep file, or skip. Deletions on disk are confirmed before
anything is removed.

![The built-in mapping reference: how folders map, and every front-matter key](docs/images/markdown-reference.png)

**Markdown folders need a desktop Chromium-based browser on a secure page** (`https://` or
`localhost`), in its own tab — linking, export and import all use the browser's folder
access. In Firefox, Safari, on phones, over plain `http://` from another device, or inside
an embedded browser (such as the one in VS Code), the control carries a warning badge and
explains why when you press it.

## The AI assistant

The assistant writes and reorganises lore with you, using the connection profile you pick in
its settings.

<table>
  <tr>
    <td><img src="docs/images/assistant.png" alt="Two proposed entries, each pending your decision, with Accept, Deny, Edit and Diff" width="380"></td>
    <td valign="top">
      <b>Nothing is applied until you accept it.</b><br><br>
      Each proposal can be reviewed as a diff, edited before accepting, accepted with the
      rest, or denied. Any applied batch can be undone while the conversation exists.
      Deletions and heavy content removals always ask separately and are never part of
      "Accept all".<br><br>
      The notice above the proposals says exactly what the model was sent, so a surprising
      answer is traceable rather than mysterious.
    </td>
  </tr>
</table>

You choose what it sees — the selected items, the whole structure, the current chat, the
character card — and that choice becomes the default for new conversations. Conversations
live in your browser, per profile, never in your settings.

**Summaries.** Each entry has a short *Summary* field under its title: one or two
sentences saying when the entry matters. It is stored inside the native entry (so it
travels with the book, with markdown as `wi_summary`, and with character cards), and the
assistant can write them for you — ask it to "write summaries for the entries in this
folder" and review one proposal per entry as usual. Folders themselves have no summary.

**Large libraries.** When the entries you chose do not fit the context size, the
assistant gets a *catalog* instead: every entry by name, folder and summary. It asks for
the full text of the entries it needs (you see "Reading… round 1/3") and the reply
continues with them. *Large libraries* in the context menu switches this between Auto,
always, and never.

**Near matches and context sets.** *Also near matches* adds up to five entries that share
words with your message even when no key matches exactly ("taverns" for a key
"tavern"). An entry that only partly fits the context size keeps its beginning up to a
sentence end. Choices you use often can be saved as a named *context set* and applied to
any conversation in one click.

<table>
  <tr>
    <td><img src="docs/images/context-preview.png" alt="Context preview: every part of the next request with the reason it is there and its estimated size" width="430"></td>
    <td valign="top">
      <b>Preview context</b> (the layers button next to the context chip under the
      conversation, also in the context menu) lists everything your next message would
      send: each entry with the reason it is there — selected, the key that matched, the
      entry that pulled it in through recursion — its estimated size, and what was left out
      because it did not fit.<br><br>
      The same layers icon on a reply shows the list for what was actually sent.
    </td>
  </tr>
</table>

It needs the Connection Manager extension and at least one
[connection profile](https://docs.sillytavern.app/usage/core-concepts/connection-profiles/).
Free models are rate-limited often; the assistant retries by itself and tells you what
happened.

## AI images

Image items can get their picture and caption from AI, right in the image editor. Nothing
replaces what you have until you keep it.

<img src="docs/images/ai-images.jpg" alt="The image editor: a proposed caption under the current one, and a generated picture beside the current picture with Keep, Discard and Generate again" width="560">

- **Generate** — type what the picture should show and press *Generate*. The picture is
  made by SillyTavern's **Image Generation** extension with its own settings (source,
  model, size, style). It appears next to the current one with *Keep*, *Discard* and
  *Generate again*; a kept picture is stored with the workspace's other images and
  exported with markdown. The prompt stays on the item.
- **Write prompt** — a model reads the lore entries in the image's folder (or the folder
  above, if it has none) and drafts the prompt for you; whatever you typed is used as
  guidance. The editor lists which entries it used. Edit, then generate.
- **Write caption** — a model that can read pictures describes it; review, edit, keep.
- **Caption all images without captions** — in a folder's editor or its menu in the tree:
  one confirmed run over every uncaptioned image below the folder, with progress and
  *Stop*, then one list where you choose which captions to keep.

Captions and prompt drafts use the connection profiles chosen under *Image settings* (the
gear in the image editor), with an optional model per task — for captions, a Chat
Completion profile whose model accepts pictures (on OpenRouter, for example,
`google/gemma-3-12b-it`). Prompt drafts use the assistant's profile unless you choose
another.

If you reload the page while a generated picture waits for *Keep* or *Discard*, its file
stays in SillyTavern's image gallery (top level).

## Lore picking in the main chat

Off by default (the reader icon in the workspace header). When it is on, a model of your
choice reads the recent chat and a catalog of the entries in your **active** lorebooks —
names, folders and summaries — and picks the ones the next reply needs. They are activated
through World Info itself, alongside the entries your keywords trigger, so position, depth,
order and budget behave exactly as for keyword matches; nothing is injected around it.

- It costs one extra request per reply. The pick for the next reply is prepared in the
  background while you read and type, so most replies do not wait at all; only when your
  message names an entry the prepared pick lacks does it pick again, waiting at most the
  time you set (20 s by default) before going ahead with the earlier pick or keywords only.
- The same reader icon on a reply shows what was picked, why, and whether World Info inserted it.
- Summaries make picking much better: the model decides from them.
- Folders can be left out with *Exclude from lore picking*; disabled entries never take part.
- Quiet generations (other extensions' background requests) and impersonation are skipped.

<img src="docs/images/lore-picking.png" alt="Lore picking settings: on by default or per chat, the connection profile, and limits" width="430">

## Optional dependencies

The workspace itself — the tree, World Info sync, markdown folders — needs nothing but
SillyTavern. Everything below is optional. A function whose dependency is missing keeps
its place with a small warning badge, and pressing it tells you exactly what to enable or
choose (enabling an extension needs a page reload).

| Needs | For | Without it |
| --- | --- | --- |
| **Connection Manager** (built in) and a connection profile | The assistant, lore picking, Write prompt, Write caption | Those functions are marked; everything else works |
| A profile with a picture-reading model (Image settings) | Write caption, Caption all images | Captions are marked until one is chosen |
| **Image Generation** (built in) with a source chosen | Generate | Generate is marked |
| A desktop Chromium-based browser, secure page, own tab | Markdown folders | The markdown control is marked |
| Memory Books, Doom's Enhancement Suite, DeepLore | See below | Their options do not appear |

## Other lore extensions

Nothing here is required; each part switches on only when the other extension is there.

- **[Memory Books](https://github.com/aikohanasaki/SillyTavern-MemoryBooks)**: its memory
  entries get a badge (Memory, Tier N, Side prompt, Clip). Editing them in the workspace
  keeps every Memory Books field and their order — memories keep the order Memory Books
  gave them however you arrange the tree — and renaming away the `001 - ` number asks
  first. A World Info root folder offers *Create memory* (runs Memory Books' own command).
- **[Doom's Enhancement Suite](https://github.com/DangerDaza/Dooms-Enhancement-Suite)**:
  the assistant can include the tracked scene (who is present, where), and entries named
  after present characters are pulled in.
- **[DeepLore](https://github.com/pixelnull/sillytavern-DeepLore)**: the assistant can
  include DeepLore's keyword matches for the recent chat as one block.

Memory Books and Doom's Enhancement Suite are AGPL-licensed; this extension only reads
their saved data and runs their public commands — no code is shared.

## For extension authors

Other extensions can observe the workspace through documented, namespaced events — tree
changes, lorebook push outcomes, World Info root designation, workspace visibility:

```js
const { eventSource } = SillyTavern.getContext();
eventSource.on('wi-workspace:tree-changed', ({ changes }) => {
    // [{ change: 'create' | 'delete' | 'move' | 'rename' | 'update', node: {...} }]
});
```

Full reference, payloads and stability promise: **[docs/hooks.md](docs/hooks.md)**.

## Building from source

```bash
pnpm install
pnpm run build      # production bundle to dist/index.js
pnpm run dev        # watch mode
pnpm run test       # Vitest suite, then the performance budgets
pnpm run lint
pnpm exec tsc --noEmit
```

The built bundle is committed, because `manifest.json` points at `dist/index.js`.

## Credits

Projects this one took its cues from — each solved a piece of the problem first, and this
workspace is better for having read them.

### [SillyTavern-3DDiceRolls](https://github.com/Alamion/SillyTavern-3DDiceRolls)

The structural baseline. This extension reuses its shape for an ST extension that ships a
real front end: a React + Webpack + SCSS bundle behind a single manifest, styling driven
entirely by theme variables so the UI follows the user's theme, and the small settings and
logging modules that sit between the app and the extension's own state.

### [SillyTavern-WorldInfoDrawer](https://github.com/LenAnderson/SillyTavern-WorldInfoDrawer)

Showed that lore editing belongs in a roomy drawer rather than the native form, and that an
extension can re-bind the native World Info entry point so the richer editor opens in place
instead of living somewhere else in the UI. The mode toggle back to Worlds/Lorebooks comes
directly from that idea.

### [SillyTavern-WorldInfo-Recommender](https://github.com/bmen25124/SillyTavern-WorldInfo-Recommender)

The source of the assistant's central rule: **propose first, apply only on confirmation.**
Its workflow — ask a model for lore, show what it came up with, let the user take some of
it — is what the in-workspace assistant generalises into reviewable batches with diffs and
undo.

## License

[MIT](LICENSE).
