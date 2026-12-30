# Isolated copies (git worktree)

[← Back to README](../../README.md)

An isolated copy is a second version of the project, in a git worktree with its own branch and its own agents. They
work there without touching anyone else's code.

## Creating a copy

`/copy <name>` creates one. Every git repository used by the agents gets a worktree on a new branch
(`spacepart/<name>`), in `<repo>.andares\<name>`, next to the repository. It starts from the last commit, so
uncommitted changes do not go along.

When you discard a copy, the app asks whether to remove its worktrees. The branches stay, so the work can still be
merged.

## Merging a copy

In `/copies`, choose to merge. The app shows, for each repository, the commits and files that would go into the branch
checked out in the original. Only committed work goes in; there is a field to commit what is left (if git has no name
or email configured, those commits are authored as CodingParty). If there is a conflict, or uncommitted changes in the
original, nothing is forced.

By default the copy is removed after the merge.

## Files git ignores

When a copy is created, the project's `.env` and `.env.local` (if they exist and git ignores them) are copied to the
worktree, along with whatever the `.codingparty.json` file at the repository root lists:

```json
{ "copiar": [".env", "config/local.toml"], "teste": "npm test" }
```

The English keys `copy` and `test` also work. Only files that git ignores are copied, so they never show up in the
changes and never go in when you merge. Paths outside the repository are rejected. The app tells you what was copied.

## What each copy shows

- `4 files +12 −3`: what changed since the copy was created (commits, edits and new files), refreshed every 10
  seconds. Hover to list the files.
- `⚠ <other copy>`: two copies of the same repository are touching the same files. You see this before the second
  one to merge runs into a conflict.
- `✓ test` / `✗ test`: the `teste` command from `.codingparty.json`, run in the worktree every time an agent on the
  copy finishes its turn (up to 30 minutes; a new turn replaces a test that is still running). Because the command
  comes from the repository, it only runs after you approve that exact command (`? test` → *Approve this command*).
  If the command changes, you are asked again. Approvals are stored in `testes-aprovados.json`. Click the chip to see
  the output of the last run.
- **Review** (on the open copy): cross review. An agent of a different type opens on the copy with the task of
  reviewing what changed since the base commit, listing bugs, risks and missing tests, without changing any file. The
  app picks the first installed agent whose type differs from the one most used on the copy, so Codex reviews Claude
  Code work and Claude Code reviews everything else. It uses the Reviewer role if it exists.

## Race

`/race` gives the same task to 2 to 4 installed agents, each on its own copy. They start right away. Compare what each
one changed and how its test did, choose the winner, and the other copies are removed along with their worktrees and
branches.
