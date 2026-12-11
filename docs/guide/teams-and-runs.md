# Teams and runs

[← Back to README](../../README.md)

Several agents working together: ready-made and saved teams, scores, bands, the task board, automatic runs and the Work center.

## Ready-made teams

Open them from the home screen, the team icon in the top toolbar, or the command palette. The list starts with the
gallery's **ready-made scores**, which come with a task board and its flow already set up:

- **Parallel implementation:** two Developers (OpenCode) build the frontend and the API independently; an integration
  Tester (Codex) starts once both deliveries are in.
- **Thrifty brain:** the Brain (Claude Code, Sonnet) commands two executors (OpenCode) and only creates tasks. The
  board moves each task from Code to Test, and back to Code if the test fails.
- **Web app:** Lead, Developer and Tester, with a portal to your app at `localhost:3000`. Testing happens in the
  browser.
- **Bug hunt:** the Detective finds the cause, the Developer fixes it and the Tester confirms it (and sends the task
  back if the bug returns). Comes with an investigation note.

After those come the simple teams (Duo and Code team) and the ones you saved (tagged "saved"). A new team always
appears in a free spot on the canvas.

You pick the type of each agent (Claude Code, Codex, OpenCode, Kilo, Qwen Code, Kimi Code, Pi, Grok Build,
Antigravity, Freebuff, ZCode or shell) and, for Claude Code agents, the model. The row of types at the top changes
all agents at once; you can then adjust each one. The Brain's restrictions are only enforced in Claude Code.

## Saved teams

The save button in a group's title bar stores the team: agents (type, model and role), notes, boards (the flow,
without the tasks), portals, image generators (the recipe, without the images) and links. The team then shows up
under *Ready-made team* with the "saved" tag, so you can create it again in any workspace. Hover over its card to
delete it.

## Groups as teams

A group that contains terminals gets two buttons in its title bar:

- ✎ writes to every agent in the group at once (through the Composer).
- **+ Conductor** creates an agent with the Conductor role, linked to everyone in the group, that splits the work and
  follows the team.

Any agent can message everyone linked to it with `spacepart send all "..."`.

## Bands

A band puts several agents in a single node. Select the terminals and press `Ctrl+Shift+B` (or use *Join the
selected terminals into a band* in the command palette). The band shows one terminal at a time and, next to it, a list
of all members with their state (working, waiting for you, idle), role and model. Coordinators (Brain, Lead,
Conductor) sit at the top. Click a name to switch the terminal shown; double-click to open it large.

- Each member is still a real agent with its own process: it receives messages and tasks even when it is not the one
  on screen.
- **One link covers everyone:** linking the band to a note, portal, board or agent links every member to it.
- The band's `⋯` menu adds other agents, removes the one on screen, and dissolves the band (the terminals go back to
  the canvas). Deleting the band also just dissolves it.
- When you zoom out on the canvas, the band turns into a large list of its members.
- Agents can create bands too: `spacepart band "Front" Ana Bia` (or the `spacepart_band` tool).

## Team panel

The team icon in the top right corner (or `Ctrl+Shift+E`) opens a list of every agent in the workspace, by band and
by group, with how many are working, waiting for you or idle. Click an agent to go to it; double-click to open it
large.

The side panel has four tabs: **Activity**, **Team**, **Savings** and **Notes**.

## Scores

A score is a whole team in one `.spacepart` file, to keep or to send to someone. It holds agents (type, model and
role), notes, boards (the flow, without the tasks), portals, links and the instructions of the roles used. Project
folders are not included.

- **Export:** the share button in a group's title bar, or *Export this workspace as a score* in the command palette.
- **Open:** *Open score…* in Ready-made team or in the command palette, or drag the file onto the canvas. Before
  creating anything, the app shows the agents, items and roles that come with it, including the role instructions for
  you to read (they will go to your agents). A role identical to one of yours is reused. A role with the same name
  but different instructions is added as "Name (score)" and does not replace yours. You can also save the score
  under Ready-made team.
- The file is checked before anything reaches the canvas: only known fields, limited sizes, and portals only with
  `http` or `https`. A file that breaks these rules is rejected, with the reason.

## Task board (flow)

Open it from the board icon in the top toolbar, the canvas menu or the command palette. Each column is a stage of the
flow. In *Flow* you choose, for each stage, the owner, what counts as done, and where the task goes back to if it does
not pass.

- A stage with an owner creates an attempt. CodingParty holds the task while the agent is off, busy or waiting for an
  answer. When the agent can take it, it confirms with `spacepart task accept N --tentativa ID` and replies with
  `done` or `fail`, using the attempt ID and the board given in the message.
- If the agent exits after the send has started, the card shows **Uncertain delivery**. Check the conversation and,
  if needed, use **Resend with a new attempt** in the card menu. Replies to old attempts do not change the new stage.
- Messages to shells appear in **Activity**. The board treats shells and owners over SSH or Docker as manual
  deliveries: use the card to follow the task and move it forward by hand.
- You can also move a task by dragging its card to another column. The card menu hands the task to another agent.
- The first column without an owner is the inbox (tasks wait there). When a task reaches the last column, whoever
  created it is notified. Each task keeps a history of who did what.
- Tasks changed in a workspace that is not open are saved too.

This way the Brain only creates tasks and the flow moves on its own, without the Brain spending tokens passing work
along.

## Automatic run

In **Home → New run**, the **Automatic** mode uses a score from the gallery, a saved team or a `.spacepart` file.
Choose the agents' folder and adjust the tasks, owners and dependencies. If you have a short goal, use **Generate
plan with the Brain**: the Brain gets the context and the list of the score's agents, and returns a proposal with
owners, dependencies and acceptance criteria. Adjust the plan's fields and click **Start run** when it is ready.

Independent tasks are sent in parallel, with one active attempt per agent. A dependent task receives a summary of the
earlier deliveries once all its dependencies are complete. If a task comes back with an error, the board keeps the
reason and lets you resend it in a new attempt. The main card shows progress and completes together with the last
task. Open it to pause, resume or cancel the run:

- **Pause** holds new sends and lets the stages already delivered finish.
- **Cancel** blocks the run's sends and replies and keeps the history.
- To stop an agent that has already received work, use its terminal.

In a run's tasks, **Change agent** creates an attempt for the new owner and waits for the previous terminal to be
released. After an interruption, **Resume task** creates a new attempt and reopens the terminal if needed. Replies
from replaced attempts are rejected.

### Git deliveries

On the card of a code task, check **Require a commit and review at this stage**, or use **Record Git delivery** to
submit a commit from a local terminal. Agents can also run
`spacepart task done <no.> "<summary>" --commit <full hash>`, with an optional `--base` for deliveries made of several
commits. The card ties the diff and the approval to the delivered version. If the commit sets `teste` in
`.codingparty.json`, confirm the command shown on the card and run the test before you can approve. The test runs in a
temporary worktree of the delivered commit. Dependent tasks are only released when the stage finishes. The Work center
lists deliveries waiting for your review.

### Floors in a run

In automatic runs, check **Work on its own floor and require a Git review** on tasks that change code. Each such task
gets a branch and a worktree in `<repo>.andares`, starting from the current commit (see [Floors](floors.md)). If the
score assigns several isolated tasks to the same agent, CodingParty reuses that agent's setup in separate terminals.
Dependent tasks get a worktree with the approved commits of their dependencies. The card shows the folder, the branch
and the base.

### Integrating the result

When all tasks are finished, open the run's card and use **Prepare combination**. CodingParty combines the approved
hashes in a temporary worktree. Use **Test combination** with the command from `.codingparty.json`, or enter a command
if the project has none. The result is tied to the combination's commit. **Integrate into branch** only advances the
branch shown if the test passed and the branch is still at the prepared base, with a clean folder. If the target has
moved, prepare and test again. If there is a conflict, check the files listed and use the task branches to resolve it
in Git. The floors stay available after integration.

## Work center

Open **Work center** to see pending decisions, blocked tasks, deliveries to review, activity and completions across
all projects. The queue shows the stage, the reason and when it happened. Use the arrow keys to move through the items
and Enter to open the card or agent in its own project. A completion notice clears once its details have been shown,
even if the app was closed between the completion and the reading.

On the canvas, open a card and choose **Follow on the Desk**. The task's Desk keeps the terminals and brings together
**History**, **Conversations**, **Changes** and **Tests**. Open the result, check the diff and review the delivery
without going back to the map. **Conversations** shows the delegations CodingParty recorded. The Brain that proposed
the plan can read the board's progress with the MCP tool `spacepart_execution_progress`.

On the canvas, a task handoff pulses along an existing link. The card shows when the stage was taken or sent back.
The states stay visible when animations are turned off.
