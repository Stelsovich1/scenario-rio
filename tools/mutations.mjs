import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { strict as assert } from 'node:assert'
if (!/^s[0-7]-[a-z0-9-]+$/.test(process.argv[2] ?? ''))
  throw Error('Run node tools/snapshot.mjs s7-test first, then node tools/mutations.mjs s7-test')
const source = path.resolve('.cache/reviews', process.argv[2])
// Optionally select IDs after the snapshot path. id=full-test-name updates the expected assertion for a new regression.
const requested = new Map(
  process.argv
    .slice(3)
    .map((arg) => [arg.split('=')[0], arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : '']),
)
const base = path.resolve('.cache/mutations')
fs.mkdirSync(base, { recursive: true })
const run = fs.mkdtempSync(path.join(base, 'run-'))
console.log(run)
const work = path.join(run, 'copy')
const sha = (b) => createHash('sha256').update(b).digest('hex')
const manifest = fs
  .readFileSync(path.join(source, 'SHA256SUMS'), 'utf8')
  .trim()
  .split(/\r?\n/)
  .map((line) => {
    const [, hash, file] = /^([0-9a-f]{64})  (.+)$/.exec(line)
    assert(!file.startsWith('.') || file.startsWith('.github/') || /^\.[^/]+$/.test(file))
    assert(!path.isAbsolute(file) && !file.includes('..') && !file.includes('\\'))
    return { hash, file }
  })
for (const { file, hash } of manifest) {
  const b = fs.readFileSync(path.join(source, file))
  assert.equal(sha(b), hash, file)
  const target = path.join(work, file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, b, { flag: 'wx' })
}
fs.mkdirSync(path.join(work, 'node_modules'))
const E = 'src/audio/engine.ts',
  H = 'src/project/session.ts',
  K = 'src/app/keyboard.ts',
  R = 'src/storage/revisions.ts',
  F = 'src/storage/folder.ts'
const guarded = fs
  .readFileSync(path.join(work, R), 'utf8')
  .includes('await guard(root, path, existing ? expected : undefined)')
const pending = 'pending preparation does not sound after ',
  fade = 'F8 preserves each deadline',
  history = 'shares one history',
  key = 'routes emergency keys before ',
  disk = 'does not rewrite unchanged audio',
  fault = 'fault injection at every close'
const variants = [
  [
    'canary',
    K,
    "if (key === 'Escape') return 'stop'",
    "if (key === 'Escape' && focus !== 'input') return 'stop'",
    key + 'input',
    '§7 Esc в поле ввода',
  ],
  [
    'pending',
    E,
    'if (this.voices.get(id) !== voice) return\n      asset.last',
    'asset.last',
    pending + 'esc',
    '§6 поздний старт после Esc',
  ],
  [
    'mix',
    E,
    'this.stop(cue && !cue.mix ? undefined : id)',
    'this.stop(id)',
    pending + 'replace',
    '§6 обычный тег заменяет звук',
  ],
  [
    'fade-pending',
    E,
    'if (v.pending) {\n        this.stop(v.id)',
    'if (v.pending) {',
    pending + 'fade',
    '§6 F8 отменяет незавершенный старт',
  ],
  ['fade-duration', E, 'const FADE_SECONDS = 3', 'const FADE_SECONDS = 4', fade, '§6 три секунды'],
  [
    'fade-ramp',
    E,
    'param.linearRampToValueAtTime(0, now + duration)',
    'param.linearRampToValueAtTime(1, now + duration)',
    fade,
    '§6 плавное затухание до нуля',
  ],
  [
    'redo',
    H,
    'past.slice(-89)), next],\n    future: [],',
    'past.slice(-89)), next],',
    history,
    '§5 новая правка сбрасывает redo',
  ],
  [
    'read-history',
    H,
    'if (read) return\n  const undo',
    'const undo',
    history,
    '§3 в проведении история защищена',
  ],
  [
    'dirty',
    H,
    'return (state.saved ?? state.initial) !== state.project',
    'return state.past.length > 0',
    'retains unsaved state',
    '§8 сохранность изменений после исчерпания истории',
  ],
  [
    'f8',
    K,
    "if (key === 'F8') return 'fade'",
    "if (key === 'F8' && focus !== 'document') return 'fade'",
    key + 'document',
    '§7 F8 в документе',
  ],
  [
    'volume',
    K,
    "['input', 'document', 'cue'].includes(focus)",
    "['input', 'document'].includes(focus)",
    key + 'cue',
    '§7 плюс на теге',
  ],
  [
    'f8-player',
    K,
    "if (key === 'F8') return 'fade'",
    "if (key === 'F8' && focus !== 'player') return 'fade'",
    key + 'player',
    '§7 F8 на плеере',
  ],
  [
    'version',
    F,
    "if (error instanceof Error && error.message.startsWith('Версия проекта')) throw error",
    '',
    'unknown manifest version',
    '§8 неизвестная версия',
  ],
  [
    'stale',
    F,
    'current.id !== p.id || (!same(current, previous) && !same(current, attempted.get(previous)))',
    'current.id !== p.id',
    disk,
    '§8 второе окно',
  ],
  [
    'occupied',
    F,
    "for await (const _entry of root.values()) throw Error('Папка занята. Выберите другое имя проекта.')",
    '',
    disk,
    '§8 занятая папка',
  ],
  [
    'music',
    R,
    'if (!saved && before?.digests[path] === after.digests[path] && (await optional(root, path))) continue',
    '',
    disk,
    '§8 неизмененная музыка',
  ],
  [
    'journal',
    R,
    guarded
      ? 'await write(root, journalPath, journal, () => guard(root, journalPath))'
      : 'await write(root, journalPath, json({ before, after }))',
    '',
    fault,
    '§8 журнал до записи',
  ],
  ['lease', F, "mode: 'exclusive'", "mode: 'siloed'", disk, '§8 конкурирующие писатели'],
  [
    'external-race',
    R,
    'if (existing && (await digest(existing)) !== expected) conflict(path)',
    '',
    disk,
    '§8 изменение файла между проверкой и записью',
  ],
  ...(guarded
    ? [
        [
          'external-during',
          R,
          'await guard(root, path, existing ? expected : undefined)',
          '',
          disk,
          '§8 подмена аудио до close',
        ],
        [
          'manifest-during',
          R,
          'await verify()\n      await guard(root, path, existing ? expected : undefined)',
          'await guard(root, path, existing ? expected : undefined)',
          disk,
          '§8 подмена манифеста до close',
        ],
      ]
    : []),
  [
    'rollback',
    R,
    'if (file && (!file.size || (await digest(file)) === hash)) await remove(root, path)',
    'if (file) await remove(root, path)',
    fault,
    '§8 не удалить посторонние данные при откате',
  ],
]
const results = []
const assertion = (detail) =>
  /^AssertionError:/.test(detail) ||
  (/^Error: (promise resolved .* instead of rejecting|expected .* to throw error including)/.test(
    detail,
  ) &&
    detail.includes('__VITEST_REJECTS__'))
for (const key of requested.keys())
  assert(
    variants.some(([id]) => id === key),
    'Unknown variant: ' + key,
  )
let initial
function execute(id, expect) {
  const output = path.join(run, id + '.json')
  const args = [
    path.join(
      path.dirname(createRequire(path.join(source, 'package.json')).resolve('vitest/package.json')),
      'vitest.mjs',
    ),
    'run',
    '--maxWorkers=1',
    '--no-file-parallelism',
    '--testTimeout=30000',
    '--reporter=json',
    '--outputFile=' + output,
  ]
  const test = spawnSync(process.execPath, args, {
    cwd: work,
    timeout: 90000,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, TEMP: run, TMP: run },
  })
  fs.writeFileSync(
    path.join(run, id + '.log'),
    [test.stdout, test.stderr, test.error?.message].join('\n'),
  )
  if (!fs.existsSync(output)) throw Error(test.stdout + test.stderr + test.error)
  const report = JSON.parse(fs.readFileSync(output))
  const tests = report.testResults.flatMap((s) => s.assertionResults)
  const names = tests.map((t) => t.fullName).sort()
  if (!initial) initial = names
  assert.deepEqual(names, initial)
  assert(tests.length > 0 && tests.every((t) => ['passed', 'failed'].includes(t.status)))
  const failures = tests
    .filter((t) => t.status === 'failed')
    .map((t) => ({ name: t.fullName, detail: t.failureMessages.join('\n') }))
  const ok = test.status === 0 && report.success && report.numPassedTests === tests.length
  const state = ok
    ? expect
      ? 'survived'
      : 'passed'
    : test.status === 1 &&
        failures.every((f) => assertion(f.detail)) &&
        failures.some((f) => f.name.includes(expect))
      ? 'killed'
      : 'inconclusive'
  for (const t of tests)
    if (t.status === 'passed' || failures.some((f) => f.name === t.fullName && assertion(f.detail)))
      fs.appendFileSync(
        path.join(run, id + '.log'),
        '\nMUTATION_' + (t.status === 'passed' ? 'PASS' : 'FAIL') + ' ' + t.fullName,
      )
  console.log(
    id,
    state,
    report.numPassedTests,
    failures.map((f) => f.name + ' ' + f.detail.split('\n')[0]),
  )
  return { id, state, exit: test.status, passed: report.numPassedTests, failures, tests: names }
}
const record = (data) => {
  results.push(data)
  fs.writeFileSync(path.join(run, 'summary.json'), JSON.stringify(results, null, 2))
}
record(execute('baseline'))
assert.equal(results[0].state, 'passed')
for (const [id, file, start, replacement, oldExpect, reason] of variants) {
  if (requested.size && id !== 'canary' && !requested.has(id)) continue
  const expect = requested.get(id) || oldExpect
  const f = path.join(work, file),
    original = fs.readFileSync(f),
    raw = original.toString()
  const match = start.replaceAll('\n', raw.includes('\r\n') ? '\r\n' : '\n')
  const edit = { id, file, find: match, replace: replacement, expect, reason }
  if (raw.split(match).length !== 2) {
    record({ ...edit, state: 'unmatched' })
    console.log(id, 'unmatched')
    continue
  }
  const changed = raw.replace(match, () => replacement)
  assert.notEqual(changed, raw)
  try {
    fs.writeFileSync(f, changed)
    record({
      ...edit,
      line: raw.split(match)[0].split('\n').length,
      sha: sha(changed),
      ...execute(id, expect),
    })
  } finally {
    fs.writeFileSync(f, original)
    assert.deepEqual(fs.readFileSync(f), original)
  }
  if (id === 'canary') assert.equal(results.at(-1).state, 'killed')
}
record(execute('control'))
assert.equal(results.at(-1).state, 'passed')
for (const { file, hash } of manifest)
  for (const root of [source, work])
    assert.equal(sha(fs.readFileSync(path.join(root, file))), hash, file)
console.log('Verified', manifest.length, 'files in each tree')
if (results.some((r) => !['passed', 'killed'].includes(r.state))) process.exitCode = 1
