# Agents

[← Back to the README](../../README.md)

How each agent works: roles, model, skills, saved requests, conversation, safety, remote terminals, plan usage and routines.

## Roles

A role is a set of reusable instructions (Lead, Developer, Reviewer, Tester, Bug detective, Git keeper, Documenter,
or your own). Pick the role when you create the agent, or later in its options (click its name).
The role is added to the agent's instructions when it starts, so if you change the role of a running agent, restart it.
Edit roles with `/roles`. They apply to every project.

Two options per role, for Claude Code:

- **Coordinates only:** blocks commands and file edits (`--disallowedTools`). The agent only plans and delegates
  through the `spacepart_*` tools, and the other agents do the heavy work, which saves your usage limit.
- **Uses the second brain:** the agent reads your notes before planning and records what was done in them.

The **Brain** role comes with both turned on: it is a lead that only thinks. With the second brain on, it can still
write files, but its instructions tell it to write only to the notes.

Each role also has:

- **Suggested type and model:** when you pick the role for a new agent or in a ready-made team, the type and model
  are filled in (Brain suggests Claude Code with Sonnet).
- **What it can do:** run commands, edit files, use the internet, and act as Windows administrator. In Claude Code this
  becomes `--disallowedTools` (including `Bash` and `PowerShell`, and rules such as `Bash(*RunAs*)` for administrator);
  in OpenCode, permissions in its configuration; in Codex, Freebuff, ZCode and the other agents, an instruction.
- **Templates:** `+ New role` creates a blank role or one based on Architect, UI designer, Test writer,
  Security reviewer, Performance, Researcher or DevOps.

## Claude model

When you create a Claude Code agent, pick the model: Default (your account's), Opus, Sonnet or Haiku. You can change
it later in the agent's options; restart the agent to apply it. A good combination to save
usage: Brain on Sonnet, and the workers on OpenCode or Freebuff.

## Skills

Typing `/` in the line lists the agents' skills and commands, read from the folders each
agent uses (user and project folders, from the agent's folder up to the repository root): `.claude/skills` and
`.claude/commands` for Claude Code, `.agents/skills` and `~/.codex/skills` for Codex, `skill(s)` and `command(s)` for
OpenCode and Kilo, `.qwen`, `.kimi-code`, `.pi`, `.grok`, and Antigravity's own. A skill that belongs to the current
agent is inserted in that agent's syntax (`/name`; `$name` in Codex; `/skill:name` in Kimi Code and Pi). A skill from
another agent, shown in that agent's color, is inserted as a request to read its file and follow the instructions, so a
Claude Code skill works in Codex, and so on. Nothing is copied or installed.

## Saved requests

Messages you use all the time. Type `$` in the line to pick one. `/requests` creates, edits and deletes them, and
chooses whether each one applies to every project or to just one.

## Conversation and terminal

The console shows the conversation of Claude Code, Codex and OpenCode agents: formatted replies, the tools they used
(click one to see the result) and the messages between agents. It is the same conversation as the terminal, read from
the file the agent writes; the terminal keeps running underneath and is one click away. Reply text is sanitized
(DOMPurify) before it is shown. For the other agents, the console shows the end of their screen when they stop.

When the app reopens, each agent continues its conversation (see
[How agents talk to each other](../agents-cli-and-mcp.md)).

## Safety guard

On by default, and off only while `/all on` is set to "really everything". Before an agent runs something **as administrator**, **changes the Windows
registry** or **deletes outside the project folder**, CodingParty asks for your approval:

- **Claude Code:** a hook (`PreToolUse`) checks every Bash and PowerShell command. If it is risky, a card appears
  above the line, on any tab (plus a notification if the app is in the background) with the agent, the reason and the command:
  *allow only this time* or *deny*. With no answer in 3 minutes, the command is blocked and the agent receives the reason.
- **OpenCode:** the same cases become "ask" rules in its configuration, and the question appears in its terminal.
- Common commands (running tests, builds, git, deleting inside the project) go through without asking.

What the role blocks (role editor) takes priority over the guard: if the role cannot act as administrator, the agent
is not even asked.

## Remote terminals

When you create an agent, choose where it runs:

- **WSL:** inside the distribution you choose. The `spacepart` command works there.
- **SSH:** on another computer (`user@server`), using the Windows `ssh`.
- **Docker:** inside a container that is already running.

Over SSH and Docker the agent receives messages but has no `spacepart` command (it runs on another machine).

## Usage panel

`/usage` shows:

- **Plan limits, in %:** the 5-hour session and the week, with when each one resets. **Claude Code:** read from its
  status line, so the percentage only appears after the first reply from a Claude Code agent opened in the app, and it
  keeps the last value read. With this option on, the Claude Code footer shows context and limits instead of most of
  the keyboard hints; turn it off with *Settings → Measure Claude Code plan limits*. If you already have your own
  status line, it stays, without the measurement. **Codex:** read from its most recent session.
- **Tokens spent:** today and over 7 days, with the models that spent the most. For Claude Code, Codex and OpenCode,
  added up from the history they keep on this computer, including sessions outside the app. Cache reads are not counted.
- **Context:** how much each agent in the open project has used.

When a limit passes 80% (and again at 90%), a warning appears above the line, with when the limit resets.

OpenCode reports tokens but not limits; Freebuff and ZCode report no usage. The app never reads the agents'
credentials, and none of this data leaves your computer.

## Savings

How much of its context each agent has used, with a bar (green, amber, red):

- **Claude Code:** read from its conversation (the file Claude Code writes), including how many times it edited
  files or ran commands in the last 15 minutes.
- **OpenCode:** the counter it shows in its footer. Freebuff and Codex do not show how much they use.

Savings warnings: a coordinator (Brain, Lead, Conductor) doing hands-on work, an agent close to its context limit (it
will summarize the conversation and lose details), and a coordinator on Opus (Sonnet is usually enough to coordinate).

## Second brain (Obsidian)

In *Settings → Second brain (Obsidian)*, pick the folder with your notes (the Obsidian vault or a folder inside
it). The app shows how many notes it found and which one is the starting note (`Início.md`, `Home.md`, `Index.md`
or `README.md`). Agents whose role uses the second brain get access to the folder (`--add-dir`) and are told to read
that note first, follow its rules, and add decisions and timeline entries without deleting or reorganizing anything.

## Second brain notes

`/memory` shows today's notes (what the agents just recorded) and the most recent ones. Click a note to read it, or
open it in Obsidian.

## Routines

Prompts sent to an agent on a schedule (`/routine`): name, agent, interval and
text. To send in steps, put `&&` alone on a line: each step is sent only after the agent finishes the previous one.
Routines run while the app is open and the agent is running, in any project, and are stored in
`%APPDATA%\CodingParty\rotinas.json`. A busy agent is not interrupted: the routine waits for it to finish. **Each send
uses the agent's limit**, so prefer long intervals or cheap agents.
