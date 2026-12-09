<p align="center">
  <img src="docs/images/banner.svg" width="900" alt="Agent Island: a pixel worker for every AI agent you run">
</p>

<p align="center">
  <a href="https://github.com/Lanny-MacMillan/agent-island/actions/workflows/ci.yml"><img src="https://github.com/Lanny-MacMillan/agent-island/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

**Agent Island** is a tiny pixel office docked to the bottom of your screen, with one worker for every AI agent you have running.

Run a few coding agents at once and it gets hard to tell which one is busy, which one is done, and which one has been waiting on you. Agent Island turns that into something you can read at a glance from the corner of your eye:

- An agent that is **thinking** sits at a desk. One **writing** files walks to the copier, one **reading** goes to the library, one **running commands** stands at the server rack, and one **searching the web** goes to the whiteboard.
- An agent that **finished** relaxes on the couch and, with the art pack, falls asleep if it stays idle.
- An agent that **needs you** turns to face you and shows a **!**, and you get a notification that names it.
- Close a terminal and its worker disappears.

The island is click-through, so it never gets in the way of the windows under it.

## Install

You need macOS and Node 22 or newer.

```sh
git clone https://github.com/Lanny-MacMillan/agent-island.git
cd agent-island
npm install
npm start
```

The island appears along the bottom of your main display, with a menu-bar icon and a small **Menu** button in its corner. The first time it starts, it asks whether to connect to Claude Code.

## Connect to Claude Code

Agent Island learns what your agents are doing from Claude Code hooks. Click **Connect** in the first-run dialog, or choose **Connect to Claude Code…** from the menu at any time. That is all the setup there is.

What it changes:

- It adds six small hooks (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `Notification`, `Stop`, `SessionEnd`) to `~/.claude/settings.json`.
- It saves a timestamped backup of that file first, keeps any hooks you already have, and refuses to touch a settings file it cannot parse.
- **Disconnect Claude Code** in the menu removes exactly what it added.

Sessions that were already open when you connected may need a restart before their hooks fire. Prefer to do it by hand? `node scripts/install-hooks.js` prints the hooks, and `--write` merges them.

### Connect to Codex

> **Experimental:** built from the Codex hooks docs and tests, not yet run against a live Codex session. Please report what you see.

Choose **Connect to Codex…** from the menu. It writes the same kind of hooks to `~/.codex/hooks.json` (backed up first, your other hooks kept) and **Disconnect Codex** removes them. Codex only runs hooks you have reviewed, so after connecting, open Codex, type `/hooks` and trust the Agent Island hooks, then restart any open session.

Codex workers work like Claude Code's: thinking at a desk, `apply_patch` at the copier, commands at the server rack, and an approval request turns the worker to face you. Codex has no session titles, so its tag shows the folder. Codex's built-in web search is not hookable, so it never visits the whiteboard. From a terminal, `node scripts/install-hooks.js --codex` previews the hooks and `--write` merges them.

### Connect to Gemini CLI

> **Experimental:** built from the Gemini CLI hooks docs and tests, not yet run against a live Gemini CLI session. Please report what you see.

Choose **Connect to Gemini CLI…** from the menu. It adds hooks to `~/.gemini/settings.json` (backed up first, everything else in the file kept) and **Disconnect Gemini CLI** removes them. Gemini CLI has hooks on by default (`hooksConfig.enabled`), so if workers do not appear, type `/hooks` in Gemini to check them and restart the session. `node scripts/install-hooks.js --gemini` previews the hooks and `--write` merges them.

Gemini's tools map to the same stations: shell commands at the server rack, `write_file` at the copier, reads and searches at the library, web lookups at the whiteboard. Gemini has no session titles here, so its tag shows the folder.

Anything else that can POST `{session_id, hook_event_name, tool_name}` as JSON to the local bridge can also drive a worker.

## What you will see

| Where | Meaning |
|---|---|
| Desk | Thinking and planning |
| Copier | Writing files |
| Library | Reading and searching code |
| Server rack | Running commands |
| Whiteboard | Web lookups |
| Meeting table | Handing work to sub-agents |
| Couch | Finished, or waiting for your next prompt |

Each worker has a tag under it with the **session title** Claude Code shows on your terminal tab. Until a title exists it shows the folder the session started in.

When agents from more than one tool are on the island, each tag also gets a small letter badge: **C** for Claude Code, **X** for Codex, **G** for Gemini CLI. With only one tool running there are no badges. Hooks identify themselves with an `X-Agent-Kind` header; one without it is Claude Code.

Choose **Station Guide…** from the menu to see this list for the scene you are in, or turn on **Show Station Labels** to print the names on the floor.

## Controls

Everything is in the menu-bar menu, which you can also open with the **Menu** button on the island.

| Setting | What it does |
|---|---|
| Scene | Switch between 18 scenes |
| Size | Large, medium or small. The island always spans the full width and scales its height. Smaller sizes seat more finished workers on the couch: 4, 5 and 5 when the screen is wide enough, otherwise as many as fit beside the meeting table |
| Display | Choose which monitor it sits on |
| Stay on Top of Windows | Keep the island above your windows, or let windows cover it |
| Fade on Hover | Fade the island while your pointer is over it, so you can read what is underneath. Off by default |
| Show Project Names | The tag under each worker |
| Notify When an Agent Needs Me | A notification, at most one per agent every 30 seconds |
| Open at Login | Available in a packaged build |
| Collapse Island | Shrink to a small **Show Island** button |

Global shortcuts:

| Keys | Action |
|---|---|
| ⇧⌘H | Collapse or show the island |
| ⇧⌘M | Open the menu at the cursor |
| ⇧⌘] | Next scene |
| ⇧⌘= / ⇧⌘− | Add or remove a test worker |
| ⇧⌘Q | Quit |

If another app already owns one of these, the menu says which shortcut is unavailable. Your choices are saved in `~/Library/Application Support/agent-island/settings.json`.

## Scenes

Classic Office, Art Studio, Basement Game Room, Birthday Party, Cafe, Christmas, Clothing Store, Fishing Lodge, Grocery Store, Gym, Halloween, Hospital, Ice Cream Parlor, Japanese Room, Museum, Music Room, Police Station and Space Station.

A scene is one JSON file in [`scenes/`](scenes), and a new one can extend an existing scene, recolor it and add furniture in a few lines. The format is in [`scenes/README.md`](scenes/README.md). You can preview a scene offscreen with `npx electron scripts/snapshot.js <outDir> <scene>`.

## Art

The full-color look uses the **Modern Interiors** pixel art by [LimeZu](https://limezu.itch.io/moderninteriors). That art is licensed for use inside an app but **not for redistribution**, so it is not in this repository and never will be. Without it, the app still runs, with a simple drawn look.

Packaged builds carry only the art the scenes use, inside the app, with credit in About; see [`docs/PACKAGING.md`](docs/PACKAGING.md) for building one and for the signed and notarized build.

To use it, buy the pack and unzip it to `assets/modern-interiors/`. The folder is git-ignored and CI fails if any of it is tracked. The details are in [`docs/ASSETS.md`](docs/ASSETS.md). The pixel art in this README (the banner, logo and diagram) is original, drawn by [`scripts/art/make_art.py`](scripts/art/make_art.py), which also makes the store-style images in `docs/images` (`cover.png` for itch.io, `social.png`, `key-art.png`). Edit a sprite there and run `python3 scripts/art/make_art.py` to redraw them.

## How it works

<p align="center">
  <img src="docs/images/how-it-works.svg" width="880" alt="Claude Code hooks send events to a local bridge, which moves one worker per agent around the island">
</p>

- **The bridge** is a small HTTP server on `127.0.0.1:4747`. It turns away web pages (requests with an `Origin`, a foreign `Host`, or the wrong content type), caps request size, and drops oversized fields. It keeps only the event name, the tool name, the session id, the agent's process id, and the folder name of the working directory. It never keeps the full path or your prompt text.
- **Agent processes** are found by walking up from the hook's shell to the agent itself, and are checked every five seconds. When one exits, its worker is removed, with no SessionEnd needed. Agents still running when the island restarts come back resting.
- **Session titles** come from the end of the session's transcript under `~/.claude/projects`. The bridge opens only `.jsonl` files inside that folder, reads only the tail, and only on turn events.
- **Everything is local.** There are no accounts, no telemetry and no outside network calls.

## Development

```sh
npm test            # unit tests, no dependencies beyond Node's built-in runner
npm run test:smoke  # launches the real Electron app and drives it over a debug socket
```

CI runs the unit tests on Ubuntu and Windows, builds and launches the Linux and Windows apps, and checks that no art from the pack is tracked. CI has no macOS jobs, so run `npm test` and `npm run test:smoke` on a Mac before merging.

The code is split so the logic is testable without a window: `slots.js` and `behavior.js` decide where each agent stands, `layout.js`, `settings.js`, `agents.js`, `shortcuts.js` and `title.js` hold the rest of the logic, `bridge.js` and `hooks.js` talk to Claude Code, and `renderer.js` only draws.

## Status

A work in progress. macOS is the supported platform. **Windows and Linux builds are experimental**: they are unsigned (Windows SmartScreen will warn; choose More info, then Run anyway), have had little testing on real machines, and the tray, always-on-top and click-through behavior may differ from macOS. On Windows the hooks run the app itself in a small hook mode instead of `curl`, and the process check uses PowerShell. Issues and ideas are welcome.

## License

The code is [MIT licensed](LICENSE). The art from LimeZu is not part of this repository and is covered by its own license, described under [Art](#art). Everything in `docs/images` (the banner, logo, diagram and store images) is original and shares the MIT license.
