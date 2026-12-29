import { chromium, expect } from '@playwright/test'
import { serve } from './site.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const sample = await readFile(process.argv[2])
const site = await serve()
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--mute-audio', '--no-proxy-server'],
})
try {
  const page = await browser.newPage()
  const external = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(site.url)) external.push(r.url())
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(site.url)
  await page
    .getByLabel('Документ для импорта')
    .setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: sample })
  const sheets = page.locator('[data-page]')
  await expect(sheets).toHaveCount(4, { timeout: 30000 })
  const measured = []
  for (const zoom of [100, 75, 150]) {
    if (zoom === 75) for (let i = 0; i < 3; i++) await page.getByLabel('Уменьшить масштаб').click()
    if (zoom === 150) {
      await page.getByTitle('Сбросить масштаб').click()
      for (let i = 0; i < 5; i++) await page.getByLabel('Увеличить масштаб').click()
    }
    for (const [index, fraction] of [
      [0, 0],
      [0, 0.5],
      [0, 0.99],
      [1, 0],
      [2, 0],
      [3, 0],
    ]) {
      const tiles = sheets.nth(index).locator('canvas')
      const tile = tiles.nth(Math.floor((await tiles.count()) * fraction))
      await tile.scrollIntoViewIfNeeded()
      await expect
        .poll(
          () =>
            tile.evaluate((el) => {
              if (!el.width) return false
              const data = el.getContext('2d').getImageData(0, 0, el.width, el.height).data
              for (let i = 0; i < data.length; i += 16)
                if (data[i] < 210 && data[i + 3] > 100) return true
              return false
            }),
          { timeout: 8000 },
        )
        .toBeTruthy()
      measured.push([index + 1, fraction, zoom])
    }
  }
  console.log(
    'Local PDF verified',
    measured.length,
    'first sheet',
    await sheets.first().evaluate((el) => [el.offsetWidth, el.offsetHeight]),
    'errors',
    errors.length,
    'external',
    external.length,
  )
  assert.equal(errors.length, 0)
  assert.equal(external.length, 0)
} finally {
  await browser.close()
  await site.close()
}
