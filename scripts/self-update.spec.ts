import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assertStagePath,
  cleanStage,
  createStage,
  parseChecks,
  parseSelfUpdateArguments,
  readMarker,
  SelfUpdateSafetyError,
  SelfUpdateUsageError,
  serveStage,
  serveSummary,
  shouldStageEntry,
  STAGE_MARKER_FILE,
  STAGE_MARKER_VERSION,
  verifyStage,
  writeMarker,
} from './self-update.ts'

const roots: string[] = []

function fixture(prefix = 'dsh-self-update-'): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  roots.push(root)
  return root
}

function write(path: string, content = 'x'): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('parseSelfUpdateArguments', () => {
  it('defaults stage to the enclosing Git checkout and offline installation', () => {
    const parsed = parseSelfUpdateArguments(['stage', '--source', '/src'])
    expect(parsed).toMatchObject({ kind: 'stage', source: '/src', install: 'offline', json: false })
    expect(parseSelfUpdateArguments(['stage'])).toMatchObject({ kind: 'stage' })
  })

  it('parses verification lanes, including focused patterns', () => {
    expect(parseSelfUpdateArguments(['verify', '--stage', '/s', '--checks', 'typecheck,build,gui,web']))
      .toMatchObject({ kind: 'verify', checks: [{ kind: 'typecheck' }, { kind: 'build' }, { kind: 'gui' }, { kind: 'web' }] })
    expect(parseChecks('focused:packages/client/ui-workspace --reporter=dot'))
      .toEqual([{ kind: 'focused', pattern: 'packages/client/ui-workspace --reporter=dot' }])
    expect(parseChecks('focused:scripts/self-update.spec.ts:42'))
      .toEqual([{ kind: 'focused', pattern: 'scripts/self-update.spec.ts:42' }])
  })

  it('rejects malformed commands, lanes, install modes, and ports', () => {
    expect(() => parseSelfUpdateArguments(['rebuild'])).toThrow(SelfUpdateUsageError)
    expect(() => parseSelfUpdateArguments(['verify'])).toThrow(/requires --stage/)
    expect(() => parseChecks('typecheck:now')).toThrow(/takes no argument/)
    expect(() => parseChecks('focused:')).toThrow(/requires a Vitest pattern/)
    expect(() => parseChecks('unknown')).toThrow(/is not one of/)
    expect(() => parseChecks('typecheck,,build')).toThrow(/empty lane/)
    expect(() => parseSelfUpdateArguments(['stage', '--source', '/src', '--install', 'maybe'])).toThrow(/--install must be/)
    for (const port of ['0', '65536', 'abc']) {
      expect(() => parseSelfUpdateArguments(['serve', '--stage', '/s', '--port', port])).toThrow(/--port must be/)
    }
    expect(parseSelfUpdateArguments(['serve', '--stage', '/s', '--port', '3082']))
      .toMatchObject({ kind: 'serve', port: 3082, json: false })
    expect(parseSelfUpdateArguments(['serve', '--stage', '/s', '--json']))
      .toMatchObject({ kind: 'serve', json: true })
  })

  it('requires a stage for every command that reads one', () => {
    for (const command of ['clean', 'status']) {
      expect(() => parseSelfUpdateArguments([command])).toThrow(/requires --stage/)
    }
  })
})

describe('assertStagePath', () => {
  const environment = { home: '/home/user', cwd: '/work/source' }

  it('accepts a directory outside the source, home, and current directory', () => {
    expect(assertStagePath('/tmp/dsh-stage-abc', '/work/source', environment)).toBe('/tmp/dsh-stage-abc')
  })

  it('rejects paths that would delete source, home, or the caller directory', () => {
    expect(() => assertStagePath('/', '/work/source', environment)).toThrow(SelfUpdateSafetyError)
    expect(() => assertStagePath('/work/source', '/work/source', environment)).toThrow(/contains the source checkout/)
    expect(() => assertStagePath('/work/source/stage', '/work/source', environment)).toThrow(/inside the source checkout/)
    expect(() => assertStagePath('/work', '/work/source', environment)).toThrow(/contains the source checkout/)
    expect(() => assertStagePath('/home/user', '/work/source', environment)).toThrow(/contains the home directory/)
    expect(() => assertStagePath('/home', '/work/source', environment)).toThrow(/contains the home directory/)
    expect(() => assertStagePath('/work', '/work/source', environment)).toThrow(SelfUpdateSafetyError)
  })
})

describe('shouldStageEntry', () => {
  const source = '/repo'

  it('excludes VCS data, dependencies, and build outputs', () => {
    for (const path of ['.git/config', 'node_modules/x/index.js', '.artifacts/shot.png', '.dsh-build/record.json',
      'packages/client/ui-chat/lib/client.js', 'apps/web/tsconfig.tsbuildinfo']) {
      expect(shouldStageEntry(source, join(source, path)), path).toBe(false)
    }
  })

  it('keeps source entries, including files named lib', () => {
    for (const path of ['package.json', 'packages/x/src/index.ts', 'packages/x/src/lib.ts']) {
      expect(shouldStageEntry(source, join(source, path)), path).toBe(true)
    }
    expect(shouldStageEntry(source, source)).toBe(true)
  })
})

describe('stage lifecycle', () => {
  function sourceFixture(): string {
    const source = fixture('dsh-self-update-source-')
    write(join(source, 'package.json'), '{"name":"fixture"}')
    write(join(source, 'apps/web/src/index.ts'), 'export {}\n')
    write(join(source, 'node_modules/dep/index.js'))
    write(join(source, 'packages/client/ui-chat/lib/client.js'))
    write(join(source, '.git/config'))
    write(join(source, '.artifacts/shot.png'))
    write(join(source, 'apps/web/tsconfig.tsbuildinfo'))
    return source
  }

  it('copies source without dependencies, VCS data, or build outputs, and records a marker', async () => {
    const source = sourceFixture()
    const stage = join(fixture('dsh-self-update-parent-'), 'checkout')
    const result = await createStage(source, { stage, install: 'skip' })

    expect(result.stage).toBe(stage)
    expect(existsSync(join(stage, 'package.json'))).toBe(true)
    expect(existsSync(join(stage, 'apps/web/src/index.ts'))).toBe(true)
    expect(existsSync(join(stage, 'node_modules'))).toBe(false)
    expect(existsSync(join(stage, 'packages/client/ui-chat/lib'))).toBe(false)
    expect(existsSync(join(stage, '.git'))).toBe(false)
    expect(existsSync(join(stage, 'apps/web/tsconfig.tsbuildinfo'))).toBe(false)

    const marker = await readMarker(stage)
    expect(marker).toMatchObject({ version: STAGE_MARKER_VERSION, source })
    expect(JSON.parse(readFileSync(join(stage, STAGE_MARKER_FILE), 'utf8'))).toMatchObject({ source })
  })

  it('refuses to reuse an existing stage or read an unmarked directory', async () => {
    const source = sourceFixture()
    const stage = join(fixture('dsh-self-update-parent-'), 'checkout')
    await createStage(source, { stage, install: 'skip' })
    await expect(createStage(source, { stage, install: 'skip' })).rejects.toThrow(/already exists/)
    const unmarked = fixture('dsh-self-update-unmarked-')
    await expect(readMarker(unmarked)).rejects.toThrow(/not a staged checkout/)
    await expect(cleanStage(unmarked)).rejects.toThrow(SelfUpdateSafetyError)
  })

  it('removes the stage and its recorded smoke home, leaving the source intact', async () => {
    const source = sourceFixture()
    const stage = join(fixture('dsh-self-update-parent-'), 'checkout')
    await createStage(source, { stage, install: 'skip' })
    const smokeHome = fixture('dsh-smoke-home-')
    write(join(smokeHome, 'sessions/one.jsonl'))
    await writeMarker(stage, { ...(await readMarker(stage)), smokeHome })

    const removed = await cleanStage(stage)
    expect(removed).toEqual([stage, smokeHome])
    expect(existsSync(stage)).toBe(false)
    expect(existsSync(smokeHome)).toBe(false)
    expect(existsSync(join(source, 'package.json'))).toBe(true)
  })

  it('describes a candidate before its server output starts', () => {
    expect(serveSummary('/tmp/dsh-stage-one', { port: 3082, home: '/tmp/dsh-smoke-home-one' })).toEqual({
      stage: '/tmp/dsh-stage-one',
      url: 'http://127.0.0.1:3082',
      home: '/tmp/dsh-smoke-home-one',
      port: 3082,
    })
  })

  it('runs no lane and refuses a candidate without a build record', async () => {
    const source = sourceFixture()
    const stage = join(fixture('dsh-self-update-parent-'), 'checkout')
    await createStage(source, { stage, install: 'skip' })
    await expect(verifyStage(stage, [])).resolves.toEqual([])
    await expect(serveStage(stage, { port: 3099 })).rejects.toThrow(/no client build record/)
  })
})
