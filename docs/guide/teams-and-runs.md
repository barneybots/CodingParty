# Teams and runs

[← Back to README](../../README.md)

Several agents working together: teams, scores, the board, automatic runs and what is waiting for you.

## Teams

Agents in the same team talk to each other. A new agent joins the current team; `/teams` shows who works together,
who leads, and lets you create a team, move agents and choose which notes, boards and pages each one reaches (read, or
read and write). The options panel of an agent lists everyone it can reach.

A team can have a lead. The lead gives the others tasks, and can start and stop agents. With more than one team, the
team tab gets a filter.

Any agent can message everyone it reaches with `spacepart send all "..."`, and `@all` in the line does the same for
you.

## Ready-made teams

Choose one from `/teams`. The list starts with the **ready-made scores**, which come with a board and its flow:

- **Parallel implementation:** two Developers (OpenCode) build the frontend and the API independently; an integration
  Tester (Codex) starts once both deliveries are in.
- **Thrifty brain:** the Brain (Claude Code, Sonnet) commands two executors (OpenCode) and only creates tasks. The
  board moves each task from Code to Test, and back to Code if the test fails.
- **Web app:** Lead, Developer and Tester, with a portal to your app at `localhost:3000`. Testing happens in the
  browser.
- **Bug hunt:** the Detective finds the cause, the Developer fixes it and the Tester confirms it (and sends the task
  back if the bug returns). Comes with an investigation note.

Pick the type of each agent and, for Claude Code, the model. You can save your own team there too; it then shows up in
the list.

## Scores

A score is a whole team in one `.spacepart` file, to keep or to send to someone. It holds agents (type, model and
role), notes, boards (the flow, without the tasks), pages, who reaches what and the instructions of the roles used. Project
folders are not included.

- **Export:** `/score`.
- **Open:** *Open score…* in the ready-made teams. Before
  creating anything, the app shows the agents, items and roles that come with it, including the role instructions for
  you to read (they will go to your agents). A role identical to one of yours is reused. A role with the same name
  but different instructions is added as "Name (score)" and does not replace yours. You can also save the score
  under Ready-made team.
- The file is checked before anything is created: only known fields, limited sizes, and pages only with
  `http` or `https`. A file that breaks these rules is rejected, with the reason.

## Task board (flow)

Open it with `/board`. Each column is a stage of the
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
- Tasks changed in a project that is not open are saved too.

This way the Brain only creates tasks and the flow moves on its own, without the Brain spending tokens passing work
along.

## Automatic run

`/run` uses a score from the gallery, a saved team or a `.spacepart` file.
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
temporary worktree of the delivered commit. Dependent tasks are only released when the stage finishes. The pending list
lists deliveries waiting for your review.

### Isolated copies in a run

In automatic runs, check the option to work on an isolated copy and require a Git review on tasks that change code. Each such task
gets a branch and a worktree in `<repo>.andares`, starting from the current commit (see [Isolated copies](copies.md)). If the
score assigns several isolated tasks to the same agent, CodingParty reuses that agent's setup in separate terminals.
Dependent tasks get a worktree with the approved commits of their dependencies. The card shows the folder, the branch
and the base.

### Integrating the result

When all tasks are finished, open the run's card and use **Merge the deliveries**. CodingParty combines the approved
hashes in a temporary worktree. Use **Test it all together** with the command from `.codingparty.json`, or enter a command
if the project has none. The result is tied to the merged commit. **Bring into the project** only advances the
branch shown if the test passed and the branch is still at the prepared base, with a clean folder. If the target has
moved, prepare and test again. If there is a conflict, check the files listed and use the task branches to resolve it
in Git. The copies stay available afterwards.

## What is waiting for you

`/pending` lists decisions, blocked tasks, deliveries to review and completions across all projects. Choosing an item
opens the task or the agent in its own project. A completion notice clears once its details have been shown, even if
the app was closed in between.

The Brain that proposed a plan can read its progress with the MCP tool `spacepart_execution_progress`.
