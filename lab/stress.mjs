import { chromium, expect } from '@playwright/test'
import { serve } from './site.mjs'
import { fixtures } from './fixtures.mjs'
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const base = await mkdtemp(path.resolve('.cache/stress-'))
console.log('Test', base)
await fixtures(base)
const site = await serve()
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--mute-audio', '--no-proxy-server'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 860 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const dir = path.join(base, 'multi')
await mkdir(dir)
const count = 200
const sample = await readFile(path.join(base, 'short.wav'))
const paths = []
for (let i = 0; i < count; i++) {
  const name = path.join(dir, 'Сцена ' + String(i + 1).padStart(3, '0') + '.wav')
  await writeFile(name, sample)
  paths.push(name)
}
const cdp = await page.context().newCDPSession(page)
await cdp.send('Page.enable')
await cdp.send('HeapProfiler.enable')
let destination = base
cdp.on('Page.fileChooserOpened', async (e) => {
  if (e.type === 'directory')
    await cdp.send('Page.handleFileChooser', {
      requestId: e.requestId,
      action: 'accept',
      paths: [destination],
    })
})
const measure = async () => {
  await page.waitForTimeout(1200)
  await cdp.send('HeapProfiler.collectGarbage')
  const heap = await cdp.send('Runtime.getHeapUsage')
  console.log(
    'heap MiB',
    Math.round(heap.usedSize / 1048576),
    Math.round(heap.backingStorageSize / 1048576),
    await cdp.send('Memory.getDOMCounters'),
  )
}
const action = async (label) => {
  await page.getByRole('button', { name: 'Файл', exact: true }).click()
  await page.getByRole('menuitem', { name: label }).click()
}
page.on('dialog', (d) => d.accept())
try {
  await page.goto(site.url)
  const script = Array.from(
    { length: 850 },
    (_, i) => 'Сцена ' + (i + 1) + '. Ведущий объявляет номер. Пауза на аплодисменты.',
  ).join('\n')
  await page
    .getByLabel('Документ для импорта')
    .setInputFiles({ name: 'Программа.txt', mimeType: 'text/plain', buffer: Buffer.from(script) })
  await expect(page.locator('.ProseMirror p')).toHaveCount(850, { timeout: 30000 })
  const start = Date.now()
  await page.locator('aside input[type=file]').setInputFiles(paths)
  const ready = page.getByText('Готово 200 из 200')
  await expect(ready).toBeVisible({ timeout: 180000 })
  console.log('200 tracks ready, ms', Date.now() - start)
  await cdp.send('Page.setInterceptFileChooserDialog', { enabled: true, mode: 'handle' })
  await page.locator('.ProseMirror p').first().click()
  await page.keyboard.press('Home')
  const rows = page.locator('[data-track]')
  for (let i = 0; i < 120; i++) {
    await rows.nth(i).locator(':scope>span').first().press('Enter')
    if (i % 10 === 9) await page.keyboard.press('Alt+ArrowRight')
  }
  const tags = page.locator('article [data-cue]')
  await expect(tags).toHaveCount(120)
  console.log('120 tags inserted', Date.now() - start)
  await page.keyboard.press('Control+s')
  {
    await page.getByLabel('Название папки проекта').fill('Шоу')
    await page.getByRole('button', { name: 'Выбрать папку' }).click()
  }
  await expect(page.getByText('Проект записан на диск · Шоу')).toBeVisible({ timeout: 120000 })
  await measure()
  destination = path.join(base, 'Шоу')
  for (let i = 0; i < 4; i++) {
    await action('Новый проект')
    await expect(rows).toHaveCount(0)
    await measure()
    await action('Открыть')
    await expect(ready).toBeVisible({ timeout: 120000 })
    await expect(tags).toHaveCount(120)
    await expect(page.locator('footer')).toContainText('Играет 0')
    for (const which of [70, 39, 5, 19, 3, 18, 88]) await tags.nth(which).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('footer')).toContainText('Играет 0')
    await measure()
  }
  await page.getByLabel('Выбрать все записи').check()
  await page.getByRole('button', { name: 'Удалить записи' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click()
  await expect(rows).toHaveCount(0)
  await expect(tags).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(ready).toBeVisible({ timeout: 120000 })
  await expect(tags).toHaveCount(120)
  assert.deepEqual(errors, [])
  console.log('bulk delete, undo and silence passed')
} finally {
  await browser.close()
  await site.close()
}
