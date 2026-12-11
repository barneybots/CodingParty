# CodingParty

<img src="build/icon.png" width="88" alt="CodingParty icon: a smiling computer wearing a party hat, in graphite tones">

**Your team of AI coding agents, together on one canvas.**

CodingParty is a free Windows desktop app for running several AI coding agents at once. Each agent (Claude Code, Codex,
OpenCode, Kilo, Qwen Code, Kimi Code, Pi, Grok Build, Antigravity, Freebuff, ZCode, or a plain shell) runs in its own
real terminal on an infinite canvas. Link two terminals and the agents can message each other, split the work into
tasks and hand back deliveries for you to review.

![A team of four agents on the CodingParty canvas, in the Graphite theme](docs/images/canvas-graphite.png)

## What it does

| | |
|---|---|
| **Teams** | Start from a ready-made team (lead, developer, reviewer, tester…) or let the Brain draw up a plan, where every task has an owner, dependencies and acceptance criteria. |
| **Runs** | Independent tasks run in parallel; dependent tasks receive a summary of the ones before them. Pause, resume or cancel a run, or swap the agent on a task. |
| **Checked deliveries** | Every code delivery is tied to its commit, with the diff, the project's tests run on a clean copy, and your approval. |
| **Floors** | Each task can work in its own git worktree, so agents never step on each other's code. At the end, the app merges, tests and integrates the work. |
| **Work center** | One queue, across all your projects, for what is waiting on you, what is stuck and what is finished. |
| **Alerts** | The exact state of every agent (working, waiting for you, done), with a notification, a sound and a flashing taskbar icon. |
| **Phone** | Follow and answer your agents from your phone, over your local network. |

The app is available in English and Portuguese. New installs follow the Windows language; you can switch it under
**Settings**.

## Install

1. Download `CodingParty-Setup-<version>.exe` from the [releases page](https://github.com/barneybots/SpacePart-releases/releases/latest)
   (Windows 10 and 11, 64-bit). The portable build (`CodingParty-Portable-<version>.exe`) runs without installing.
2. **Windows warning:** the installer is not code-signed yet, so Windows may show "Windows protected your PC". Click
   **More info**, then **Run anyway**.
3. Follow the installer and leave the **Agent tools** page checked. The first time the app opens, it checks whether
   Node.js and Git are installed and installs only what is missing (Windows asks for administrator permission).

After that, the app tells you when a new version is out and updates with one click.

## Getting started

1. On first launch, **Getting started** shows which agents are installed. Install at least one (the **Install** button
   does it for you) and sign in to it. Each agent uses its own company's account.
2. Create a workspace with the **+** in the sidebar.
3. Click **New agent** (or press `Ctrl+Shift+T`), pick the agent type and the project folder, and write the task. To start
   several agents at once, use **Ready-made team**.
4. Link two terminals by dragging one onto the other. From then on they can message each other.
5. Press **F1** at any time to see every shortcut.

## Guides

| Guide | What it covers |
|---|---|
| [Canvas and workspaces](docs/guide/canvas.md) | Terminals, notes, groups, links, files, portals, drawings, focus mode, look and alerts |
| [Agents](docs/guide/agents.md) | Roles, Claude model, Composer, saved prompts, safety, remote terminals, plan usage and routines |
| [Teams and runs](docs/guide/teams-and-runs.md) | Ready-made and saved teams, scores, bands, task boards, automatic runs and the Work center |
| [Floors](docs/guide/floors.md) | A git worktree per task, project tests, cross review, races and integration |
| [Phone](docs/guide/phone.md) | Phone access over the local network, with permissions per device |
| [Image generator](docs/guide/image-generator.md) | ComfyUI on your own computer, models and `spacepart generate` |
| [Shortcuts](docs/guide/shortcuts.md) | Every keyboard shortcut (in the app: **F1**) |
| [How agents talk to each other](docs/agents-cli-and-mcp.md) | The `spacepart` CLI, the MCP tools and how each agent gets its instructions |
| [Development](docs/development.md) | Running from source, tests, building the installer and publishing a release |

What changed in each version is in [`changelog/`](changelog/) and on the [releases page](https://github.com/barneybots/SpacePart-releases/releases).

## Privacy

CodingParty collects nothing: no account, no telemetry, no usage analytics. Workspaces, notes, logs and crash reports stay
on your computer (`%APPDATA%\CodingParty`). The app only goes online to check for new versions of itself and of the
agents, and for things you ask for: websites in portals, installing an agent or downloading the image generator. Each
agent (Claude Code, Codex…) follows its own company's privacy rules. Phone access is off by default and only works on
your local network.

## Help

- **Something went wrong?** In **Settings → About**, **Report a problem** saves a report to your Desktop (app version,
  Windows version and the end of the logs). Check what is inside, then send it to [Barney'Dev](https://lowrender.xyz).
  Nothing leaves your computer on its own.
- **Old name:** CodingParty used to be called SpacePart. The agents' `spacepart` command, `.spacepart` files and the
  releases repository still use the old name (the `codingparty` command works too).

---

Made by **Barney'Dev** · [lowrender.xyz](https://lowrender.xyz)
