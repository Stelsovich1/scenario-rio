import { chromium, expect } from '@playwright/test'
import { serve } from './site.mjs'
import { fixtures } from './fixtures.mjs'
import { readFile, mkdir } from 'node:fs/promises'
const out = '.cache/visual'
await mkdir(out, { recursive: true })
await fixtures(out)
const site = await serve()
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--mute-audio', '--no-proxy-server'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 800 } })
  const shot = async (name) => {
    await page.waitForTimeout(160)
    await page.screenshot({ path: out + '/' + name + '.png' })
  }
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(site.url)
  await page.locator('.ProseMirror').waitFor()
  await page.evaluate(() =>
    navigator.serviceWorker.ready.then(() => document.fonts.ready).then(() => true),
  )
  await shot('blank')
  await page
    .locator('.ProseMirror')
    .fill(
      'Ночной вокзал\nВедущая. Наш поезд прибывает на третий путь.\nСвет в зале медленно гаснет.\nЗа кулисами слышны шаги.\nПроводник. Добро пожаловать!',
    )
  const names = [
    'Отправление.wav',
    'Объявление о прибытии поезда дальнего следования на третий путь.wav',
  ]
  const files = await Promise.all(
    names.map(async (name, i) => ({
      name,
      mimeType: 'audio/wav',
      buffer: await readFile(out + (i ? '/long.wav' : '/short.wav')),
    })),
  )
  const input = page.locator('aside input[type=file]')
  await input.setInputFiles(files)
  await page.getByText('Готово 2 из 2').waitFor()
  for (const [i, name] of names.entries()) {
    const row = page.locator('[data-track]').filter({ hasText: name }).locator(':scope>span').first()
    const r = await row.boundingBox(),
      p = await page
        .locator('.ProseMirror p')
        .nth(i * 2 + 1)
        .boundingBox()
    await page.mouse.move(r.x + 10, r.y + 8)
    await page.mouse.down()
    await page.mouse.move(210, p.y + 4, { steps: 5 })
    if (i === 0) await shot('ghost')
    await page.mouse.up()
  }
  const tags = page.locator('[data-cue]')
  await expect(tags).toHaveCount(2)
  for (const i of [0, 1]) await tags.nth(i).click({ modifiers: ['Control'] })
  await button('По кругу').click()
  await button('Играть в фоне').click()
  await shot('group')
  await button('Готово').click()
  await tags.first().click({ button: 'right' })
  await shot('menu')
  await page.keyboard.press('Escape')
  await tags.first().click()
  await tags.last().click()
  await page.keyboard.press('Alt+ArrowRight')
  await shot('active')
  await button('Сменить тему').click()
  await page.keyboard.press('Alt+ArrowRight')
  await shot('dark')
  await page.setViewportSize({ width: 820, height: 580 })
  await shot('narrow')
  await page.keyboard.press('F8')
  await shot('fade')
  await page.keyboard.press('Escape')
  await button('Файл').click()
  await shot('file')
  await page.keyboard.press('Escape')
  await input.setInputFiles({
    name: 'Ошибка.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from([1, 2, 3]),
  })
  await page.getByRole('alert').waitFor()
  await shot('error')
  await page.getByRole('alert').getByText('Закрыть').click()
  await button('Эфир').click()
  await page.waitForTimeout(400)
  await shot('check')
  await page.keyboard.press('Escape')
  await button('Сменить тему').click()
  await page.setViewportSize({ width: 1360, height: 800 })
  page.on('dialog', (d) => d.accept())
  await page.getByLabel('Документ для импорта').setInputFiles(out + '/long.pdf')
  await page.locator('[data-page] canvas').first().waitFor()
  await page.waitForTimeout(700)
  await shot('pdf')
} finally {
  await browser.close()
  await site.close()
}
