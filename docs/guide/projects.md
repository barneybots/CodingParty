# Projects and the console

[← Back to the README](../../README.md)

A project is a folder plus its agents, notes, board and pages. Open one from the start screen; `/projects` switches.

## The line

Everything starts in the line at the bottom:

| You type | What happens |
|---|---|
| text | Goes to the agent named in "to" |
| `@name text` | Goes only to that agent |
| `/` | Commands of the app, and the skills of the current agent |
| `#` | Mentions a file, a note or a task |
| `$` | Inserts a saved request |
| `Shift+Enter` | New line without sending |
| `Enter` while the agent works | Puts the message in the queue; edit, reorder or remove it above the line |
| `Ctrl+Enter` | Sends now, without queueing |
| `Ctrl+V` | Pastes an image into the request |

The app never sends a request in the middle of something you are typing in a terminal.

Under the line you choose the model, the effort and what the agent may do without asking.

## Conversations side by side

The sidebar (`Ctrl+B`) lists the conversations of every project and shows who is working, waiting for you or finished.
Click one to open it, `Alt+click` to open it beside, right-click for the other options: rename, archive, own window,
copy, go on with another agent. **Past conversations** brings in what you had in Claude Code, Codex or OpenCode outside
the app.

Up to four panels fit on screen. Each has its own line, so what you write there only goes to that agent, and shows the
conversation, the terminal, the changes or the files. In a narrow window they become tabs.

## Going back

Before each request the app keeps your files as they were, for 30 days. **go back**, next to a request, returns the
files, the conversation (Claude Code) or both, and can be undone. It does not touch your Git history, and it cannot
bring back databases, installed programs or what was already pushed.

## Changes

`/changes` shows what is different in the folder. You can comment on a line, undo a piece or a file, commit, push and
open a pull request (needs the GitHub CLI). Pushing always needs your click, even with `/all on`.

## Commands

| Command | What it does |
|---|---|
| `/new` | Creates an agent |
| `/all on`, `/all off` | Lets agents in this project do everything without asking, or goes back to asking |
| `/split`, `/search`, `/changes` | Another conversation beside, search everything, what changed in the files |
| `/ask`, `/second`, `/handoff` | A question on the side, a second opinion, go on with another agent |
| `/model`, `/effort`, `/mode` | How the current agent works |
| `/start`, `/connections`, `/past` | Runs the project, MCP connections of this folder, past conversations |
| `/team`, `/teams` | Terminals side by side; who works together and who leads |
| `/board`, `/task`, `/run` | The tasks, a new task, a whole job for the agents |
| `/note`, `/files`, `/browser`, `/image` | A note, the project folder, a web page, an image |
| `/copy`, `/copies`, `/race` | Isolated copies of the project (see [Isolated copies](copies.md)) |
| `/usage`, `/activity`, `/memory` | Plan usage, what happened, your own notes |
| `/routine`, `/roles`, `/requests`, `/score`, `/phone` | Repeating requests, roles, saved requests, the team as a file, phone access |
| `/pending`, `/settings`, `/projects`, `/undo`, `/help` | What waits for you, settings, switch project, undo, help |

The Portuguese names (`/novo`, `/quadro`, `/copia`…) work too. A command the app does not know can be sent to the agent.

## Tabs

In the **Essential** level, a tab appears when it has something to show. In **Complete**, all of them are there:
console, team, board, notes, copies, files, browser and images. `Ctrl+Shift+1…8` opens a tab.

- **Notes** are shared: agents that can reach a note read it and add to it.
- **Browser** pages can be used by the agents that reach them (read, click, type, take a screenshot).
- **Files** shows the project folder, with a preview.

## Permissions

When Claude Code or OpenCode 2 needs permission, has a question or finishes a plan, a card with buttons appears in the
conversation. You can also answer in the terminal.

Each agent starts in the default mode of its own program; choose another one under the line. `/all on` changes that for the whole project, now and for agents
created later. The first time, you choose:

- **Everything, with a guard:** only asks before deleting outside the project, acting as administrator or changing the
  Windows registry.
- **Really everything:** asks nothing. An agent can then delete files outside the project without asking.

While it is on, a chip in the title bar says so; click it to go back. Freebuff and ZCode have no such option and keep asking.

## Look

Settings has five themes (graphite, black, paper, green, amber) and "same as Windows", four backgrounds, animations on
or off (the Windows setting also counts), sounds, text size and language.

## Where things are saved

Projects are in `%APPDATA%\CodingParty\projetos`. Projects from 1.x stay in `workspaces`, untouched. The app keeps
daily backups; restore one from settings.

Closing the window keeps the agents running in the tray. *Stop everything and quit* is in the tray menu and in
settings.
