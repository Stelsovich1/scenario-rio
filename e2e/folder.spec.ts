import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, mkdir, readFile, cp, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fixtures } from '../lab/fixtures.mjs'
import { unzipSync, strFromU8 } from 'fflate'

async function picker(page: Page, choices: (string | null)[]) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Page.enable')
  await cdp.send('Page.setInterceptFileChooserDialog', { enabled: true, mode: 'handle' })
  cdp.on('Page.fileChooserOpened', async (e) => {
    expect(e.type).toBe('directory')
    const dir = choices.shift()
    expect(dir).not.toBeUndefined()
    await cdp.send(
      'Page.handleFileChooser',
      dir
        ? { requestId: e.requestId!, action: 'accept', paths: [dir] }
        : { requestId: e.requestId!, action: 'cancel' },
    )
  })
  page.on('dialog', (d) => d.dismiss())
}
async function nameProject(page: Page, name: string) {
  await page.getByLabel('Название папки проекта').fill(name)
  await page.getByRole('button', { name: 'Выбрать папку' }).click()
}
const manifest = async (dir: string) =>
  JSON.parse(await readFile(path.join(dir, '.scenario/project.json'), 'utf8'))
const action = async (page: Page, label: string) => {
  await page.getByRole('button', { name: 'Файл', exact: true }).click()
  await page.getByRole('menuitem', { name: label }).first().click()
}
test('inline project rename commits on blur, cancels on Escape and keeps the saved folder', async ({
  page,
}, info) => {
  const root = info.outputPath('rename')
  const project = path.join(root, 'Премьера')
  await mkdir(root, { recursive: true })
  await picker(page, [root, project])
  await page.goto('/')
  const title = page.locator('header strong').first()
  const input = page.getByRole('textbox', { name: 'Название проекта', exact: true })
  await title.dblclick()
  await expect(input).toBeFocused()
  await input.fill('Премьера')
  await page.locator('.ProseMirror').click()
  await expect(title).toHaveText('Премьера')
  await title.dblclick()
  await input.fill('Отменить')
  await input.press('Escape')
  await expect(title).toHaveText('Премьера')
  await page.keyboard.press('Control+s')
  await expect(page.getByLabel('Название папки проекта')).toHaveValue('Премьера')
  await nameProject(page, 'Премьера')
  await expect(page.locator('[role=status]')).toContainText('Проект записан на диск')
  await title.dblclick()
  await input.fill('Премьера 2')
  await input.press('Enter')
  await page.keyboard.press('Control+s')
  await expect.poll(async () => (await manifest(project)).name).toBe('Премьера 2')
  await expect(page.getByLabel('Сохранено', { exact: true })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(title).toHaveText('Премьера')
  await page.keyboard.press('Control+y')
  await expect(title).toHaveText('Премьера 2')
  await action(page, 'Новый проект')
  await expect(title).toHaveText('Без названия')
  await action(page, 'Открыть…')
  await expect(title).toHaveText('Премьера 2')
})
test('custom palette slots survive save and reopen, reset preserves assigned colors', async ({
  page,
}, info) => {
  const root = info.outputPath('palette')
  const project = path.join(root, 'Зал')
  await fixtures(root)
  await picker(page, [root, project])
  await page.goto('/')
  const input = page.locator('aside input[type=file]')
  for (const [i, file] of ['long.wav', 'short.wav'].entries()) {
    await input.setInputFiles(path.join(root, file))
    await expect(page.locator('[data-track]')).toHaveCount(i + 1)
  }
  const rows = page.locator('[data-track]')
  await rows.first().locator(':scope > span').first().press('Enter')
  const cue = page.locator('[data-cue]')
  const swatches = page.locator('button[aria-label^="Цвет #"]')
  const reset = page.getByRole('button', { name: 'Сброс', exact: true })
  const openFirst = () => page.getByRole('button', { name: 'Цвет long.wav', exact: true }).click()
  await openFirst()
  await expect(reset).toBeDisabled()
  const defaults = await swatches.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('title')!))
  await swatches.nth(3).click()
  await page.getByText('Другой цвет…').click()
  await expect(page.getByText('Применить цвет')).toHaveCSS('margin-top', '8px')
  await page
    .getByRole('slider')
    .first()
    .click({ position: { x: 38, y: 40 } })
  await page.getByText('Применить цвет').click()
  const custom = (await swatches.nth(3).getAttribute('title'))!
  expect(custom).not.toBe(defaults[3])
  await expect(cue).toHaveCSS('--tone', custom)
  await expect(reset).toBeEnabled()
  await page.screenshot({ path: info.outputPath('palette.png') })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  await expect(cue).toHaveCSS('--tone', defaults[3])
  await page.keyboard.press('Control+y')
  await expect(cue).toHaveCSS('--tone', custom)
  await page.keyboard.press('Control+s')
  await nameProject(page, 'Зал')
  await expect(page.getByText('Проект записан на диск · Зал')).toBeVisible()
  const expected = defaults.slice()
  expected[3] = custom
  expect((await manifest(project)).palette).toEqual(expected)
  await action(page, 'Новый проект')
  await expect(rows).toHaveCount(0)
  await action(page, 'Открыть')
  await page.getByRole('button', { name: 'Цвет short.wav', exact: true }).click()
  await expect(swatches.nth(3)).toHaveAttribute('title', custom)
  await swatches.nth(3).click()
  await expect(rows.last()).toHaveCSS('--tone', custom)
  await page.keyboard.press('Escape')
  await cue.click({ button: 'right' })
  await page.getByText('Цвет тега', { exact: true }).hover()
  await reset.click()
  await expect(reset).toBeDisabled()
  await expect(cue).toHaveCSS('--tone', custom)
  await expect(rows.last()).toHaveCSS('--tone', custom)
  expect(await swatches.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('title')!))).toEqual(
    defaults,
  )
})

test('Open keeps the current project on cancel and saves new or edited projects before switching', async ({
  page,
}, info) => {
  test.setTimeout(120000)
  const parent = info.outputPath('projects')
  await mkdir(parent, { recursive: true })
  const target = path.join(parent, 'Первый')
  const other = path.join(parent, 'Второй')
  const choices = [parent, null, parent, target, other]
  await picker(page, choices)
  await page.goto('/')
  const doc = page.locator('.ProseMirror')
  await doc.fill('Сцена один')
  await page.keyboard.press('Control+s')
  await nameProject(page, 'Первый')
  await expect(page.getByText('Проект записан на диск · Первый')).toBeVisible()
  await action(page, 'Новый проект')
  await doc.fill('Сцена два')
  const dialog = page.getByRole('dialog')
  const click = (name: string) => dialog.getByRole('button', { name, exact: true }).click()
  const finish = async (text: string) => {
    await expect
      .poll(async () => (await dialog.isVisible()) || (await doc.innerText()) === text)
      .toBeTruthy()
    if (await dialog.isVisible()) await click('Выбрать папку')
    await expect(doc).toHaveText(text)
  }
  await action(page, 'Открыть')
  await expect(dialog).toContainText('Сохранить проект?')
  await click('Отмена')
  await expect(doc).toHaveText('Сцена два')
  await action(page, 'Открыть')
  await click('Сохранить')
  await nameProject(page, 'Отменён')
  await expect(page.getByText('Выбор отменён')).toBeVisible()
  await expect(doc).toHaveText('Сцена два')
  await page.keyboard.press('Control+o')
  await click('Сохранить')
  await nameProject(page, 'Второй')
  await finish('Сцена один')
  await doc.fill('Обновлённая сцена')
  await action(page, 'Открыть')
  await expect(dialog).toContainText('Сохранить изменения?')
  await click('Сохранить')
  await finish('Сцена два')
  expect((await manifest(target)).revision).toBe(2)
  expect(await readFile(path.join(target, '.scenario/document.json'), 'utf8')).toContain(
    'Обновлённая сцена',
  )
  expect(choices).toEqual([])
})

test('two cues, save, restart, independent copy and cancel', async ({ browser, page }, info) => {
  test.skip(
    browser.version().startsWith('159.'),
    'Для автоматизации системного диалога нужен CDP Page.handleFileChooser',
  )
  test.setTimeout(120000)
  await mkdir(info.outputPath('disk'), { recursive: true })
  const parent = await mkdtemp(info.outputPath('disk', 'show-'))
  const original = path.join(parent, 'Сцена'),
    copy = path.join(parent, 'Дубль')
  const input = info.outputPath('source')
  await fixtures(input)
  await picker(page, [parent])
  await page.goto('/')
  const doc = page.getByRole('textbox', { name: 'Текст сценария' })
  await doc.click()
  await page.keyboard.insertText('Свет.\nЗвучит голос.\nПоклон.')
  await page.locator('aside input[type=file]').setInputFiles(input + '/long.wav')
  await expect(page.getByText('Готово 1 из 1')).toBeVisible()
  const cell = page.locator('[data-track]>span').first()
  for (const i of [1, 2]) {
    const y = (await doc.locator('p').nth(i).boundingBox())!.y + 3
    const b = (await cell.boundingBox())!
    await page.mouse.move(b.x + 8, b.y + 8)
    await page.mouse.down()
    await page.mouse.move(210, y, { steps: 5 })
    await page.mouse.up()
  }
  await expect(doc.locator('[data-cue]')).toHaveCount(2)
  await expect(doc.locator(':scope>p')).toHaveText(['Свет.', 'Звучит голос.', 'Поклон.'])
  const structure = await doc.evaluate((el) => Array.from(el.children, (n) => n.tagName))
  expect(structure).toEqual(['P', 'DIV', 'P', 'DIV', 'P'])
  await page.keyboard.press('Control+s')
  await nameProject(page, 'Сцена')
  await expect(page.getByText('Проект записан на диск · Сцена')).toBeVisible()
  await page.getByTitle('Для работы без сети всё готово').waitFor()
  await expect(page.getByText('Готово 1 из 1')).toBeVisible()
  const cue = doc.locator('[data-cue]').first()
  await cue.click()
  await expect(cue).toHaveAttribute('data-active', 'true')
  const start = page.getByRole('button', { name: 'Эфир', exact: true })
  const back = page.getByRole('button', { name: 'Редактировать', exact: true })
  const report = page.getByRole('dialog', { name: 'Проверка перед эфиром' })
  await page.evaluate(() => {
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (
            node instanceof Element &&
            (node.matches('[role=dialog]') || node.querySelector('[role=dialog]'))
          )
            document.body.dataset.dialogShown = 'true'
        }
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  await start.click()
  await expect(back).toBeVisible()
  await expect(page.locator('body')).not.toHaveAttribute('data-dialog-shown')
  await expect(cue).toHaveAttribute('data-active', 'true')
  await back.click()
  await page.keyboard.press('Escape')
  const metadata = path.join(original, '.scenario', 'project.json')
  await rename(metadata, metadata + '.offline')
  try {
    await start.click()
    await expect(report).toContainText('Не найдена папка проекта или обязательный файл')
  } finally {
    await rename(metadata + '.offline', metadata)
  }
  await report.getByRole('button', { name: 'Проверить снова' }).click()
  await expect(back).toBeVisible()
  await expect(report).toHaveCount(0)
  await back.click()
  const first = await manifest(original)
  expect(first.revision).toBe(1)
  const savedWord = unzipSync(await readFile(path.join(original, first.source)))
  expect(strFromU8(savedWord['word/document.xml'])).toContain('Звучит голос.')
  expect(
    (await readFile(path.join(original, 'Music', 'long.wav'))).equals(
      await readFile(input + '/long.wav'),
    ),
  ).toBe(true)
  await page.close()
  const restarted = await browser.newPage()
  try {
    const choices = [original, parent, null]
    await picker(restarted, choices)
    await restarted.goto('/')
    await action(restarted, 'Открыть')
    const tags = restarted.locator('[data-cue]')
    await expect(tags).toHaveCount(2)
    expect(
      await restarted
        .locator('.ProseMirror')
        .evaluate((el) => Array.from(el.children, (n) => n.tagName)),
    ).toEqual(structure)
    await expect(restarted.locator('footer')).toContainText('Играет 0')
    for (const which of [1, 0]) {
      await tags.nth(which).click()
      await expect(tags.nth(which)).toHaveAttribute('data-active', 'true')
      await expect(tags.nth(1 - which)).toHaveAttribute('data-active', 'false')
    }
    await restarted.keyboard.press('Escape')
    await restarted.keyboard.press('Control+Shift+s')
    await nameProject(restarted, 'Дубль')
    await expect(restarted.getByText('Проект записан на диск · Дубль')).toBeVisible()
    expect((await manifest(copy)).id).not.toBe(first.id)
    await restarted.keyboard.press('Control+Shift+s')
    await nameProject(restarted, 'Отменить')
    await expect(restarted.getByText('Выбор отменён')).toBeVisible()
    await restarted.locator('[data-track]>span').nth(1).dblclick()
    await restarted.getByRole('textbox', { name: 'Имя тега' }).fill('Фон')
    await restarted.keyboard.press('Control+s')
    await expect(tags.first()).toContainText('Фон')
    await expect(restarted.getByText('Проект записан на диск · Дубль')).toBeVisible()
    expect((await manifest(copy)).revision).toBe(2)
    expect((await manifest(copy)).tracks[0].label).toBe('Фон')
    expect(await manifest(original)).toEqual(first)
    expect(choices.length).toBe(0)
  } finally {
    await restarted.close()
  }
  const moved = path.join(parent, 'На другом диске')
  await cp(copy, moved, { recursive: true })
  const fresh = await browser.newPage()
  try {
    await picker(fresh, [moved])
    await fresh.goto('/')
    await action(fresh, 'Открыть')
    await expect(fresh.locator('[data-cue]')).toHaveText(['Фон', 'Фон'])
    await expect(fresh.getByText('Готово 1 из 1')).toBeVisible()
  } finally {
    await fresh.close()
  }
})
test('replace, delete and undo across disk saves preserve the cue, ID and original audio bytes', async ({
  page,
  browser,
}, info) => {
  test.skip(browser.version().startsWith('159.'))
  test.setTimeout(120000)
  const parent = info.outputPath('folder')
  const project = path.join(parent, 'Опера')
  await fixtures(parent)
  const full = await readFile(parent + '/long.wav'),
    short = await readFile(parent + '/short.wav')
  await picker(page, [parent])
  await page.goto('/')
  await page.locator('aside input[type=file]').setInputFiles(parent + '/long.wav')
  const row = page.locator('[data-track]>span').first()
  await row.press('Enter')
  const cue = page.locator('[data-cue]')
  const id = await cue.getAttribute('data-cue')
  let revision = 0
  async function save(bytes?: Buffer) {
    await page.keyboard.press('Control+s')
    if (!revision) await nameProject(page, 'Опера')
    await expect(page.getByText('Проект записан на диск · Опера')).toBeVisible()
    const target = ++revision
    await expect.poll(async () => (await manifest(project)).revision).toBe(target)
    if (bytes) {
      await expect(cue).toHaveAttribute('data-cue', id!)
      await expect(page.getByText('Готово 1 из 1')).toBeVisible()
      expect((await readFile(project + '/Music/long.wav')).equals(bytes)).toBe(true)
    } else {
      await expect(cue).toHaveCount(0)
      expect((await manifest(project)).tracks).toEqual([])
    }
  }
  await save(full)
  await row.click({ button: 'right' })
  await page
    .locator('[role=dialog] input[type=file]')
    .setInputFiles({ name: 'long.wav', mimeType: 'audio/wav', buffer: short })
  await expect(page.locator('[data-track]')).toContainText('0:01')
  await save(short)
  await page.keyboard.press('Control+z')
  await expect(page.locator('[data-track]')).toContainText('0:40')
  await save(full)
  await page.keyboard.press('Control+y')
  await save(short)
  await page.locator('[data-track] input[type=checkbox]').check()
  await page.getByRole('button', { name: 'Удалить записи' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click()
  await save()
  await page.keyboard.press('Control+z')
  await save(short)
  await page.keyboard.press('Control+z')
  await save(full)
})
for (const format of ['docx', 'pdf']) {
  test(
    'two project roundtrips and independent document export · ' + format,
    async ({ browser, page }, info) => {
      test.skip(browser.version().startsWith('159.'))
      test.setTimeout(110000)
      const parent = info.outputPath('disk'),
        root = path.join(parent, 'Шоу')
      const source = format === 'pdf' ? 'long.pdf' : 'sample.docx'
      await fixtures(parent)
      await page.goto('/')
      await picker(page, [parent])
      await page.getByLabel('Документ для импорта').setInputFiles(parent + '/' + source)
      const sheets = page.locator('[data-page]')
      const doc = page.locator('.ProseMirror')
      if (format === 'pdf') await expect(sheets).toHaveCount(2)
      else await expect(doc.locator('mark')).toHaveText('Начало')
      const input = page.locator('aside input[type=file]')
      await input.setInputFiles(parent + '/long.wav')
      await expect(page.getByText('Готово 1 из 1')).toBeVisible()
      const row = page.locator('[data-track]>span').first()
      const tags = page.locator('article [data-cue]')
      if (format === 'pdf') {
        const rect = (await sheets.first().boundingBox())!
        const start = (await row.boundingBox())!
        for (const pos of [70, 200]) {
          await page.mouse.move(start.x + 8, start.y + 9)
          await page.mouse.down()
          await page.mouse.move(rect.x + pos, rect.y + pos, { steps: 8 })
          await page.mouse.up()
        }
        await expect(tags).toHaveCount(2)
        await tags.nth(1).click({ modifiers: ['Control'] })
        await tags.first().click({ modifiers: ['Control'] })
        const coords = () =>
          tags.evaluateAll((list) =>
            list.map((t) => [t.getBoundingClientRect().left, t.getBoundingClientRect().top]),
          )
        const before = await coords()
        await page.mouse.move(before[0][0] + 15, before[0][1] + 12)
        await page.mouse.down()
        await page.mouse.move(rect.x + rect.width - 5, before[0][1] + 72, { steps: 9 })
        await page.mouse.up()
        const after = await coords()
        expect(after[0][0] - before[0][0]).toBeGreaterThan(70)
        expect(after[1][0] - after[0][0]).toBeCloseTo(before[1][0] - before[0][0], 0)
        expect(after[1][1] - after[0][1]).toBeCloseTo(before[1][1] - before[0][1], 0)
        await page.keyboard.press('Control+z')
        expect((await coords())[0][0]).toBeCloseTo(before[0][0], 0)
        await page.keyboard.press('Control+y')
      } else {
        await doc.locator('p').last().click()
        await page.keyboard.press('End')
        await page.keyboard.type(' xyz')
        await row.press('Enter')
        await expect(tags).toHaveCount(1)
        await page.getByRole('button', { name: 'Файл', exact: true }).click()
        await page.getByRole('menuitem', { name: 'Экспорт документа' }).hover()
        const download = page.waitForEvent('download')
        await page.getByRole('menuitem', { name: 'С текстовыми метками' }).click()
        const binary = await readFile(await (await download).path())
        expect(strFromU8(unzipSync(binary)['word/document.xml'])).toContain('[long.wav]')
      }
      for (const tag of await tags.all()) {
        if ((await tag.getAttribute('data-selected')) !== 'true')
          await tag.click({ modifiers: ['Control'] })
        await expect(tag).toHaveAttribute('data-selected', 'true')
      }
      const handle = (await tags.first().locator('[data-side=right]').boundingBox())!
      await page.mouse.move(handle.x + 4, handle.y + 7)
      await page.mouse.down()
      await page.mouse.move(handle.x + 44, handle.y + 7, { steps: 5 })
      await page.mouse.up()
      await expect(tags.first()).toHaveAttribute('data-width', /\d+/)
      const width = await tags.first().getAttribute('data-width')
      if (format === 'pdf') {
        await expect(tags.last()).toHaveAttribute('data-width', width!)
        await page.locator('article').evaluate((el) => (el.scrollTop = 24900))
      }
      await page.keyboard.press('Control+s')
      await nameProject(page, 'Шоу')
      await expect(page.getByText('Проект записан на диск · Шоу')).toBeVisible()
      if (format === 'pdf')
        expect(await page.locator('article').evaluate((el) => el.scrollTop)).toBe(24900)
      const body = () => readFile(path.join(root, '.scenario/document.json'), 'utf8').then(JSON.parse)
      const previous = await body()
      await page.close()
      for (let i = 0; i < 2; i++) {
        const next = await browser.newPage()
        try {
          await picker(next, [root])
          await next.goto('/')
          await action(next, 'Открыть')
          await expect(next.locator('article [data-cue]')).toHaveCount(format === 'pdf' ? 2 : 1)
          await expect(next.locator('article [data-cue]').first()).toHaveAttribute('data-width', width!)
          if (format === 'docx')
            await expect(next.locator('.ProseMirror mark')).toHaveCSS(
              'background-color',
              'rgb(255, 0, 255)',
            )
          await next.keyboard.press('Control+s')
          await expect(next.getByText('Проект записан на диск · Шоу')).toBeVisible()
          expect(await body()).toEqual(previous)
          const file = await readFile(path.join(root, source))
          if (format === 'pdf')
            expect(file.equals(await readFile(path.join(parent, source)))).toBeTruthy()
          else {
            const xml = strFromU8(unzipSync(file)['word/document.xml'])
            expect(xml).toContain('xyz')
            expect(xml).toContain('Georgia')
            expect(xml).toContain('w:highlight w:val="magenta"')
            expect(xml).not.toContain('long.wav')
          }
        } finally {
          await next.close()
        }
      }
    },
  )
}
test('interruption before manifest on disk, recovery, stale writer, occupied copy and refusal', async ({
  browser,
  page,
  context,
}, info) => {
  test.skip(browser.version().startsWith('159.'))
  test.setTimeout(160_000)
  const parent = info.outputPath('disk'),
    project = path.join(parent, 'Сцена')
  await fixtures(parent)
  await picker(page, [parent, parent])
  await page.goto('/')
  const doc = page.locator('.ProseMirror')
  await doc.fill('Версия первая')
  await page.keyboard.press('Control+s')
  await nameProject(page, 'Сцена')
  await expect(page.getByText('Проект записан на диск · Сцена')).toBeVisible()
  await doc.fill('Версия вторая')
  await page.keyboard.press('Control+Shift+s')
  await nameProject(page, 'Сцена')
  await expect(page.locator('[role=status]')).toContainText('Папка занята')
  await page.evaluate(() => {
    const create = FileSystemFileHandle.prototype.createWritable
    FileSystemFileHandle.prototype.createWritable = async function (options) {
      const stream = await create.call(this, options)
      if (this.name === 'project.json') {
        FileSystemFileHandle.prototype.createWritable = create
        stream.close = async () => {
          throw new DOMException('full', 'QuotaExceededError')
        }
      }
      return stream
    }
  })
  await page.keyboard.press('Control+s')
  await expect(page.locator('[role=status]')).toContainText('Недостаточно свободного места')
  expect((await manifest(project)).revision).toBe(1)
  expect(await readFile(path.join(project, '.scenario/document.json'), 'utf8')).toContain(
    'Версия вторая',
  )
  const other = await context.newPage()
  try {
    await picker(other, [project])
    await other.goto('/')
    await action(other, 'Открыть')
    await expect(other.locator('[role=status]')).toContainText('Восстановлена последняя полная ревизия')
    await expect(other.locator('.ProseMirror')).toHaveText('Версия первая')
    await page.keyboard.press('Control+s')
    await expect(page.getByText('Проект записан на диск · Сцена')).toBeVisible()
    expect((await manifest(project)).revision).toBe(2)
    await other.locator('.ProseMirror').fill('Устаревшее окно')
    await other.keyboard.press('Control+s')
    await expect(other.locator('[role=status]')).toContainText('в другом окне')
    expect(await readFile(path.join(project, '.scenario/document.json'), 'utf8')).toContain(
      'Версия вторая',
    )
  } finally {
    await other.close()
  }
  await page.evaluate(() => {
    FileSystemDirectoryHandle.prototype.requestPermission = async () => 'denied' as const
  })
  await doc.fill('Версия третья')
  await page.keyboard.press('Control+s')
  await expect(page.locator('[role=status]')).toContainText('Нет разрешения')
  await expect(doc).toHaveText('Версия третья')
  expect((await manifest(project)).revision).toBe(2)
})

test('retry new folder, ordered Ctrl+S during write and transient post-close read failure', async ({
  browser,
  page,
}, info) => {
  test.skip(browser.version().startsWith('159.'))
  test.setTimeout(160000)
  const parent = info.outputPath('d'),
    folder = path.join(parent, 'Шоу')
  await mkdir(parent, { recursive: true })
  await picker(page, [parent, parent])
  await page.goto('/')
  const doc = page.locator('.ProseMirror')
  await doc.fill('До записи')
  await page.evaluate(() => {
    const create = FileSystemFileHandle.prototype.createWritable
    FileSystemFileHandle.prototype.createWritable = async function (options) {
      const stream = await create.call(this, options)
      if (this.name === 'project.json') {
        FileSystemFileHandle.prototype.createWritable = create
        stream.close = async () => {
          throw new DOMException('quota', 'QuotaExceededError')
        }
      }
      return stream
    }
  })
  await page.keyboard.press('Control+s')
  await nameProject(page, 'Шоу')
  await expect(page.locator('[role=status]')).toContainText('Недостаточно')
  await page.keyboard.press('Control+s')
  await nameProject(page, 'Шоу')
  await expect(page.locator('[role=status]')).toContainText('Проект записан на диск')
  await page.evaluate(() => {
    const proto = FileSystemFileHandle.prototype,
      create = proto.createWritable
    proto.createWritable = async function (options) {
      if (this.name === 'document.json') {
        proto.createWritable = create
        document.documentElement.dataset.waiting = 'yes'
        await new Promise<void>((resolve) =>
          window.addEventListener('resume-write', () => resolve(), { once: true }),
        )
      }
      const stream = await create.call(this, options)
      if (this.name === 'project.json') {
        const close = stream.close.bind(stream)
        stream.close = async () => {
          await close()
          const get = proto.getFile
          proto.getFile = async function () {
            if (this.name === 'project.json') {
              proto.getFile = get
              throw new DOMException('temporary', 'NotReadableError')
            }
            return get.call(this)
          }
        }
      }
      return stream
    }
  })
  await doc.fill('Первая')
  await page.keyboard.press('Control+s')
  await page.waitForSelector('html[data-waiting]')
  await doc.fill('Вторая')
  await page.keyboard.press('Control+s')
  await page.evaluate(() => window.dispatchEvent(new Event('resume-write')))
  await expect.poll(async () => (await manifest(folder)).revision).toBe(3)
  expect(await readFile(path.join(folder, '.scenario/document.json'), 'utf8')).toContain('Вторая')
  await expect(page.locator('[role=status]')).toContainText('Проект записан на диск')
})

test('folder temporarily disappears, reconnect, external conflict and rescue copy', async ({
  browser,
  page,
}, info) => {
  test.skip(browser.version().startsWith('159.'))
  test.setTimeout(160000)
  const root = info.outputPath('d'),
    dir = path.join(root, 'Live'),
    away = path.join(root, 'Offline')
  await fixtures(root)
  await picker(page, [root, root])
  await page.goto('/')
  const doc = page.locator('.ProseMirror')
  await doc.fill('Антракт')
  await page.locator('aside input[type=file]').setInputFiles(root + '/long.wav')
  await page.locator('[data-track]>span').first().press('Enter')
  await page.keyboard.press('Control+s')
  await nameProject(page, 'Live')
  await expect(page.locator('[role=status]')).toContainText('Проект записан на диск')
  await expect(page.getByText('Готово 1 из 1')).toBeVisible()
  await rename(dir, away)
  try {
    await page.getByRole('button', { name: 'Эфир', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText(/не найдена|недоступен|доступа/i)
    await page.keyboard.press('Escape')
    await doc.locator('p').first().fill('Действие второе')
    await page.keyboard.press('Control+s')
    await expect(page.locator('[role=status]')).toContainText(
      /не найдена|недоступен|доступа|разрешения/i,
    )
    await expect(doc).toContainText('Действие второе')
  } finally {
    await rename(away, dir)
  }
  await page.keyboard.press('Control+s')
  await expect.poll(async () => (await manifest(dir)).revision).toBe(2)
  await expect(page.locator('[role=status]')).toContainText('Проект записан на диск')
  const external = await readFile(path.join(root, 'sample.docx'))
  await writeFile(path.join(dir, 'Live.docx'), external)
  await doc.locator('p').first().fill('Финал')
  await page.keyboard.press('Control+s')
  await expect(page.locator('[role=status]')).toContainText('Внешнее изменение')
  await page.keyboard.press('Control+Shift+s')
  await nameProject(page, 'Rescue')
  await expect(page.locator('[role=status]')).toContainText('Проект записан на диск · Rescue')
  expect((await readFile(path.join(dir, 'Live.docx'))).equals(external)).toBeTruthy()
  expect(await readFile(path.join(root, 'Rescue', '.scenario', 'document.json'), 'utf8')).toContain(
    'Финал',
  )
})
