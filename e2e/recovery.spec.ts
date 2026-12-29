import { test, expect } from '@playwright/test'
import { fixtures } from '../lab/fixtures.mjs'
import { writeFile } from 'node:fs/promises'
test('cold recovery offers latest local text, tag, audio bytes and settings in silence', async ({
  page,
  context,
}, info) => {
  const parent = info.outputPath('input')
  await fixtures(parent)
  await page.goto('/')
  await page.locator('.ProseMirror').click()
  await page.keyboard.insertText('Несохранённый текст')
  await page.locator('aside input[type=file]').setInputFiles(parent + '/long.wav')
  await page.locator('[data-track]>span').first().press('Enter')
  const tag = page.locator('[data-cue]')
  await page.getByRole('button', { name: 'Цвет long.wav' }).click()
  await page.getByText('Другой цвет…').click()
  await page
    .getByRole('slider')
    .first()
    .click({ position: { x: 44, y: 45 } })
  await page.getByText('Применить цвет').click()
  const custom = await page.locator('button[aria-label^="Цвет #"]').first().getAttribute('title')
  await page.keyboard.press('Escape')
  await tag.click()
  await expect(tag).toHaveAttribute('data-active', 'true')
  await page.getByRole('button', { name: 'Сменить тему' }).click()
  await expect(page.getByText('Черновик сохранён', { exact: true })).toBeVisible()
  const dark = await page.locator('html').getAttribute('data-theme')
  await page.waitForTimeout(300)
  await page.close()
  await writeFile(parent + '/long.wav', 'gone')
  const fresh = await context.newPage()
  await fresh.goto('/')
  await fresh.getByRole('button', { name: 'Восстановить' }).click()
  await expect(fresh.locator('html')).toHaveAttribute('data-theme', dark!)
  await expect(fresh.locator('.ProseMirror')).toContainText('Несохранённый текст')
  await expect(fresh.getByText('Готово 1 из 1')).toBeVisible()
  await expect(fresh.locator('footer')).toContainText('Играет 0')
  await fresh.getByRole('button', { name: 'Цвет long.wav' }).click()
  await expect(fresh.locator('button[aria-label^="Цвет #"]').first()).toHaveAttribute('title', custom!)
  await expect(fresh.getByRole('button', { name: 'Сброс', exact: true })).toBeEnabled()
  await fresh.keyboard.press('Escape')
  await fresh.locator('[data-cue]').click()
  await expect(fresh.locator('footer')).toContainText('Играет 1')
  await fresh.keyboard.press('Escape')
  await fresh.close()
})
test('failed local storage reports risk and keeps manual save enabled', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'drafts') throw new DOMException('full', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await page.goto('/')
  await page.locator('.ProseMirror').fill('Важный текст')
  await expect(page.getByText('Черновик не сохранён', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Файл', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Сохранить' }).first()).toBeEnabled()
})
