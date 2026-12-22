# Features

**Session Zero Safety Tools** v1.0.0 (Foundry VTT v14)

## GM setup
- Personal library of safety tools; tick the ones to use and reorder with the arrow buttons to set the running order.
- Three tool types: **Text** (read and confirm), **List** (lines and veils style) and **Matrix** (free placement).
- Built-in starting tools: X-Card, Lines, Veils, Script Change, Open Door, Comfort Matrix.
- Edit name, content, starting list items and matrix labels; add and delete tools.
- "Launch for players" opens the guided window on every connected player's screen.

## Guided session window
- Layout: controls (top left), list of safety tools (below), current tool content (right).
- GM advances with Next / Back or jumps through the tool list; everyone follows the GM.
- Players see a **Confirm** button on every tool (click again to undo); the GM sees who has confirmed on each page and a confirmed count in the tool list.
- Players can look back at any earlier page, and return to the GM's page at any time.
- GM can edit a tool's content live, disable or re-enable tools, and add a new tool on the spot.

## List tools (lines, veils, etc.)
- Items can be reordered (drag and drop or arrow buttons), edited and removed by the GM.
- Everyone has a text field with **Add** (appears for all) and **Add to review** (visible only to the GM, who can edit, add or remove it).
- Players can remove the items they added.

## Matrix tool
- GM names both axes, both ends of each axis and all four corners.
- Anyone can add items; anyone can drag any item anywhere on the board.
- Font size: global (GM) and per item (anyone), plus a global wrap-text toggle.
- Same Add / Add to review fields as list tools.

## Wrap-up screen
- GM message to everyone.
- Everyone can still look back at earlier pages.
- All items sent for review must be approved or removed by the GM.
- Everyone clicks "I am ready"; when all connected users are ready and nothing is pending, the session ends.
- GM can also end early, or cancel the session without a journal.
- Creates a journal with a summary page (players, GM message, tools covered) and one page per tool with its content, items, matrix layout and who confirmed.
- Optional: keep the GM's edits in the saved tool library.

## Access
- Settings sidebar button, a keybinding (unassigned by default) or `game.modules.get("session-zero-safety").api.open()`.
- GM progress survives a GM page reload.
