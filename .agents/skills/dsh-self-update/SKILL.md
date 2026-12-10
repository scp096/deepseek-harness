---
name: dsh-self-update
description: 'Use when an agent must change the DeepSeek Harness checkout that is currently serving its own session or Web GUI: build and verify an isolated staging copy, switch the running instance only after the checks pass, then delete the staging output and temporary home.'
---

# Safe Self-Update of a Serving Checkout

The checkout that serves this session is also the checkout the task modifies. Builds write the artifact plane in place, and the running Host lazily reads client bundles from disk, so an ordinary edit-build-test loop can break the page that hosts the agent and the user. Run the validated build in an isolated tree first; touch the serving instance only at the switch; remove the staging output afterwards.

## Know what the running instance consumes

| Plane | Source | Refresh |
|---|---|---|
| Host code | `lib/` of each package, loaded into the process at startup | restart the process |
| Client bundles | each package's `lib/client.js`, read lazily per request | rebuilt files leak into open pages until reload |
| Session logs and storage | `DSH_HOME` (default `~/.dsh`) | durable; a restart resumes the session |
| Page release identity | client module `version` + `DSH_CLIENT_COMMIT_HASH` | a different release pauses plugin updates until reload |

Consequences:
- Editing `src/` never affects the serving instance.
- `pnpm run build*` in the serving tree rewrites `lib/` under open pages; a page that later loads a not-yet-cached module can receive bytes from a different build. This is one cause of a white page that refresh fixes.
- `pnpm run test:web` runs a full build; `pnpm run test:web:built` does not. Source-plane tests (`pnpm run test`, `test:gui`, focused Vitest, `typecheck`) read `src` through tsconfig paths and do not rewrite runtime bundles.
- Two Hosts must never share one `DSH_HOME`; there is no cross-process session lease.

## 1. Identify the serving instance

```sh
# The URL arrives in the runtime context; the port comes from it.
ss -ltnp | grep <port> || true
ps -eo pid,etime,cmd | grep -E 'dsh .*web|apps/cli/lib/bin\.js web' | grep -v grep
readlink /proc/<pid>/cwd
```

If the serving process runs this checkout, its `lib/` is the live artifact plane. If `pnpm run dev:web` is running, client-plugin edits already hot-reload; a Host change still needs the switch below.

## 2. Stage an isolated copy

```sh
pnpm run self-update stage --json
```

The command prints `{ stage, marker }`. It snapshots the source checkout (including uncommitted changes), skipping `.git`, `node_modules`, `.artifacts`, `.dsh-build`, every package `lib/`, and `*.tsbuildinfo`, then installs dependencies with `pnpm install --offline --frozen-lockfile`. Pass `--source <dir>` to stage another checkout, `--stage <dir>` for a chosen destination, and `--install online|skip` when the store is cold or dependencies are already staged. A marker (`.dsh-self-update.json`) records the source; `stage`, `verify`, `serve`, and `clean` refuse directories without it.

Manual fallback when the command cannot run: `rsync -a --exclude .git --exclude node_modules <source>/ <stage>/` plus `pnpm install --offline --frozen-lockfile` in the stage. `pnpm install --offline` reuses the warm store; when it fails, install normally or copy `node_modules` with `cp -a` (not `cp -al`: hardlinked files can be written through during a build).

Stage the current worktree state, including uncommitted changes. Keep editing in `$SRC`; the stage is a snapshot, not a second source of truth. Do not run the serving instance from the stage.

## 3. Build and verify in the stage

Run the narrowest ladder that covers the change, escalating only for surfaces the diff reaches (see [pre-push checks](../dsh-pre-push-checks/SKILL.md)):

```sh
pnpm run self-update verify --stage "$STAGE" --checks typecheck,build,gui
```

Lanes run in order and stop at the first failure: `typecheck`, `build` (`build:artifacts`), `gui`, `web`, and `focused:<vitest pattern>`. The default is `typecheck,build`. Run focused package suites with `focused:`; the command prints `{ results }` and exits non-zero when a lane fails.

For assembled browser output, install the browser runtime first, then run the lane:

```sh
pnpm exec playwright install --with-deps chromium     # needs sudo for system libraries
# When the home cache is not writable, use a temp browsers path:
PLAYWRIGHT_BROWSERS_PATH=/tmp/ms-playwright pnpm exec playwright install chromium
PLAYWRIGHT_BROWSERS_PATH=/tmp/ms-playwright DSH_SNAPSHOT=replay pnpm run test:web:built
```

`DSH_WEB_SNAPSHOT_WORKERS=8 pnpm run test:web:ci` runs the CI sharded form (three serial owners, then a parallel pool). A browser lane that cannot launch is an environment gap, not a passing check: report the missing dependency and what the run did not cover.

## 4. Smoke the candidate before switching

Start the staged build on a free port with its own home. Copy the real home first when the smoke needs existing Sessions; never point both instances at the same directory.

```sh
pnpm run self-update serve --stage "$STAGE" --port 3082 --home "$HOME/.dsh"
```

The command copies the given home into a temporary `DSH_HOME` (a fresh empty one when `--home` is omitted), records it in the stage marker, prints a one-line summary, and runs `pnpm dsh web --no-open` in the stage until stopped. With `--json` the summary is `{ stage, url, home, port }`, so a caller can parse the URL and home before the server's own output starts; without it the same facts are printed as text. Open the URL, exercise the changed flow, and confirm the boot page reaches the application. Stop the candidate before promotion.

## 5. Switch the serving instance

Switch only when the task itself asks to update the running instance, or the user approved the restart. Otherwise stop at the validated stage and report the pending switch. Build the validated source in the serving checkout only after the old process stops, then start it again on the same port and home:

```sh
kill <pid>                      # or the managed stop path that started it
cd "$SRC"
pnpm run build:artifacts
DSH_HOME="$HOME/.dsh" pnpm dsh web --no-open --port 3081
```

The Session resumes from its durable log; the in-flight turn and any background jobs owned by the old process are lost. Reload the page. When restarting in place is unacceptable, keep the stage as the serving tree and promote by re-syncing `$SRC` into it and restarting that process instead.

## 6. Delete the staging output

Remove only paths this workflow created, after checking the absolute target:

```sh
pnpm run self-update clean --stage "$STAGE"
```

The command removes the stage and any smoke home its marker recorded, printing `{ removed }` paths. `pnpm run self-update status --stage "$STAGE"` prints the marker when the tree's identity is in doubt. Without the command, print and check both absolute paths before `rm -rf -- "$STAGE" "$SMOKE_HOME"`.

The source checkout, its `lib/`, and the real `DSH_HOME` stay. Never delete a tree that a live process still serves; stop the process first.

## Report and recovery

- Name the serving checkout, the port, the staged copy, the checks that passed, and the checks skipped for missing prerequisites.
- State that the switch interrupted the in-flight turn, and that the user must reload the page.
- If a stage check fails, fix in `$SRC`, restage, and rerun only the invalidated checks. Never promote a failing stage.
- If promotion fails after the old process stopped, start the previous build again from `$SRC` (its `lib/` is rewritten only by the failed build) or from the stage, and report the failure before deleting the stage.
