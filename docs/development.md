# Development

[← Back to the README](../README.md)

How to run CodingParty from source, test it, build the installer and publish a release.

The app used to be called SpacePart. Several things keep the old name: the agents' `spacepart` command (`codingparty`
also works), `.spacepart` files, the `HKCU\Software\SpacePart` registry key, the ComfyUI folder in
`%LOCALAPPDATA%\SpacePart`, and the data folder of people who already used SpacePart (`%APPDATA%\SpacePart`; new
installs use `%APPDATA%\CodingParty`). Agents exchange messages through the `spacepart` CLI or through MCP tools.

## Run

```bash
npm install
npm run dev
```

## Development commands

| Command | What it does |
|---|---|
| `npm run dev` | Opens the app with automatic reload |
| `npm run typecheck` | Checks types (main, preload and renderer) |
| `npm run icon` | Generates `build/icon.png` and `build/icon.ico` |
| `npm run dist` | Builds the installer and the portable version in `dist/` |
| `npm test` | Unit tests (engine, permissions, project file, terminals, Git runs) |
| `npm run verificar` | Builds and checks the whole app on screen |

### Automated check

`npm run verificar` opens the app in a throwaway profile, with throwaway projects and **fake agents**
(`tests/e2e/agente.cjs`), uses the features the way a person would and checks the result. Nothing touches your projects
or uses an account limit. To run only some parts: `node tests/e2e/console.mjs equipe quadro` (after `npm run build`).
To test a packaged build, set `CP_EXE` to its `.exe`.

`node tests/e2e/medir.mjs [app folder]` measures startup, memory, tab switching and smoothness with 12 agents writing
at once.

## Distribution and updates

CodingParty is made by **Barney'Dev** ([lowrender.xyz](https://lowrender.xyz)). The credit appears on the loading
screen, in the installer and in *Settings → About*.

- **Installer** (`npm run dist`): `dist/CodingParty-Setup-<version>.exe`. One installer page lets you choose the image
  models (anime, realistic or both). The choice goes to the registry (`HKCU\Software\SpacePart`). On first launch the
  app downloads ComfyUI (the build for your graphics card: NVIDIA, AMD, Intel Arc, or the CPU if there is none) and the
  models to `%LOCALAPPDATA%\SpacePart`, showing progress in a window. You can also install them later in
  *Settings → Images*. Files come from the official pages (ComfyUI's GitHub, the authors' Hugging Face pages).
- **Updates:** before opening the window, the installed app checks `latest.yml` in the public repository
  [barneybots/SpacePart-releases](https://github.com/barneybots/SpacePart-releases) (installers only; the source stays
  private). If there is a new version, it opens the update screen (`src/main/update-window.ts`, in the theme colors).
  The screen shows what changed, split into the sections of the release notes (New and Fixes), and offers
  **Update now** (downloads only the difference with progress on the same screen, installs silently and reopens) or
  **Later**. Without internet, the app opens normally. *Settings → About* checks again. The portable version does not
  update itself: it only notifies you and opens the release page.
- **Beta:** `npm run dist:beta` builds *CodingParty Beta*, a separate app with its own data folder. On first launch it
  reads (never writes) the projects of the regular app. It does not update itself, and the publish workflow ignores
  tags such as `v2.0.0-beta.1`.
- **Publishing a release:** bump the version in `package.json` and write what changed in `changelog/v<version>.md`,
  split into `## New` and `## Fixes` (this text appears in the update prompt). Commit, then create a matching tag
  (`git tag v0.2.0` and `git push --tags`). The *Publish release* workflow (`.github/workflows/publish.yml`) builds on
  Windows and uploads to the releases repository. It needs the `RELEASES_TOKEN` secret (a token with write access to
  *Contents* on SpacePart-releases). The release is uploaded as a draft and only published at the end, once all files
  are there. To publish from your own PC: `GH_TOKEN=<token> npm run publicar`, then
  `gh release edit v<version> --repo barneybots/SpacePart-releases --draft=false --latest`.
- **Testing without publishing:** `SPACEPART_UPDATE_URL=<folder with a latest.yml>` makes the app check there (this also
  works with `npm run dev`), and `SPACEPART_UPDATE_ANSWER=depois|agora` answers the prompt automatically (`depois` =
  later, `agora` = now).
- **Node.js and Git from the installer:** the installer's *Agent tools* page (`build/installer.nsh`) writes
  `FerramentasAgentes=1` to `HKCU\Software\SpacePart`. On first launch the app reads and deletes this flag
  (`takeToolsPending` in `src/main/setup-runner.ts`), checks what is already there and installs only what is missing:
  through winget, or, if winget is missing or fails, through the official installer (nodejs.org and the Git for Windows
  GitHub page). The output shows in the install window. If both are already installed, nothing runs.
- **Getting started:** on first launch, a window shows which agents are installed (Claude Code, OpenCode, Codex, Kilo,
  Qwen Code, Kimi Code, Pi, Grok Build, Antigravity, Freebuff, ZCode) and what they need (Node.js for the npm ones, Git
  for Claude Code), with an **Install** button. Z.ai does not yet publish an installer for the terminal version of ZCode,
  so its row installs `zcode-app-cli` (a community package, not official), which creates the same `zcode` command;
  replace it with the official one when it comes out. The folders where these installers put their commands
  (`~\.local\bin`, `%APPDATA%\npm`, `Program Files\nodejs` and `Git\cmd`) are always on the terminals' PATH, so anything
  installed while the app is open works right away. Reopen it from *Settings → About*.
- **New agent versions:** for agents installed through npm (OpenCode, Codex, Kilo, Qwen Code, Freebuff, ZCode), the app
  compares the version in npm's global folder with the published one (`npm view`, cached for 6 hours). When there is a
  new version, the home screen shows "x.y.z available" and **Update N agents**, and Getting started gets an **Update**
  button (it runs `npm.cmd install -g <package>@latest` in the install window). Close the agents of that type first,
  because Windows locks an executable that is in use. Claude Code is left out: it already updates itself.
- **More agents:** Kilo and Qwen Code install through npm; Kimi Code, Pi, Grok Build and Antigravity through each one's
  official installer (`irm <site>/install.ps1 | iex`, like Claude Code's). They start and receive instructions and
  messages like the others (typed into the first message).
- **Install window:** *Install* and *Update* run in a separate window (they open no terminal and need
  no open project), and show the installer's output. The command runs in PowerShell with the execution policy relaxed
  for that command only, and npm runs through `npm.cmd` (the `npm.ps1` shim is blocked by Windows' default policy).
  winget runs with its agreements accepted, so it does not stop waiting for an answer.
- **Cloud folders:** when you pick a folder for an agent, a team or a score inside OneDrive, Dropbox, Google Drive or
  iCloud (the Desktop and Documents folders are often in OneDrive), a warning appears: syncing locks files the agents
  write and creates conflict copies.
- **Report a problem** (*Settings → About*): writes a report to the Desktop (version, Windows,
  graphics card, what is installed and the end of the logs) and opens its folder. Nothing leaves the computer on its
  own.
- **Third-party licenses:** `npm run licencas` generates `resources/LICENCAS-TERCEIROS.txt` (it also runs during `dist`
  and `publicar`). The file ships with the installer and opens from *Settings → About*. All bundled libraries have
  permissive licenses; ComfyUI (GPL-3.0) and the models are downloaded separately, from the official pages, with credit
  to the authors.
- **Window security:** the interface never navigates away from the app (a stray link dropped on the window does not
  replace the page), and the main process only accepts requests from the app's own interface. Requests from any other
  origin are refused and logged.
- **Code signing:** without a code signing certificate, Windows shows the SmartScreen warning on the first install
  ("More info → Run anyway").

## Structure

```
src/core/          the engine, without Electron: what runs with no window open
  engine           starts agents, saves projects, creates agents and teams
  pty-host         separate process that owns the terminals (pty-host-client talks to it)
  permission-switch, allow-all   "/all on"
  conversation     reads the conversation files of Claude Code, Codex and OpenCode
src/main/          main process
  pty-manager      how each agent is launched, its state and its input queue
  agent-trust      the folder you chose counts as trusted for every agent
  bus              AgentBus: local server (named pipe) that routes messages
  portals          agent actions inside pages (read, click, type, screenshot)
  comfy, generators   ComfyUI client and the image queue
  floors, floor-tools   isolated copies in git worktrees, and merging them
  routines         prompts sent to agents on a schedule
  project-migration   converts 1.x projects (read only)
  beta             what changes in CodingParty Beta
src/preload/       safe API exposed to React (window.spacepart)
src/renderer/      React interface
  shell/           the console: line, tabs, panels, commands, animations (feel.ts) and background (backdrop.ts)
  dialogs/, teams/   dialogs
  store/           state (Zustand) and autosave
  terminal/        xterm.js
src/shared/        types, project file, texts (i18n) and IPC channels used by both sides
resources/cli/     spacepart CLI, MCP server and the bus client both use
```

Colors, spacing and themes are in `src/renderer/src/styles/theme.css`; the console in `shell/shell.css`; dialogs in
`styles/dialogs.css`.
