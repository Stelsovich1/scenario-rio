import { test, expect } from '@playwright/test'
import { fixtures } from '../lab/fixtures.mjs'

test('DOCX styles, HTML without requests, Markdown and TXT', async ({ page }, info) => {
  const dir = info.outputPath('files')
  await fixtures(dir)
  const requests: string[] = []
  await page.route('https://example.invalid/**', (r) => {
    requests.push(r.request().url())
    return r.abort()
  })
  await page.goto('/')
  const input = page.getByLabel('Документ для импорта')
  const doc = page.locator('.ProseMirror')
  await input.setInputFiles(dir + '/sample.docx')
  await expect(doc).toContainText('Следующая строка')
  await expect(doc.locator('strong em')).toContainText('Начало')
  await expect(doc.locator('mark')).toHaveCSS('background-color', 'rgb(255, 0, 255)')
  await expect(doc.locator('p').first()).toHaveCSS('margin-left', '48px')
  await expect(doc.locator('p').first()).toHaveCSS('text-indent', '24px')
  await expect(doc.locator('span').filter({ hasText: 'Начало' }).first()).toHaveCSS(
    'font-family',
    'Georgia',
  )
  await expect(doc.locator('span').filter({ hasText: 'Начало' }).first()).toHaveCSS('font-size', '24px')
  await page.screenshot({ path: info.outputPath('word.png') })
  await input.setInputFiles({
    name: 'file.html',
    mimeType: 'text/html',
    buffer: Buffer.from(
      '<p><span style="background-color:#ffcfee;color:#223344;font-weight:bold;font-style:italic">Ремарка</span><img src="https://example.invalid/bad.png"></p>',
    ),
  })
  await expect(doc.locator('mark')).toHaveText('Ремарка')
  await expect(doc.locator('img')).toHaveCount(0)
  await input.setInputFiles({
    name: 'file.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# Заголовок\n\n- **one**\n- two'),
  })
  await expect(doc.locator('h1')).toHaveText('Заголовок')
  await expect(doc.locator('li')).toHaveCount(2)
  await input.setInputFiles({
    name: 'file.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Привет\n\n<hello>'),
  })
  await expect(doc.locator('p')).toHaveText(['Привет', '', '<hello>'])
  await page.keyboard.press('Control+z')
  await expect(doc.locator('li')).toHaveCount(2)
  expect(requests).toEqual([])
})
test('long PDF tiles, placement and zoom', async ({ page }, info) => {
  const dir = info.outputPath('files')
  await fixtures(dir)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.locator('aside input[type=file]').setInputFiles(dir + '/long.wav')
  const row = page.locator('[data-track]>span').first()
  await page.getByLabel('Документ для импорта').setInputFiles(dir + '/long.pdf')
  const sheets = page.locator('[data-page]')
  await expect(sheets).toHaveCount(2)
  const area = page.locator('article')
  const positions = [
    [0, 0.008],
    [0, 0.5],
    [0, 0.993],
    [1, 0.008],
  ]
  for (const [index, ratio] of positions) {
    const sheet = sheets.nth(index)
    await area.evaluate(
      (a, [index, ratio]) => {
        const p = a.querySelectorAll('[data-page]')[index].getBoundingClientRect()
        a.scrollTop += p.y + p.height * ratio - a.getBoundingClientRect().top - a.clientHeight / 2
      },
      [index, ratio],
    )
    const rect = (await sheet.boundingBox())!
    const start = (await row.boundingBox())!
    await page.mouse.move(start.x + 6, start.y + 7)
    await page.mouse.down()
    await page.mouse.move(rect.x + 110, rect.y + ratio * rect.height, { steps: 6 })
    await page.mouse.up()
  }
  await expect(sheets.first().locator('[data-cue]')).toHaveCount(3)
  await expect(sheets.last().locator('[data-cue]')).toHaveCount(1)
  await page.screenshot({ path: info.outputPath('pdf.png') })
  for (const target of [75, 100, 150]) {
    if (target === 100) await page.getByTitle('Сбросить масштаб').click()
    for (let i = 0; i < (target === 75 ? 3 : target === 150 ? 5 : 0); i++)
      await page.getByLabel(target === 75 ? 'Уменьшить масштаб' : 'Увеличить масштаб').click()
    await expect(page.getByTitle('Сбросить масштаб')).toHaveText(target + '%')
    const tags = page.locator('[data-page] [data-cue]')
    for (const [index, ratio] of positions) {
      const tag = tags.nth(positions.findIndex((p) => p[0] === index && p[1] === ratio))
      await tag.scrollIntoViewIfNeeded()
      const where = await tag.evaluate((el) => {
        const rect = el.parentElement!.getBoundingClientRect()
        const page = el.closest('[data-page]')!.getBoundingClientRect()
        return (rect.y - page.y) / (page.height - rect.height)
      })
      expect(Math.abs(where - ratio)).toBeLessThan(0.001)
    }
  }
  await expect.poll(() => page.locator('[data-page] canvas[width="0"]').count()).toBeGreaterThan(20)
  expect(errors).toEqual([])
})
test('DOCX image aspect ratio, unsupported typography, reversible indent and darkness', async ({
  page,
}) => {
  const { Document, Packer, TextRun, Paragraph, ImageRun } = await import('docx')
  const { unzipSync, strFromU8 } = await import('fflate')
  await page.goto('/')
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 100
    return canvas.toDataURL().split(',')[1]
  })
  const file = await Packer.toBuffer(
    new Document({
      sections: [
        {
          children: [
            new Paragraph({
              indent: { left: 720 },
              children: [
                new TextRun({ text: 'Ведущий', font: 'Times New Roman', size: 36, color: '202123' }),
                new TextRun({ text: '2', superScript: true }),
              ],
            }),
            new Paragraph({
              children: [
                new ImageRun({
                  type: 'png',
                  data: Buffer.from(data, 'base64'),
                  transformation: { width: 160, height: 40 },
                }),
              ],
            }),
          ],
        },
      ],
    }),
  )
  await page
    .getByLabel('Документ для импорта')
    .setInputFiles({ name: 'test.docx', mimeType: 'application/octet-stream', buffer: file })
  await expect(page.locator('[role=status]')).toContainText('индексы')
  const word = page.locator('.ProseMirror span').filter({ hasText: 'Ведущий' }).first()
  await word.click()
  await expect(page.getByLabel('Шрифт', { exact: true })).toHaveValue('Times New Roman')
  await expect(page.getByLabel('Размер шрифта')).toHaveValue('24')
  for (const verb of ['Увеличить', 'Уменьшить']) await page.getByLabel(verb + ' отступ').click()
  await expect(page.locator('.ProseMirror p').first()).toHaveCSS('margin-left', '48px')
  await page.getByLabel('Сменить тему').click()
  await expect(word).not.toHaveCSS('color', 'rgb(32, 33, 35)')
  await page.getByRole('button', { name: 'Файл', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Экспорт документа' }).hover()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Без меток' }).click()
  const { readFile } = await import('node:fs/promises')
  const xml = strFromU8(unzipSync(await readFile(await (await download).path()))['word/document.xml'])
  expect(xml).toContain('wp:extent cx="1524000" cy="381000"')
  expect(xml).toContain('w:left="720"')
  expect(xml).toContain('202123')
})
