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
| `Ctrl+V` | Pastes an image into the request |

The app never sends a request in the middle of something you are typing in a terminal.

## Commands

| Command | What it does |
|---|---|
| `/new` | Creates an agent |
| `/all on`, `/all off` | Lets agents in this project do everything without asking, or goes back to asking |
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

By default each agent asks before running things. `/all on` changes that for the whole project, now and for agents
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
