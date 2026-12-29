import { chromium, expect } from '@playwright/test'
import { serve } from './site.mjs'
import { fixtures } from './fixtures.mjs'
import { mkdtemp } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const base = await mkdtemp(path.resolve('.cache/update-'))
await fixtures(base)
const site = await serve()
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--mute-audio', '--no-proxy-server'],
})
const context = await browser.newContext()
const page = await context.newPage()
try {
  await page.goto(site.url)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.getByLabel('Документ для импорта').setInputFiles(base + '/sample.docx')
  await expect(page.locator('.ProseMirror mark')).toHaveText('Начало', { timeout: 30000 })
  await context.setOffline(false)
  await page.locator('.ProseMirror').fill('Ценный текст')
  await page.locator('aside input[type=file]').setInputFiles(base + '/long.wav')
  await expect(page.getByText('Готово 1 из 1')).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'Воспроизвести long.wav' }).click()
  await page.getByRole('button', { name: 'Эфир', exact: true }).click()
  await page.getByText('В эфир').click()
  const other = await page.context().newPage()
  await other.goto(site.url)
  await other.locator('.ProseMirror').fill('Правка в другом окне')
  let navigations = 0
  page.on('framenavigated', () => navigations++)
  await context.setOffline(true)
  await page.waitForFunction(() => !navigator.onLine)
  site.update()
  await context.setOffline(false)
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).waiting)
  const apply = page.getByRole('button', { name: 'Обновить', exact: true })
  await expect(apply).toHaveCount(0)
  await expect(page.locator('footer')).toContainText('Играет 1')
  await page.keyboard.press('Escape')
  await expect(apply).toHaveCount(0)
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Доступно обновление' })).toBeVisible()
  await expect(apply).toBeDisabled()
  await expect(page.locator('.ProseMirror')).toHaveText('Ценный текст')
  assert.equal(navigations, 0)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Page.enable')
  await cdp.send('Page.setInterceptFileChooserDialog', { enabled: true, mode: 'handle' })
  cdp.once('Page.fileChooserOpened', (e) =>
    cdp.send('Page.handleFileChooser', { requestId: e.requestId, action: 'accept', paths: [base] }),
  )
  page.on('dialog', (d) => d.accept())
  await page.keyboard.press('Control+s')
  {
    await page.getByLabel('Название папки проекта').fill('Зал')
    await page.getByRole('button', { name: 'Выбрать папку' }).click()
  }
  await expect(apply).toBeEnabled({ timeout: 30000 })
  await apply.click()
  await expect(page.getByText(/Закройте другие окна/)).toBeVisible()
  assert.equal(navigations, 0)
  await page.context().setOffline(true)
  await other.getByLabel('Документ для импорта').setInputFiles({
    name: 'сцена.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Офлайн во втором окне'),
  })
  await expect(other.locator('.ProseMirror')).toHaveText('Офлайн во втором окне', { timeout: 20000 })
  await other.close()
  await page.context().setOffline(false)
  await apply.click()
  await expect.poll(() => navigations, { timeout: 20000 }).toBe(1)
  await page.waitForLoadState('domcontentloaded')
  await page.getByRole('button', { name: 'Файл', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Недавние проекты' }).hover()
  await page.getByRole('menuitem', { name: /Зал/ }).click()
  await expect(page.locator('.ProseMirror')).toHaveText('Ценный текст', { timeout: 15000 })
  await expect(page.locator('footer')).toContainText('Играет 0')
  await expect(page).toHaveTitle(/Версия 1/)
  site.update()
  await context.setOffline(true)
  await page.waitForFunction(() => !navigator.onLine)
  await context.setOffline(false)
  await expect(apply).toBeEnabled({ timeout: 30000 })
  await page.screenshot({ path: base + '/update.png' })
  await page.getByRole('button', { name: 'Не сейчас' }).click()
  await expect(apply).toHaveCount(0)
  await page.getByRole('button', { name: 'Файл', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Обновить приложение' })).toBeVisible()
  await page.screenshot({ path: base + '/file.png' })
  await page.close()
  await context.setOffline(true)
  const reopened = await context.newPage()
  await reopened.goto(site.url)
  await expect(reopened).toHaveTitle(/Версия 1/)
  await reopened.getByRole('button', { name: 'Файл', exact: true }).click()
  const item = reopened.getByRole('menuitem', { name: 'Обновить приложение' })
  await expect(item).toBeVisible({ timeout: 30000 })
  await expect(reopened.getByRole('dialog')).toHaveCount(0)
  await item.click()
  await expect(reopened).toHaveTitle(/Версия 2/, { timeout: 30000 })
  await expect(reopened.locator('.ProseMirror')).toBeVisible()
  // A newer deployment should supersede a deferred update in a running window.
  const prompt = reopened.getByRole('dialog', { name: 'Доступно обновление' })
  await reopened.waitForFunction(() => !!navigator.serviceWorker.controller)
  site.update()
  await context.setOffline(false)
  await expect(prompt).toBeVisible({ timeout: 30000 })
  await prompt.getByText('Не сейчас').click()
  await expect(prompt).toHaveCount(0)
  await context.setOffline(true)
  await reopened.waitForFunction(() => !navigator.onLine)
  site.update()
  await context.setOffline(false)
  await expect(prompt).toBeVisible({ timeout: 30000 })
  await prompt.getByRole('button', { name: 'Обновить', exact: true }).click()
  await expect(reopened).toHaveTitle(/Версия 4/, { timeout: 30000 })
  await expect(reopened.locator('.ProseMirror')).toBeVisible()
  console.log('The fourth release superseded the deferred third release.')
  console.log('Automatic reconnect and manual update passed', base)
  console.log('Two windows, dismissal across offline restart and second explicit upgrade passed.')
  console.log(
    'Update passed. No auto reload in show, during playback or dirty. One explicit reload. Recent project silent.',
  )
} finally {
  await browser.close()
  await site.close()
}
