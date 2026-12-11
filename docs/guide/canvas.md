# Canvas and workspaces

[← Back to the README](../../README.md)

Everything that lives on the canvas (terminals, notes, groups, links, files, portals and drawings) and how to organize workspaces.

## The basics

When the app starts, a loading screen appears right away and gives way to the main window once the workspace has
loaded.

If the app opens on the home screen (the default), no workspace loads and no agent starts. The last workspace only opens
when you enter it: click it, click **Open** or **New agent**, or close the home screen. Once you are in, going back to the
home screen does not stop anything.

- **New agent:** the `+ Agent` button, `Ctrl+Shift+T`, or right-click the canvas. Choose a name, type, role,
  where it runs (Windows, WSL, SSH or Docker) and folder.
- **Note:** the note button in the toolbar, `Ctrl+Shift+N`, or right-click the canvas.
- **Group:** the group button in the toolbar, or select nodes and press `Ctrl+Shift+G`. Dragging a group's title moves
  everything inside it.
- **Snap while moving:** as in Obsidian Canvas, a dragged node (terminal, note, group, band, file, portal, board) snaps
  to the edges and centers of nearby nodes, and a guide in the accent color shows the alignment. Hold `Ctrl` to move
  freely without snapping. Moving with the arrow keys does not snap.
- **Link:** hover a node and drag one of the points on its edges to another node.
  Only linked terminals can talk to each other. A terminal linked to a note can read and write it.
- **Rename:** double-click the title. **Delete:** `Close terminal` in the header's `⋯` menu, or select it and press `Delete`.
- **Terminal `⋯` menu:** open large, zoom 100%, restart, unload, open the folder in File Explorer, copy the path, and close.
- **Copy on select:** optional, in *Settings*. Selecting text in a terminal copies it.
- **Copy and paste in the terminal:** as in Windows Terminal. `Ctrl+C` with text selected copies it (with no selection,
  it interrupts the program), `Ctrl+V` pastes, and right-click copies the selection or pastes.
- **Settings** (gear icon in the pill at the top right): theme, accent color, terminal font and size, notifications,
  resuming conversations, CodingParty tools in Claude Code, and second brain. Errors are logged to `%APPDATA%\CodingParty\logs\`.
- **Zoom 100% on a node:** double-click the header or press `Ctrl+Shift+1`. The terminal text becomes sharp and text
  selection becomes precise.

## Workspaces

Click the workspace name (top left) to switch, create, rename or delete workspaces.
`Ctrl+Shift+PageUp` / `PageDown` cycle through them. A workspace's terminals keep running while you are in another one,
and when you come back each terminal shows everything that happened.

- **Saving:** automatic, a moment after each change. Writes for a workspace happen one at a time (pending ones are
  merged into one), and if Windows holds the file for a moment (antivirus, indexer) the app tries again. If it still
  fails, a notice with **Try again** appears at the bottom of the window.
- **Backups:** on the first change of each day, the file as it was is copied to
  `workspaces\backups\<workspace>\<date>.json`. The 7 most recent are kept. *Restore a copy of this workspace…* (in the
  workspace menu or the command palette) lists the copies and replaces the canvas with the one you pick. The previous
  state is saved as "Before the last restore", so you can undo the restore.
- **Undo:** `Ctrl+Z` undoes the last canvas change (create, delete, move, resize, link, edit a note) and `Ctrl+Y` or
  `Ctrl+Shift+Z` redoes it, up to 100 steps. Consecutive changes (one drag, one typed sentence) count as one step. It
  does not apply inside terminals or text fields, which have their own undo. Changes made by agents and ComfyUI (board
  tasks, generator images) are not undone. Undoing the creation of a terminal asks for confirmation, just like deleting one.

## Link types

Click a link to see its label and change its type:

- **Conversation** (default): both sides talk freely.
- **Commands** (with an arrow): one side directs the other. The directed side replies when it receives something, but
  does not start a conversation with the side that directs it.
- **Read-only** (dashed): between an agent and a note, portal or board. The agent can read but cannot write or act.
- **Label:** free text on the line ("reviews", "asks for tests").
- **Style:** cable (hangs and sways) or rail (straight lines, for busy canvases).

## Focus mode

To read and type comfortably, open the terminal large, outside the canvas zoom: the screen button in the header,
`Open` on the card, double-click the card, or `Ctrl+Shift+F`. It opens as a panel beside the canvas (which stays usable,
so you can keep watching and open other agents) or full screen. `Ctrl+Shift+F` or the panel's `×` take you back to the
canvas. `Esc` still goes to the agent (Claude Code uses it to interrupt). It is the same process: the history is there
and nothing is lost when you open or close it.

## Files

Drag files from File Explorer into the app:

- **Onto the canvas:** each file becomes a node with its name, path, size and a preview (text or image). The `⋯` menu
  opens the file (programs and scripts are only shown in their folder, never run), shows it in its folder, copies the
  path, or cites the file in the Composer. When linked to an agent, the file appears in that agent's `spacepart list`
  with its path, so the agent can read it.
- **Onto a terminal** (or its card, or a band): the path is typed into the terminal, as in Windows Terminal.

## File tree

Use the tree icon in the top toolbar, the canvas menu or the command palette: pick a folder and it becomes a node you
can browse. Double-click opens a file (programs and scripts are only shown in their folder, never run). Hover a row to
cite it in the Composer, put it on the canvas or show it in its folder. When linked to an agent, the folder appears in
that agent's `spacepart list`. The `.git` and `node_modules` folders are hidden.

## Portals

The portal button opens a web page inside the canvas (a website, or the app you are developing on `localhost`).
Link a terminal to the portal and the agent can use the page like a person: `spacepart portal <name> read` shows the
text and the numbered interactive elements (`[3] button "Sign in"`), and then `click`, `type`, `key`, `open` and
`screenshot` act on it with real clicks and keystrokes. Over MCP, the tool is `spacepart_portal`.
Each portal runs isolated, with no access to the app or the computer.

## Drawings

The bar on the left has rectangle, ellipse, arrow, pen and text tools, in seven muted colors. Double-click a rectangle
or ellipse to write inside it. `Esc` goes back to selection.

## Activity

The pulse icon at the top right (or `Ctrl+Shift+L`) opens the panel with everything that passed between agents:
messages, notes written, actions in portals and what you sent through the Composer. Click an item to go to whoever
received it. Hover a link to see the last message that passed through it.

## Unload

Unloading stops the processes and frees memory without losing anything on the canvas:

- **Terminal:** *Unload* in the `⋯` menu. It stays on the canvas with a notice and comes back with *Reload*, resuming
  the conversation.
- **Band:** *Unload the band* in its `⋯` menu.
- **Workspace:** the power button in the sidebar. The processes come back when you open it again.

## Notifications

The dot in the header shows the agent's state, in the accent color: pulsing = working, dim = idle, hollow = exited.
When an agent works and then stops while you are looking at something else, it turns amber, the workspace pill shows
"waiting for you" and, if the app is in the background, Windows shows a notification. `Ctrl+Shift+A` takes you to it.

**Exact state:** Claude Code and OpenCode tell the app when they start working, when they are waiting for you (a
permission request, a question or a plan to approve) and when they finish their turn. Codex reports the end of each
turn. This way the card shows *Waiting for you* or *Done*, and the notification says which one, without relying on the
screen going quiet.
- Claude Code: async hooks in each terminal's `--settings` (added to your own hooks, they do not slow the agent down).
  OpenCode: a plugin loaded through its extra config. Codex: `notify` (only if you do not already have one in
  `config.toml`).
- Each signal only writes its type and time to `%APPDATA%\CodingParty\sinais\<terminal>.state`. Nothing from the
  conversation goes to disk.
- The screen is still the fallback. Agents that send no signals count as idle after 3 s without screen changes. Agents
  that do send signals count as idle after 20 s without screen changes, which covers the case where you interrupt
  Claude Code with `Esc` (it sends no signal then).

## Look and feel

The default theme is **Graphite**: a graphite-gray canvas with a fine grid, terminals one step darker, thin borders, and
no glow or gradients. There is no title bar: the canvas fills the whole window and the controls float on top in pills
(workspace at the top left; tools at the top center; team, activity, settings and the window buttons at the top right;
zoom and minimap at the bottom right). Links are thin gray lines and notes are yellow sticky notes. The **accent color**
(white, red, blue, green, amber or violet) appears only where it matters: the border of the focused node, primary
buttons, conversation or selected links, active labels and the agents' state dot. A terminal's header actions appear on
hover. Each agent type has a symbol in a subtle color (Claude Code orange, Freebuff green, OpenCode gray, Codex blue,
ZCode lilac); the rest of the node is neutral.

When the canvas is zoomed out (below 60%), terminals turn into **reading cards**. At the top: name, state and for how
long, type, model and role. Below that, the last thing exchanged through CodingParty (with a thumbnail if it is an
image). The rest of the card shows the content in a reading font (12.5 px on screen at any zoom level): for Claude
Code, the conversation (your requests, the replies and the tools used); for other agents and shells, the last lines of
the terminal without the frames. You can follow every agent with the whole canvas in view. The card drags like the
header, and `Open` takes you to focus mode. A generator turns into its image filling the node, with its name and state
("Generating… 40s", "Starting ComfyUI…"). An agent that asked for an image shows "Waiting for the image" (not "Waiting
for you"), and its link to the generator animates until the image is ready. At this zoom level groups show only their
name, and links get thicker so they stay visible.

- **Agent working:** a thin light runs along the border, which turns the accent color, and the state dot pulses.
- **Motion:** a cable ripples one side at a time when you drag a node, and jolts when it is connected. A new link you
  are dragging is already drawn as a cable. Nodes gain weight while dragged, settle when dropped onto a snap point (the
  guide flashes) and fade out when deleted. Entering a floor lifts the canvas, leaving lowers it, and landing lowers
  it and settles. Turn all of this off in *Settings → Animations*.
- **Board:** a small burst of confetti comes out of the last column when a task reaches the end.
- **Messages:** a label with the start of the message and a light with a trail run along the link, the cable sags a
  little, and the receiver's border lights up when it arrives. While the receiver is working on the request, dashes
  keep running toward it.
- **Minimap:** agents that are working appear in the accent color, agents waiting for you in amber, and the rest in gray.
- **Zoomed-out map:** each agent's label shows, on a second line, the last message that passed through it (up to 30
  minutes old), so you can follow the team without zooming in.
- **OpenCode in minimal interface** (in Settings): opens OpenCode with `--mini`, without the big logo screen. Its
  context counter may not appear in this mode.
- **Bypass mode:** in *New agent*, *Skip permission prompts (bypass)*, or in the terminal's `⋯` menu (restarts the
  agent). The agent runs commands and edits files without asking, using each agent's own flag
  (`--dangerously-skip-permissions` for Claude Code and Antigravity, `--dangerously-bypass-approvals-and-sandbox` for
  Codex, `--auto` for OpenCode, Kilo and Kimi Code, `--yolo` for Qwen Code, `--approve` for Pi, `--always-approve` for
  Grok Build; Freebuff and ZCode have none). The header shows `bypass` in red. The safety guard still applies in
  Claude Code (it is a hook). An agent created by another agent (`spacepart agent new`) only starts in bypass if its
  lead is in bypass.
- **Window title:** when agents are waiting for you, the taskbar shows `(2) CodingParty · waiting for you`.
- **Narrow terminal:** OpenCode, Freebuff and ZCode need about 80 columns, or their screen gets garbled. New agents
  open at the right width. On a terminal that is too narrow, a widen button appears in the header; one click widens it.
- **Themes** (in Settings): Graphite (the default), Black (true black background) and Light (terminals stay dark,
  because agents draw their screens assuming a dark background), each with the accent color you choose. If you come
  from a version before the clean look (Black, Neon or Sober dark), you are moved once, automatically, to Graphite with
  a white accent. Neon colors saved in groups, drawings, roles and scores are turned into their muted equivalents when
  opened.
  You can also choose the terminal font and the size of a new terminal (compact, normal or large).
- **Window:** minimize, maximize and close are drawn by the app, in the pill at the top right. The top pills also drag
  the window (double-click one to maximize).

## Closing the window or quitting the app

- **Closing the window (X)** keeps agents and routines running. Use the CodingParty icon near the Windows clock, or open
  the app's shortcut again, to get back to the same window.
- The first time you close it with work in progress, choose **Keep running in background**, **Stop everything and
  quit** or **Back**.
- **Stop everything and quit** is in the tray icon menu, the sidebar and the command palette. The confirmation shows how
  many sessions will be closed. Next time you open the app, use **Reload** on the terminals you want to resume.
