import fs from 'node:fs/promises'
import path from 'node:path'
import { chromium, expect } from '@playwright/test'
import { serve } from './site.mjs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
await fs.mkdir('.cache/r', { recursive: true })
const run = await fs.mkdtemp(path.resolve('.cache/r/t-')),
  log = async (x) => {
    console.log(JSON.stringify(x))
    await fs.appendFile(run + '/report.jsonl', JSON.stringify(x) + '\n')
  }
await log({
  run,
  node: process.version,
  pw: require('playwright/package.json').version,
  vite: require('vite/package.json').version,
})
const samples = [
  ['Фон 2037', 375, 2],
  ['Закадровый голос', 750, 45],
  ['Занавес', 1125, 10],
  ['Зал', 1500, 25],
]
const files = [],
  hash = (b) => createHash('sha256').update(b).digest('hex')
const input = run + '/in',
  output = run + '/out',
  proj = output + '/Театр',
  copy = run + '/Копия'
await fs.mkdir(input)
await fs.mkdir(output)
for (const [name, hz, len] of samples) {
  const n = 48000 * len,
    b = Buffer.alloc(44 + 2 * n)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(48000, 24)
  b.writeUInt32LE(96000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(2 * n, 40)
  for (let i = 0; i < n; i++)
    b.writeInt16LE(Math.round(420 * Math.sin((2 * Math.PI * hz * i) / 48000)), 44 + i * 2)
  const f = input + '/' + name + '.wav'
  files.push(f)
  await fs.writeFile(f, b)
}
const stops = [
  'Афиша',
  'Площадь',
  'Трамвай',
  'Старый вокзал',
  'Парк',
  'Скамья',
  'Летняя эстрада',
  'Оркестр',
  'Фонарь',
  'Дом с аркой',
  'Читальный зал',
  'Письмо',
  'Двор',
  'Громкоговоритель',
  'Кинотеатр',
  'Мост',
  'Набережная',
  'Старый причал',
  'Белый пароход',
  'Речной остров',
  'Школа',
  'Выпускной',
  'Мастерская',
  'Витрина',
  'Часы',
  'Крыша',
  'Телескоп',
  'Облако',
  'Рассвет',
  'Портрет',
  'Возвращение',
  'Поклон',
]
const themes = [
  'Каким вы впервые увидели этот город?',
  'Как изменился за это время ваш двор?',
  'Какой звук узнаете с закрытыми глазами?',
  'Что обязательно покажете гостям города?',
]
const lines = stops.flatMap((name, i) => [
  'Картина ' +
    (i + 1) +
    '. «' +
    name +
    '». На боковом экране фотография из архива. Свет на середину сцены.',
  'Ведущая. Продолжим нашу прогулку. Сейчас на экране снимок «' +
    name +
    '». Его принесли на встречу выпускники школы № ' +
    (i + 1) +
    '.',
  'Помощник выводит к микрофону участника из ряда ' +
    (i + 1) +
    '. В зале приглушить свет, проверить проход между креслами.',
  'Ведущий. ' + themes[i % 4] + ' Расскажите об этом нам и ребятам, которые смотрят встречу из фойе.',
  'Оператор. Дождаться окончания рассказа. Показать крупным планом деталь снимка, которую называет гость. Оставить паузу на аплодисменты.',
  'Ведущая. Спасибо за эту историю. Давайте вместе попробуем найти ту же точку на современной карте и отметим её красным карандашом.',
  'Художник ставит метку № ' +
    (i + 1) +
    ' и передаёт карту следующему участнику. Снять со стойки фотографию, передать её в зал.',
  i < 31
    ? 'Переход. Затемнить сцену, подготовить следующую карточку «' +
      stops[i + 1] +
      '». Ведущие меняются местами.'
    : 'Вся труппа выходит на сцену. Общий поклон. Включить свет в зрительном зале и открыть двери фойе.',
])
const text = lines.join('\n')
await fs.writeFile(input + '/Прогулка.txt', text)
await log({ paragraphs: lines.length, chars: text.length, samples })
const site = await serve(),
  url = site.url,
  errors = []
let ctx,
  p,
  serving = true
const launch = async (id, offline) => {
  ctx = await chromium.launchPersistentContext(run + '/' + id, {
    channel: 'chromium',
    headless: true,
    args: ['--mute-audio', '--no-proxy-server'],
    offline,
    viewport: { width: 1512, height: 920 },
  })
  p = ctx.pages()[0] || (await ctx.newPage())
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => {
    console.log('pageerror', e)
    errors.push(e.message)
  })
  ctx.on('request', (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(url)) errors.push(req.url())
  })
  await p.addInitScript(
    (freqs) => {
      const connect = AudioNode.prototype.connect
      AudioNode.prototype.connect = function (target, ...rest) {
        if (target === this.context.destination) {
          const a = this.context.createAnalyser()
          a.fftSize = 2048
          connect.call(this, a)
          window.an = a
        }
        return connect.call(this, target, ...rest)
      }
      window.signal = () => {
        const a = window.an
        if (!a) return [0, 0, 0, 0]
        const d = new Float32Array(a.fftSize)
        a.getFloatTimeDomainData(d)
        return freqs.map((f) => {
          let x = 0,
            y = 0
          for (let i = 0; i < d.length; i++) {
            const t = (i * f * 2 * Math.PI) / a.context.sampleRate
            x += Math.cos(t) * d[i]
            y += Math.sin(t) * d[i]
          }
          return +((2 * Math.hypot(x, y)) / d.length).toFixed(6)
        })
      }
      document.addEventListener(
        'pointerup',
        (e) => {
          if (!e.target.closest('[data-cue]') || window.signal().some((x) => x > 0.001)) return
          const start = performance.now()
          window.first = null
          const poll = () => {
            if (window.signal().some((x) => x > 0.001))
              window.first = +(performance.now() - start).toFixed(1)
            else if (performance.now() - start < 1200) setTimeout(poll, 3)
          }
          poll()
        },
        true,
      )
    },
    samples.map((x) => x[1]),
  )
  const start = performance.now(),
    resp = await p.goto(url)
  await p.locator('.ProseMirror').waitFor()
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await p.locator('[title="Для работы без сети всё готово"]').waitFor({ timeout: 30000 })
  const sw = resp.fromServiceWorker(),
    online = await p.evaluate(() => navigator.onLine)
  await log({
    id,
    chromium: ctx.browser().version(),
    url,
    online,
    sw,
    readyMs: Math.round(performance.now() - start),
  })
  if (offline) {
    assert.ok(sw)
    assert.ok(!online)
  }
}
async function picker(target) {
  const c = await ctx.newCDPSession(p)
  await c.send('Page.enable')
  await c.send('Page.setInterceptFileChooserDialog', { enabled: true, mode: 'handle' })
  c.on('Page.fileChooserOpened', async (e) => {
    assert.equal(e.type, 'directory')
    await c.send('Page.handleFileChooser', {
      requestId: e.requestId,
      action: 'accept',
      paths: [path.resolve(target)],
    })
  })
  p.on('dialog', (d) => d.dismiss())
}
const btn = (name) => p.getByRole('button', { name, exact: true }),
  cue = (i) => p.locator('.ProseMirror [data-cue]').nth(i),
  key = (k) => p.keyboard.press(k),
  signal = () => p.evaluate(() => window.signal()),
  wait = (n) => p.waitForTimeout(n)
const snap = (name) => p.screenshot({ path: run + '/' + name + '.png' })
const levels = async (name, ids, first = false) => {
  let actual
  await wait(165)
  await expect
    .poll(
      async () => {
        actual = await signal()
        return actual.map((x, i) => (x > 0.002 ? i : -1)).filter((n) => n >= 0)
      },
      { timeout: 4000, intervals: [30, 40, 60, 100] },
    )
    .toEqual(ids)
  await expect(p.locator('footer')).toContainText('Играет ' + ids.length)
  await log({ name, actual, ...(first ? { firstMs: await p.evaluate(() => window.first) } : {}) })
  return actual
}
const ready = () => expect(p.getByText('Готово 4 из 4')).toBeVisible({ timeout: 25000 })
const shape = () =>
  p.locator('.ProseMirror').evaluate((el) =>
    Array.from(el.children, (child) => {
      const t = child.querySelector('[data-cue]')
      return t ? [t.dataset.cue, t.getAttribute('aria-label')] : child.textContent
    }),
  )
let firstSave = true
const save = async () => {
  await key('Control+s')
  if (firstSave) {
    await p.getByLabel('Название папки проекта').fill('Театр')
    await p.getByRole('button', { name: 'Выбрать папку' }).click()
    firstSave = false
  }
  await expect(p.getByText(/Проект записан на диск/)).toBeVisible({ timeout: 25000 })
}
const manifest = async (dir) => JSON.parse(await fs.readFile(dir + '/.scenario/project.json', 'utf8'))
const go = async () => {
  await btn('Эфир').click()
  await expect(p.locator('.ProseMirror')).toHaveAttribute('contenteditable', 'false')
  await expect(p.getByRole('dialog')).toHaveCount(0)
}
const load = async () => {
  await btn('Файл').click()
  await p.getByRole('menuitem', { name: 'Открыть' }).first().click()
  await ready()
  await expect(p.locator('[data-cue]')).toHaveCount(32)
}
try {
  for (const id of ['b', 'a']) {
    await launch(id, false)
    await ctx.close()
  }
  await site.close()
  serving = false
  await log({ server: 'stopped', requests: site.requests.length })
  await launch('a', true)
  await p.getByLabel('Документ для импорта').setInputFiles(input + '/Прогулка.txt')
  const paras = p.locator('.ProseMirror > p')
  await expect(paras).toHaveCount(lines.length)
  await p.locator('aside input[type=file]').setInputFiles(files)
  await ready()
  for (let i = 0; i < 32; i++) {
    const row = p
      .locator('[data-track]')
      .filter({ hasText: samples[i % 4][0] })
      .locator(':scope>span')
      .first()
    const par = paras.nth(i * 8 + 3)
    await par.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const r = await row.boundingBox(),
      b = await par.boundingBox()
    await p.mouse.move(r.x + 10, r.y + 10)
    await p.mouse.down()
    await p.mouse.move(b.x + 50, b.y + 3, { steps: 6 })
    await p.mouse.up()
    await expect(p.locator('[data-cue]')).toHaveCount(i + 1)
  }
  const edit = async (i, mode) => {
    await cue(i).click({ modifiers: ['Control'] })
    await btn(mode).click()
    await btn('Готово').click()
  }
  await edit(24, 'По кругу')
  await edit(5, 'Играть в фоне')
  await edit(31, 'Играть в фоне')
  await levels('после вставки', [])
  const before = await shape()
  await fs.writeFile(run + '/structure.json', JSON.stringify(before, null, 2))
  assert.deepEqual(
    before.filter((x) => typeof x === 'string'),
    lines,
  )
  const tags = before.filter(Array.isArray)
  assert.equal(new Set(tags.map((x) => x[0])).size, 32)
  for (let i = 0; i < 32; i++) assert.ok(tags[i][1].includes(samples[i % 4][0]))
  await log({
    cues: tags.length,
    span: await p.locator('.ProseMirror').evaluate((el) => el.scrollHeight),
    positions: before.flatMap((v, i) => (Array.isArray(v) ? [i] : [])),
  })
  await picker(output)
  await save()
  const m = await manifest(proj)
  assert.equal(m.revision, 1)
  assert.equal(m.tracks.length, 4)
  const hashes = {}
  for (const f of files) {
    const name = path.basename(f)
    hashes[name] = hash(await fs.readFile(f))
    assert.equal(hash(await fs.readFile(proj + '/Music/' + name)), hashes[name])
  }
  assert.equal((await fs.readFile(proj + '/' + m.source, 'utf8')).replaceAll('\r', '').trim(), text)
  await log({ revision: m.revision, source: m.source, hashes })
  await go()
  await cue(24).click()
  await levels('A цикл', [0], true)
  await wait(2400)
  await levels('A цикл > 2 c', [0])
  await cue(5).click()
  await levels('A голос поверх фона', [0, 1])
  await snap('mix')
  await cue(31).click()
  await levels('A три канала', [0, 1, 3])
  await cue(10).click()
  await levels('A обычный запуск', [2])
  await key('Escape')
  await levels('A Esc', [])
  await ctx.close()
  await fs.cp(proj, copy, { recursive: true })
  await fs.rename(input, run + '/архив')
  await fs.rename(proj, run + '/исходный')
  await launch('b', true)
  await picker(copy)
  await load()
  assert.deepEqual(await shape(), before)
  await levels('B копия, тишина', [])
  await snap('reopen')
  await go()
  await cue(5).click()
  await levels('B голос первым', [1], true)
  await key('Escape')
  await levels('B Esc', [])
  await cue(5).click()
  await levels('B повтор голоса', [1], true)
  await cue(24).click()
  await levels('B цикл заменяет голос', [0])
  await cue(5).click()
  await levels('B голос поверх фона', [0, 1])
  await key('Alt+ArrowRight')
  await expect(cue(6)).toBeFocused()
  const both = await levels('B навигация', [0, 1])
  await btn('Плееры').click()
  await key('F8')
  await wait(925)
  const mid = await levels('B затухание', [0, 1])
  assert.ok(mid[0] < both[0] * 0.84 && mid[1] < both[1] * 0.84)
  await btn('Вернуть звук').click()
  await expect.poll(async () => Math.min(...(await signal()).slice(0, 2))).toBeGreaterThan(0.008)
  await levels('B восстановление', [0, 1])
  await snap('restored')
  await btn('Плееры').click()
  await btn('Стоп Закадровый голос.wav').click()
  await levels('B стоп голоса', [0])
  await cue(5).click()
  await levels('B повторное наложение', [0, 1])
  const t = performance.now()
  await key('F8')
  await wait(1350)
  await key('F8')
  await p.waitForFunction(() => window.signal().every((x) => x < 0.0001), null, { timeout: 4000 })
  const ms = Math.round(performance.now() - t)
  await log({ doubleF8ms: ms })
  assert.ok(ms > 2700 && ms < 3950)
  await levels('B F8 дважды', [])
  await cue(24).click()
  await levels('B повтор цикла', [0], true)
  await cue(5).click()
  await levels('B оба до Esc', [0, 1])
  await key('F8')
  await wait(300)
  await key('Escape')
  await levels('B Esc во время затухания', [])
  await wait(450)
  await levels('B тишина сохраняется', [])
  await cue(0).click()
  await levels('B та же запись без цикла', [0], true)
  await wait(3000)
  await levels('B разовый завершён', [])
  await btn('Редактировать').click()
  await save()
  assert.equal((await manifest(copy)).revision, 2)
  assert.deepEqual(
    await fs.readFile(copy + '/.scenario/document.json'),
    await fs.readFile(run + '/исходный/.scenario/document.json'),
  )
  await log({
    revision: 2,
    errors,
    output: await p.evaluate(() => ({
      sampleRate: window.an.context.sampleRate,
      baseLatency: window.an.context.baseLatency,
      outputLatency: window.an.context.outputLatency,
    })),
  })
  assert.deepEqual(errors, [])
  await log({ status: 'PASS' })
} catch (e) {
  await log({
    status: 'FAIL',
    error: String(e.stack).slice(0, 1900),
    ui: await p
      ?.locator('body')
      .innerText({ timeout: 1000 })
      .then((s) => [s.slice(0, 420), s.slice(-450)])
      .catch(() => null),
  })
  await snap('failure').catch(() => {})
  process.exitCode = 1
} finally {
  await ctx?.close()
  if (serving) await site.close()
}
