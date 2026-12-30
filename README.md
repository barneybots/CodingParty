# CodingParty

<img src="build/icon.png" width="88" alt="CodingParty icon: a smiling computer wearing a party hat, in graphite tones">

**Your team of AI coding agents, in one console.**

CodingParty is a free Windows desktop app for running several AI coding agents at once. Each agent (Claude Code, Codex,
OpenCode, Kilo, Qwen Code, Kimi Code, Pi, Grok Build, Antigravity, Freebuff, ZCode, or a plain shell) runs in its own
real terminal. You talk to them from a single line, and agents in the same team can message each other, split the work
into tasks and hand back deliveries for you to review.

![The CodingParty console, with a team of agents working on a project](docs/images/console.png)

## What it does

| | |
|---|---|
| **Console** | Write in the line at the bottom. `@` picks the agent, `/` runs commands, `#` mentions files and notes, `$` uses a saved request. |
| **Split view** | Up to four conversations side by side, from any project, each with its own line, terminal, changes and files. |
| **Permissions as cards** | Permissions, questions and plans show up as buttons in the conversation, with what will change. |
| **Go back** | Each request keeps your files first, so you can return the files, the conversation or both. |
| **Changes** | Review line by line, comment, undo a piece, commit, push and open a pull request. |
| **Simple or complete** | Start with one agent and a chat. Terminals side by side, a board, notes, a browser and more appear as you need them. |
| **Teams** | Start from a ready-made team or build your own. Whoever is in the same team can talk; you see what each agent can reach. |
| **Runs** | Hand over a whole job: independent tasks run in parallel, and each one receives a summary of what came before. |
| **Checked deliveries** | Every code delivery is tied to its commit, with the diff, the project's tests run on a clean copy, and your approval. |
| **Isolated copies** | Agents can work on a separate copy of the project (git worktree). At the end, the app compares, merges and tests. |
| **`/all on`** | Agents stop asking for permission in that project, with or without a guard for dangerous commands. |
| **Pet** | A pixel cat that reacts to what your agents are doing. `/pet` renames or hides it. |
| **Phone** | Follow and answer your agents from your phone, over your local network. |

The app is available in English and Portuguese. New installs follow the Windows language; you can switch it in
**settings**.

## Install

1. Download `CodingParty-Setup-<version>.exe` from the [releases page](https://github.com/barneybots/SpacePart-releases/releases/latest)
   (Windows 10 and 11, 64-bit). The portable build (`CodingParty-Portable-<version>.exe`) runs without installing.
2. **Windows warning:** the installer is not code-signed yet, so Windows may show "Windows protected your PC". Click
   **More info**, then **Run anyway**.
3. Follow the installer and leave the **Agent tools** page checked. The first time the app opens, it checks whether
   Node.js and Git are installed and installs only what is missing (Windows asks for administrator permission).

After that, the app tells you when a new version is out and updates with one click.

## Getting started

1. On first launch, the app shows which agents are installed. Install at least one and sign in to it. Each agent uses
   its own company's account.
2. Choose the project folder.
3. Write what you want in the line at the bottom and press `Enter`. The app opens an agent and sends it.
4. To add another agent, type `/new`. They join the same team and can talk to each other.
5. Press **F1** (or type `/help`) at any time to see every command and shortcut.

**Coming from 1.x?** Your projects are converted the first time you open 2.0. The original files are only read, never
changed.

## Guides

| Guide | What it covers |
|---|---|
| [Projects and the console](docs/guide/projects.md) | The line, tabs, notes, files, browser, look and permissions |
| [Agents](docs/guide/agents.md) | Roles, models, saved requests, safety, remote terminals, plan usage and routines |
| [Teams and runs](docs/guide/teams-and-runs.md) | Teams, scores, the board, automatic runs and what is waiting for you |
| [Isolated copies](docs/guide/copies.md) | A git worktree per task, project tests, cross review, races and merging |
| [Phone](docs/guide/phone.md) | Phone access over the local network, with permissions per device |
| [Image generator](docs/guide/image-generator.md) | ComfyUI on your own computer, models and `spacepart generate` |
| [Shortcuts](docs/guide/shortcuts.md) | Every keyboard shortcut (in the app: **F1**) |
| [How agents talk to each other](docs/agents-cli-and-mcp.md) | The `spacepart` CLI, the MCP tools and how each agent gets its instructions |
| [Development](docs/development.md) | Running from source, tests, building the installer and publishing a release |

What changed in each version is in [`changelog/`](changelog/) and on the [releases page](https://github.com/barneybots/SpacePart-releases/releases).

## Privacy

CodingParty collects nothing: no account, no telemetry, no usage analytics. Projects, notes, logs and crash reports stay
on your computer (`%APPDATA%\CodingParty`). The app only goes online to check for new versions of itself and of the
agents, and for things you ask for: websites in the browser tab, installing an agent or downloading the image generator. Each
agent (Claude Code, Codex…) follows its own company's privacy rules. Phone access is off by default and only works on
your local network.

## Help

- **Something went wrong?** In **settings**, **Report a problem** saves a report to your Desktop (app version,
  Windows version and the end of the logs). Check what is inside, then send it to [Barney'Dev](https://lowrender.xyz).
  Nothing leaves your computer on its own.
- **Old name:** CodingParty used to be called SpacePart. The agents' `spacepart` command, `.spacepart` files and the
  releases repository still use the old name (the `codingparty` command works too).

---

Made by **Barney'Dev** · [lowrender.xyz](https://lowrender.xyz)
