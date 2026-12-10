/**
 * Isolated staging for validating a DeepSeek Harness build before it serves
 * the checkout that hosts the caller's own session. Implements the mechanical
 * half of the `dsh-self-update` skill: snapshot the source into a temporary
 * tree, build and verify there, start a candidate on an isolated `DSH_HOME`,
 * and remove the staging output afterwards. Switching the serving instance
 * stays a deliberate, user-approved step outside this command.
 * @module scripts/self-update
 */

import { spawn, spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { pnpmInvocation } from './pnpm-invocation.ts'

/** Marker file written into every staged checkout; its presence authorizes cleaning. */
export const STAGE_MARKER_FILE = '.dsh-self-update.json'
/** Current marker format; a staged tree with another value is not ours to clean. */
export const STAGE_MARKER_VERSION = 1
/** Temp-directory prefix for staged checkouts. */
export const STAGE_PREFIX = 'dsh-stage-'
/** Temp-directory prefix for copied smoke-test homes. */
export const SMOKE_HOME_PREFIX = 'dsh-smoke-home-'
/** Top-level entries a staged checkout never copies: VCS data, dependencies, and build outputs. */
const EXCLUDED_ENTRIES = new Set(['.git', 'node_modules', '.artifacts', '.dsh-build'])
/** Build-output directory name; every package writes its artifacts there and the stage rebuilds them. */
const BUILD_OUTPUT_DIRECTORY = 'lib'

/** One verification lane run inside the staged checkout. */
export type VerifyCheck =
  | { readonly kind: 'typecheck' }
  | { readonly kind: 'build' }
  | { readonly kind: 'gui' }
  | { readonly kind: 'web' }
  | { readonly kind: 'focused'; readonly pattern: string }

/** Dependency installation for a fresh stage. */
export type InstallMode = 'offline' | 'online' | 'skip'

/** How a staged checkout is described durably. */
export interface StageMarker {
  readonly version: number
  readonly createdAt: string
  /** Absolute source checkout the stage copied. */
  readonly source: string
  /** `git rev-parse HEAD` of the source when the stage was created, when available. */
  readonly sourceHead?: string
  /** Absolute copied home used by `serve`, when one was created. */
  readonly smokeHome?: string
}

/** A usage error: printed with the command help, exit code 2. */
export class SelfUpdateUsageError extends Error {
  override readonly name = 'SelfUpdateUsageError'
}

/** A command the staging tree refuses to run or delete. */
export class SelfUpdateSafetyError extends Error {
  override readonly name = 'SelfUpdateSafetyError'
}

/**
 * Whether `parent` is a strict ancestor of `child`.
 * @param parent - Resolved parent path.
 * @param child - Resolved child path.
 * @returns true when child lies below parent.
 */
export function isAncestor(parent: string, child: string): boolean {
  const relativePath = relative(parent, child)
  return relativePath !== '' && relativePath !== '..' && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath)
}

/**
 * Reject a staging path whose deletion could remove source, home, or the caller's own directory.
 * @param stage - Requested stage directory.
 * @param source - Source checkout the stage copies.
 * @param environment - Paths and directories the check must protect.
 * @returns the resolved stage path.
 * @throws {SelfUpdateSafetyError} when the path is unsafe.
 */
export function assertStagePath(
  stage: string,
  source: string,
  environment: {
    readonly home?: string | undefined
    readonly cwd?: string | undefined
  } = {},
): string {
  const resolved = resolve(stage)
  const resolvedSource = resolve(source)
  const home = resolve(environment.home ?? homedir())
  const cwd = resolve(environment.cwd ?? process.cwd())
  if (resolved === sep || resolved === '') throw new SelfUpdateSafetyError(`refusing the filesystem root as a stage: ${resolved}`)
  if (resolved === resolvedSource || isAncestor(resolved, resolvedSource)) {
    throw new SelfUpdateSafetyError(`stage ${resolved} contains the source checkout ${resolvedSource}`)
  }
  if (isAncestor(resolvedSource, resolved)) {
    throw new SelfUpdateSafetyError(`stage ${resolved} lies inside the source checkout ${resolvedSource}`)
  }
  if (resolved === home || isAncestor(resolved, home)) {
    throw new SelfUpdateSafetyError(`stage ${resolved} contains the home directory ${home}`)
  }
  if (resolved === cwd || isAncestor(resolved, cwd)) {
    throw new SelfUpdateSafetyError(`stage ${resolved} contains the current directory ${cwd}`)
  }
  return resolved
}

/**
 * Whether one source entry belongs in the staged snapshot.
 * @param sourceRoot - Source checkout root.
 * @param path - Absolute entry being copied.
 * @returns false for VCS data, dependencies, and build outputs.
 */
export function shouldStageEntry(sourceRoot: string, path: string): boolean {
  const relativePath = relative(sourceRoot, path)
  if (relativePath === '') return true
  const segments = relativePath.split(sep)
  if (EXCLUDED_ENTRIES.has(segments[0] as string)) return false
  const name = segments.at(-1) as string
  if (name.endsWith('.tsbuildinfo')) return false
  // Every package writes its build output into `lib/`; no tracked source lives
  // there, so a staged checkout rebuilds instead of inheriting stale artifacts.
  if (segments.slice(1).includes(BUILD_OUTPUT_DIRECTORY)) return false
  return true
}

/**
 * Parse `--checks` into lanes; `focused:<pattern>` carries a Vitest pattern.
 * @param value - Comma-separated lane list.
 * @returns the lanes in request order.
 * @throws {SelfUpdateUsageError} for an empty, unknown, or patternless lane.
 */
export function parseChecks(value: string): VerifyCheck[] {
  const checks: VerifyCheck[] = []
  for (const raw of value.split(',')) {
    const token = raw.trim()
    if (token === '') throw new SelfUpdateUsageError(`--checks contains an empty lane in ${JSON.stringify(value)}`)
    const [kind, ...rest] = token.split(':')
    switch (kind) {
      case 'typecheck':
      case 'build':
      case 'gui':
      case 'web':
        if (rest.length > 0) throw new SelfUpdateUsageError(`--checks lane ${JSON.stringify(token)} takes no argument`)
        checks.push({ kind })
        break
      case 'focused': {
        const pattern = rest.join(':').trim()
        if (pattern === '') throw new SelfUpdateUsageError('--checks focused:<pattern> requires a Vitest pattern')
        checks.push({ kind: 'focused', pattern })
        break
      }
      default:
        throw new SelfUpdateUsageError(
          `--checks lane ${JSON.stringify(token)} is not one of typecheck, build, gui, web, focused:<pattern>`,
        )
    }
  }
  return checks
}

/**
 * Read and validate one stage marker.
 * @param stage - Staged checkout root.
 * @returns the marker.
 * @throws {SelfUpdateSafetyError} when the directory carries no marker of this version.
 */
export async function readMarker(stage: string): Promise<StageMarker> {
  const path = join(stage, STAGE_MARKER_FILE)
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch {
    throw new SelfUpdateSafetyError(`${stage} is not a staged checkout: ${STAGE_MARKER_FILE} is missing`)
  }
  const parsed: unknown = JSON.parse(raw)
  if (typeof parsed !== 'object' || parsed === null) {
    throw new SelfUpdateSafetyError(`${path} is not a JSON object`)
  }
  const marker = parsed as Partial<StageMarker>
  if (marker.version !== STAGE_MARKER_VERSION || typeof marker.source !== 'string') {
    throw new SelfUpdateSafetyError(`${path} is not a version-${STAGE_MARKER_VERSION} stage marker`)
  }
  return marker as StageMarker
}

/**
 * Persist one stage marker.
 * @param stage - Staged checkout root.
 * @param marker - marker to write.
 */
export async function writeMarker(stage: string, marker: StageMarker): Promise<void> {
  await writeFile(join(stage, STAGE_MARKER_FILE), `${JSON.stringify(marker, null, 2)}\n`, 'utf8')
}

/** Snapshot the source into `stage`, preserving relative entries the staged build needs. */
async function copyCheckout(source: string, stage: string): Promise<void> {
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name)
    if (!shouldStageEntry(source, from)) continue
    await cp(from, join(stage, entry.name), {
      recursive: true,
      force: true,
      errorOnExist: false,
      filter: candidate => shouldStageEntry(source, resolve(candidate)),
    })
  }
}

/** Run one child command to completion in the stage. */
function run(command: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = process.env): number {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  if (result.error !== undefined) throw result.error
  return result.status ?? 1
}

/**
 * Create an isolated copy of the source checkout for building and verification.
 * @param source - Source checkout.
 * @param options - Stage path and dependency installation choice.
 * @returns the stage marker and its resolved path.
 * @throws {SelfUpdateSafetyError} for an unsafe stage path or an existing directory.
 * @throws when dependency installation fails.
 */
export async function createStage(
  source: string,
  options: {
    readonly stage?: string | undefined
    readonly install: InstallMode
    readonly baseEnv?: NodeJS.ProcessEnv
  },
): Promise<{ readonly stage: string; readonly marker: StageMarker }> {
  const resolvedSource = resolve(source)
  const stage = options.stage === undefined
    ? await mkdtemp(join(tmpdir(), STAGE_PREFIX))
    : assertStagePath(options.stage, resolvedSource)
  if (options.stage !== undefined && existsSync(stage)) {
    throw new SelfUpdateSafetyError(`stage ${stage} already exists; clean it first or choose another path`)
  }
  await mkdir(stage, { recursive: true })
  await copyCheckout(resolvedSource, stage)
  const head = gitHead(resolvedSource)
  const marker: StageMarker = {
    version: STAGE_MARKER_VERSION,
    createdAt: new Date().toISOString(),
    source: resolvedSource,
    ...(head === undefined ? {} : { sourceHead: head }),
  }
  await writeMarker(stage, marker)
  if (options.install !== 'skip') {
    const args = ['install', '--frozen-lockfile', ...(options.install === 'offline' ? ['--offline'] : [])]
    const invocation = pnpmInvocation(args, options.baseEnv ?? process.env)
    const status = run(invocation.command, invocation.args, stage)
    if (status !== 0) throw new Error(`self-update: pnpm install failed in ${stage} (exit ${String(status)})`)
  }
  return { stage, marker }
}

/** The enclosing Git checkout, falling back to the directory itself. */
function gitTopLevel(directory: string): string {
  const result = spawnSync('git', ['-C', directory, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' })
  const top = result.status === 0 ? result.stdout.trim() : ''
  return top === '' ? directory : top
}

/** The source commit, when the source is a Git checkout. */
function gitHead(source: string): string | undefined {
  const result = spawnSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : undefined
}

/**
 * Build and verify one staged checkout.
 * @param stage - Staged checkout root.
 * @param checks - lanes to run in order; the first failure stops the run.
 * @returns each lane and its exit status.
 * @throws {SelfUpdateSafetyError} when the directory is not a stage.
 */
export async function verifyStage(
  stage: string,
  checks: readonly VerifyCheck[],
): Promise<{ readonly check: VerifyCheck; readonly status: number }[]> {
  await readMarker(stage)
  const results: { check: VerifyCheck; status: number }[] = []
  for (const check of checks) {
    const result = runCheck(stage, check)
    results.push({ check, status: result })
    if (result !== 0) break
  }
  return results
}

/** Map one lane onto its pnpm invocation and environment. */
function runCheck(stage: string, check: VerifyCheck): number {
  switch (check.kind) {
    case 'typecheck':
      return invoke(stage, ['run', 'typecheck'])
    case 'build':
      return invoke(stage, ['run', 'build:artifacts'])
    case 'gui':
      return invoke(stage, ['run', 'test:gui'])
    case 'web':
      return invoke(stage, ['run', 'test:web:built'], { ...process.env, DSH_SNAPSHOT: 'replay' })
    case 'focused':
      return invoke(stage, ['exec', 'vitest', 'run', check.pattern])
  }
}

/** Run one pnpm script in the stage. */
function invoke(stage: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): number {
  const invocation = pnpmInvocation(args, env)
  return run(invocation.command, invocation.args, stage, env)
}

/** One-line candidate summary a caller can parse before the server's own output starts. */
export interface ServeSummary {
  readonly stage: string
  readonly url: string
  readonly home: string
  readonly port: number
}

/**
 * Describe a candidate server before it starts.
 * @param stage - Staged checkout root.
 * @param options - Bound port and copied smoke home.
 * @returns the summary printed by `serve`.
 */
export function serveSummary(
  stage: string,
  options: { readonly port: number; readonly home: string },
): ServeSummary {
  return {
    stage,
    url: `http://127.0.0.1:${String(options.port)}`,
    home: options.home,
    port: options.port,
  }
}

/**
 * Start the staged build on an isolated home so it can be exercised without touching the live instance.
 * @param stage - Staged checkout root.
 * @param options - Port, optional home to copy, and whether to print the summary as JSON.
 * @returns the child exit code.
 * @throws {SelfUpdateSafetyError} when the stage has no build record.
 */
export async function serveStage(
  stage: string,
  options: { readonly port: number; readonly home?: string | undefined; readonly json?: boolean | undefined },
): Promise<number> {
  const marker = await readMarker(stage)
  if (!existsSync(join(stage, '.dsh-build', 'client-build-environment.json'))) {
    throw new SelfUpdateSafetyError(`${stage} has no client build record; run verify --checks build first`)
  }
  const home = await mkdtemp(join(tmpdir(), SMOKE_HOME_PREFIX))
  if (options.home !== undefined) {
    for (const entry of await readdir(options.home)) {
      await cp(join(options.home, entry), join(home, entry), { recursive: true, force: true })
    }
  }
  await writeMarker(stage, { ...marker, smokeHome: home })
  const invocation = pnpmInvocation(['dsh', 'web', '--no-open', '--port', String(options.port)])
  const summary = serveSummary(stage, { port: options.port, home })
  process.stdout.write(options.json === true
    ? `${JSON.stringify(summary)}\n`
    : `self-update: serving ${summary.stage} at ${summary.url} (home ${summary.home})\n`)
  const child = spawn(invocation.command, invocation.args, {
    cwd: stage,
    stdio: 'inherit',
    env: { ...process.env, DSH_HOME: home },
  })
  const forward = (signal: NodeJS.Signals): void => { child.kill(signal) }
  process.once('SIGINT', forward)
  process.once('SIGTERM', forward)
  return await new Promise<number>((resolveExit, rejectExit) => {
    child.once('error', rejectExit)
    child.once('exit', (code) => { resolveExit(code ?? 1) })
  })
}

/**
 * Delete one staged checkout and the smoke home it recorded.
 * @param stage - Staged checkout root.
 * @returns absolute paths removed.
 * @throws {SelfUpdateSafetyError} when the directory is not a stage or a path is unsafe.
 */
export async function cleanStage(stage: string): Promise<readonly string[]> {
  const marker = await readMarker(stage)
  const resolved = assertStagePath(stage, marker.source)
  const removed: string[] = [resolved]
  await rm(resolved, { recursive: true, force: true })
  const smokeHome = marker.smokeHome
  if (smokeHome !== undefined
    && dirname(smokeHome) === tmpdir()
    && basename(smokeHome).startsWith(SMOKE_HOME_PREFIX)) {
    await rm(smokeHome, { recursive: true, force: true })
    removed.push(smokeHome)
  }
  return removed
}

/** The command line of one invocation. */
export type SelfUpdateCli =
  | { readonly kind: 'stage'; readonly source: string; readonly stage?: string; readonly install: InstallMode; readonly json: boolean }
  | { readonly kind: 'verify'; readonly stage: string; readonly checks: readonly VerifyCheck[]; readonly json: boolean }
  | { readonly kind: 'serve'; readonly stage: string; readonly port: number; readonly home?: string; readonly json: boolean }
  | { readonly kind: 'clean'; readonly stage: string; readonly json: boolean }
  | { readonly kind: 'status'; readonly stage: string; readonly json: boolean }

/**
 * Parse the command line.
 * @param args - arguments after the script path.
 * @returns the parsed invocation.
 * @throws {SelfUpdateUsageError} for an unknown command or invalid option value.
 */
export function parseSelfUpdateArguments(args: readonly string[]): SelfUpdateCli {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      source: { type: 'string' },
      stage: { type: 'string' },
      port: { type: 'string', default: '3082' },
      home: { type: 'string' },
      install: { type: 'string', default: 'offline' },
      checks: { type: 'string', default: 'typecheck,build' },
      json: { type: 'boolean', default: false },
    },
  })
  const command = positionals[0]
  const stage = values.stage
  const json = values.json
  switch (command) {
    case 'stage':
      return {
        kind: 'stage',
        source: values.source ?? gitTopLevel(process.cwd()),
        ...(stage === undefined ? {} : { stage }),
        install: parseInstall(values.install),
        json,
      }
    case 'verify':
      if (stage === undefined) throw new SelfUpdateUsageError('verify requires --stage <dir>')
      return { kind: 'verify', stage, checks: parseChecks(values.checks), json }
    case 'serve': {
      if (stage === undefined) throw new SelfUpdateUsageError('serve requires --stage <dir>')
      const port = Number(values.port)
      if (!Number.isInteger(port) || port < 1 || port > 65_535) {
        throw new SelfUpdateUsageError(`--port must be an integer between 1 and 65535, got ${JSON.stringify(values.port)}`)
      }
      return { kind: 'serve', stage, port, ...(values.home === undefined ? {} : { home: values.home }), json }
    }
    case 'clean':
      if (stage === undefined) throw new SelfUpdateUsageError('clean requires --stage <dir>')
      return { kind: 'clean', stage, json }
    case 'status':
      if (stage === undefined) throw new SelfUpdateUsageError('status requires --stage <dir>')
      return { kind: 'status', stage, json }
    default:
      throw new SelfUpdateUsageError(`unknown command ${JSON.stringify(command)}; expected stage, verify, serve, clean, or status`)
  }
}

/** Parse one install mode. */
function parseInstall(value: string): InstallMode {
  switch (value) {
    case 'offline':
    case 'online':
    case 'skip':
      return value
    default:
      throw new SelfUpdateUsageError(`--install must be offline, online, or skip, got ${JSON.stringify(value)}`)
  }
}

/** Run one parsed invocation and return the process exit code. */
async function execute(cli: SelfUpdateCli): Promise<number> {
  switch (cli.kind) {
    case 'stage': {
      const result = await createStage(cli.source, { stage: cli.stage, install: cli.install })
      process.stdout.write(`${JSON.stringify({ stage: result.stage, marker: result.marker })}\n`)
      return 0
    }
    case 'verify': {
      const results = await verifyStage(cli.stage, cli.checks)
      process.stdout.write(`${JSON.stringify({ stage: cli.stage, results })}\n`)
      return results.every(result => result.status === 0) ? 0 : 1
    }
    case 'serve':
      return await serveStage(cli.stage, { port: cli.port, home: cli.home, json: cli.json })
    case 'clean': {
      const removed = await cleanStage(cli.stage)
      process.stdout.write(`${JSON.stringify({ removed })}\n`)
      return 0
    }
    case 'status':
      process.stdout.write(`${JSON.stringify(await readMarker(cli.stage))}\n`)
      return 0
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  try {
    process.exitCode = await execute(parseSelfUpdateArguments(process.argv.slice(2)))
  } catch (error) {
    if (error instanceof SelfUpdateUsageError) {
      process.stderr.write(`self-update: ${error.message}\n`)
      process.exitCode = 2
    } else if (error instanceof SelfUpdateSafetyError) {
      process.stderr.write(`self-update: ${error.message}\n`)
      process.exitCode = 1
    } else {
      throw error
    }
  }
}
