# Floors (git worktree)

[← Back to README](../../README.md)

Each floor is an isolated copy of the project in a git worktree, with its own branch and its own terminals. Agents work there without touching anyone else's code.

## Creating a floor

Use the **New floor** button in the sidebar, *New floor of this workspace…* in the workspace menu, or *New floor (copy
in a git worktree)* in the command palette. This creates a copy of the workspace in which every git repository used by
the terminals gets a git worktree on a new branch (`spacepart/<name>`), in `<repo>.andares\<name>`, next to the
repository. The floor's agents work there without touching the original code. The worktree starts from the last
commit, so uncommitted changes do not go to the floor.

When you delete a floor, the app asks whether to remove its worktrees. The branches stay, so you can still merge the
work.

## Landing a floor

With the floor open, click **Land** in the sidebar (or *Land this floor* in the command palette). The dialog shows,
for each repository, the commits and files that would go into the branch checked out in the original. Only committed
work goes in. There is a field to commit what is left on the floor (if git has no name or email configured, those
commits are authored as CodingParty). If there is a conflict, or uncommitted changes in the original, nothing is
forced.

By default the floor is removed after the merge (its terminals, worktrees and the merged branch). Turn on *Keep this
floor after landing* to keep it.

## Files git ignores

When a floor is created, the project's `.env` and `.env.local` (if they exist and git ignores them) are copied to the
worktree, along with whatever the `.codingparty.json` file at the repository root lists:

```json
{ "copiar": [".env", "config/local.toml"], "teste": "npm test" }
```

The English keys `copy` and `test` also work. Only files that git ignores are copied, so they never show up in the
changes and never go in when you land. Paths outside the repository are rejected. The new floor's dialog tells you
what was copied.

## What the sidebar shows for each floor

- `4 files +12 −3`: what changed since the floor was created (commits, edits and new files), refreshed every 10
  seconds. Hover to list the files.
- `⚠ <other floor>`: two floors of the same repository are touching the same files. You see this before the second
  one to land runs into a conflict.
- `✓ test` / `✗ test`: the `teste` command from `.codingparty.json`, run in the worktree every time an agent on the
  floor finishes its turn (up to 30 minutes; a new turn replaces a test that is still running). Because the command
  comes from the repository, it only runs after you approve that exact command (`? test` → *Approve this command*).
  If the command changes, you are asked again. Approvals are stored in `testes-aprovados.json`. Click the chip to see
  the output of the last run.
- **Review** (on the open floor): cross review. An agent of a different type opens on the floor with the task of
  reviewing what changed since the base commit, listing bugs, risks and missing tests, without changing any file. The
  app picks the first installed agent whose type differs from the one most used on the floor, so Codex reviews Claude
  Code work and Claude Code reviews everything else. It uses the Reviewer role if it exists.

## Race

In the New floor dialog, choose **Race**. The same task goes to 2 to 4 installed agents, each on its own floor (with
its own worktree and branch). They start working right away, without you having to open the floors. Compare in the
sidebar what each one changed and how its test did. Then land the best one with *Delete the other floors in this race*
turned on: the other floors are removed along with their worktrees and branches.
