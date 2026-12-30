# How agents talk to each other

[← Back to the README](../README.md)

Agents that can reach each other (see [Teams and runs](guide/teams-and-runs.md)) exchange messages through the `spacepart` CLI (also available as `codingparty`) and the
`spacepart_*` MCP tools. This guide covers the commands and how each agent receives its instructions.

## The `spacepart` CLI

Available in every terminal in the app (PowerShell, Git Bash and WSL). The commands below are the English names; the
Portuguese ones (`tarefa`, `gerar`, `esperar`...) still work. Some flags exist only in Portuguese (`--detalhe`, `--etapa`,
`--tentativa`, `--quadro`, `--modelo`, `--negativo`, `--tamanho`, `--passos`): type them as shown.

```
spacepart whoami                       your name and role
spacepart list                         agents, notes and pages available to you
spacepart send <name> "<message>"      sends to one agent
spacepart send all "<message>"         sends to every agent you can reach
spacepart notes                        reads the notes available to you
spacepart note "<text>" [--to <note>]  writes to a note
spacepart portal <portal> read         page text and numbered elements
spacepart portal <portal> click <no. or text>
spacepart portal <portal> type <no. or text> "<text>"
spacepart portal <portal> key <Enter | Tab | Esc | ...>
spacepart portal <portal> open <address>
spacepart portal <portal> screenshot   saves a screenshot and shows the path
spacepart tasks                        your board: stages, owners and tasks
spacepart task new "<title>" [--detalhe "<text>"] [--etapa <stage>]
spacepart task accept <no.> --tentativa <id>   confirms the stage you received
spacepart plan <request-id> --file <plan.json>  proposes the requested plan (JSON array of tasks)
spacepart task done <no.> "<summary>" [--commit <hash>] [--base <hash>]
                                       your stage is finished: the task moves to the next one
spacepart task fail <no.> "<reason>"   did not pass: the task goes back, with the reason
spacepart task move <no.> <stage>
spacepart task assign <no.> <agent>
spacepart task show <no.>              details and history
                                       (use --tentativa <id> on replies, --quadro <name> with more than one board)
spacepart band "<name>" <agent> <agent>   groups agents into a band
spacepart agent new <kind> "<task>" [--name N] [--role R] [--cwd F]
                                       creates an agent in your team (you command it), already on the task
spacepart wait <name> [--max s]        waits for it to finish its turn or ask for an answer; shows the end of its screen
                                       (default 600 s, max 1800)
spacepart read <name> [--lines n]      state and last lines of an agent's screen
spacepart stop <name>                  stops an agent you created or command
spacepart generate <generator> "<prompt>" [--modelo anime|realistic|<file>] [--negativo "<text>"]
                   [--tamanho 512x768] [--seed <no.>] [--passos <no.>]
                                       generates an image; the path arrives in a message when it is ready
spacepart help                         shows the help
```

`<kind>` for `agent new` is one of: claude, codex, opencode, kilo, qwen, kimi, pi, grok, agy, freebuff, zcode.

## MCP tools

Claude Code and OpenCode start with the `spacepart` MCP server configured, which offers the same actions as native
tools: `spacepart_whoami`, `spacepart_list`, `spacepart_send`, `spacepart_read_notes`, `spacepart_write_note`,
`spacepart_portal`, `spacepart_tasks`, `spacepart_task_create`, `spacepart_task_accept`, `spacepart_task_done`,
`spacepart_task_failed`, `spacepart_task_move` (with `assignTo`, it hands the task to another agent),
`spacepart_band` and `spacepart_generate_image`. For planning there are `spacepart_plan_propose` (the MCP version of
`spacepart plan`) and `spacepart_execution_progress` (progress of your boards and of the plans this Brain
prepared). For an agent that leads others: `spacepart_start_agent`, `spacepart_wait_agent`, `spacepart_read_agent`
and `spacepart_stop_agent`.

**Agents that lead agents:** with `agent new`, a lead (the Brain, for example) builds its own team: the new agent
joins its team, under its command, and starts on the task right away. Claude Code and OpenCode
get the task at launch (`claude -- "<task>"`, `opencode --prompt`) and send it when they finish loading; Codex also
gets it as a launch argument (see below). For the other agents, or when the task is too long for the command line
or has double quotes, backticks or line breaks (which PowerShell does not pass correctly), the task is typed in once
the agent's screen settles. Then `wait` returns when the agent finishes its turn
or asks for an answer, with the end of its screen (the app keeps a copy of the screen with `@xterm/headless`). Rules:
the project must be open; at most 8 started agents running per lead; you can only stop agents you created or
command; permissions and questions from the new agent are still answered by the person, in its terminal.

## How each agent receives its instructions

- **Claude Code on Windows:** CodingParty and role instructions via `--append-system-prompt-file`, MCP via
  `--mcp-config`. The generated images folder is added with `--add-dir`, so the agent can open what it asked for. With
  *Allow CodingParty tools in Claude Code* on in Settings, `spacepart` and the `spacepart_*` tools run without asking
  for permission each time.
- **OpenCode on Windows:** starts with an extra configuration (`OPENCODE_CONFIG`), merged with yours, holding the
  CodingParty and role instructions and the `spacepart` MCP server. This works even if you type directly in its
  terminal. If you already use `OPENCODE_CONFIG`, the app leaves it alone and the instructions go with the first message.
  OpenCode 2 starts with `--standalone`, because its shared background server would not see each agent's configuration.
- **An option the installed version does not know:** if an agent closes right away complaining about an option, the app
  opens it again without any, and the instructions go with the first message. Agents whose role blocks something are
  left closed, because the block depends on those options.
- **Codex on Windows:** starts directly in the chosen folder, with the initial task as an argument and the CodingParty
  MCP server configured for that terminal. Long instructions and tasks are written to complete local files that the
  agent is given to read. Later messages are pasted, followed by a separate Enter. Requires a Codex CLI that supports
  `--no-daemon`. The setup was checked with CLI 0.167.0. To test the flow without using the model, run
  `node --test tests/codex-integration.test.mjs`.
- **Freebuff, ZCode and remote agents:** the instructions go with the first message the agent receives through
  CodingParty (from another agent or from the line). Nothing is typed on its own: the agent may be on a login
  screen, where an Enter would do something else.
- **Roles in agents without the `spacepart_*` tools** (Freebuff, ZCode, Kilo, Qwen Code, Kimi Code, Pi, Grok Build and
  Antigravity): they talk, delegate and create tasks with the `spacepart` command. In a "coordinates only" role (such
  as the Brain), the instructions allow only that command and list the command equivalent of each tool; a plan
  requested by the app is sent with `spacepart plan <id> --file plan.json`. Real blocking (commands and edits) exists
  only in Claude Code and OpenCode; in Codex and the others, the role works as an instruction, and the app warns you
  when you pick it.
- **Agent not installed:** the terminal shows how to install it. CodingParty runs the agent's executable directly
  (not the npm `.ps1` shim, which PowerShell blocks) and also looks in `%USERPROFILE%\.local\bin` and
  `%APPDATA%\npm`.
- **When the app reopens:** each Claude Code, Codex and OpenCode agent resumes its own conversation (the app stores
  each terminal's conversation, so several agents in the same folder do not get mixed up). The others (`--continue`)
  resume the folder's last conversation when they already talked there and are the only agent of that type in it. New or restarted terminals start fresh. You can turn this off in Settings (*Resume conversations on
  reopen*).
- **Environment variables:** markers from a Claude Code session that launched CodingParty are not passed to the
  terminals (they would make the agents think they are "child sessions"). Variables you set in Windows are passed
  normally.
- **Emojis in the terminal** take two columns (Unicode 11 width table), as in modern terminals.
- For an **agent**, a message arrives as a prompt: the text first, then a note telling it to do the task and how to
  reply (simpler agents used to try to run the message as a command):
  `[CodingParty] Message from Ana (Lead): ... (Read the request, do the requested task and reply with spacepart send Ana "<reply>". Run commands only when the task needs them.)`
  Agents over SSH or Docker have no CLI, so their note only asks them to do the task and show the result in the terminal.
- The instructions ask for short replies (at most 5 lines) and no replies to messages that only say thanks, so agents
  do not keep trading "thank you" and spending tokens.
- For a **shell**, the message is typed and run as a command (one line per command).
- **While you type:** messages from other agents, tasks, images and routines wait until you stop typing (1.5 s) and
  send or clear what you were writing in that terminal; before this, the message's Enter would send your half-written
  text along with it. The app tracks the draft from your keystrokes, without reading the screen: if the text disappears
  in a way it cannot see (Ctrl+W, Esc Esc), the message goes in after 5 minutes without typing.
- In Windows PowerShell 5.1, double quotes *inside* single quotes are dropped when calling external programs
  (a PowerShell limitation). Claude Code uses Bash and is not affected.
