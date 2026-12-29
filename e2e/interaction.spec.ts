import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { fixtures } from '../lab/fixtures.mjs'

test('track details jump flashes only the chosen cue and replacement opens a picker', async ({
  page,
}, info) => {
  const dir = info.outputPath('sounds')
  await fixtures(dir)
  await page.goto('/')
  await page.locator('aside input[type=file]').setInputFiles([dir + '/long.wav', dir + '/short.wav'])
  await expect(page.getByText('Готово 2 из 2')).toBeVisible()
  const row = page.locator('[data-track]').filter({ hasText: 'long.wav' })
  const cell = row.locator(':scope > span').first()
  for (let i = 0; i < 2; i++) await cell.press('Enter')
  const tags = page.locator('[data-cue]')
  await expect(tags).toHaveCount(2)
  await cell.click({ button: 'right' })
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Проверить снова')).toHaveCount(0)
  await expect(dialog.getByText('Перейти к тегу')).toHaveCSS('user-select', 'none')
  await dialog.getByRole('button', { name: '2', exact: true }).click()
  const tag = tags.nth(1)
  await expect(tag).toBeFocused()
  const iterations = await tag.evaluate((el) => {
    const animation = el.getAnimations().find((a) => a.id === 'reveal-cue')!
    animation.pause()
    animation.currentTime = Number(animation.effect!.getTiming().duration) / 2
    return animation.effect!.getTiming().iterations
  })
  expect(iterations).toBe(3)
  await expect(tag).toHaveCSS('outline-style', 'solid')
  await expect(tags.first()).toHaveCSS('outline-style', 'none')
  await expect(tag).toHaveAttribute('data-active', 'false')
  await tag.evaluate((el) =>
    el
      .getAnimations()
      .find((a) => a.id === 'reveal-cue')!
      .finish(),
  )
  await expect(tag).toHaveCSS('outline-style', 'none')
  await cell.click({ button: 'right' })
  const replace = dialog.getByRole('button', { name: 'Заменить файл…' })
  await replace.hover()
  await expect(replace).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const chooser = page.waitForEvent('filechooser')
  await replace.click()
  await (await chooser).setFiles(dir + '/short.wav')
  await expect(dialog).toHaveCount(0)
  await expect(row).toHaveCount(0)
  await expect(tags).toHaveCount(2)
  await page.getByLabel('Выбрать все записи').check()
  await page.getByRole('button', { name: 'Удалить записи' }).click()
  await expect(dialog).toContainText('записи (2)')
  await dialog.getByText('Отмена').click()
  await expect(page.locator('[data-track]')).toHaveCount(2)
})

test('pointer focus, keyboard toggle, width and portable save without native dialogs', async ({
  page,
}, info) => {
  const dir = info.outputPath('sounds')
  await fixtures(dir)
  await page.addInitScript(() => {
    window.prompt = () => {
      throw Error('unsupported prompt')
    }
    Object.defineProperty(window, 'showDirectoryPicker', { value: undefined })
  })
  await page.goto('/')
  const file = page.getByRole('button', { name: 'Файл', exact: true })
  await file.click()
  await page.getByRole('menuitem', { name: 'Новый проект' }).click()
  await expect(file).toBeFocused()
  await expect(file).toHaveCSS('outline-style', 'none')
  await expect(page.locator('button[aria-label="Плееры"] + button[aria-label="Фонотека"]')).toHaveCount(
    1,
  )
  await page.locator('aside input[type=file]').setInputFiles(dir + '/long.wav')
  await page.getByText('Готово 1 из 1').waitFor()
  await page.locator('[data-track]>span').first().press('Enter')
  const tag = page.locator('[data-cue]')
  await tag.getByText('long.wav').click()
  await expect(tag).toHaveAttribute('data-active', 'true')
  await expect(tag).toHaveCSS('outline-style', 'none')
  await expect.poll(() => tag.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none')
  await tag.getByText('long.wav').click()
  await expect(tag).toHaveAttribute('data-active', 'false')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(tag).toHaveCSS('outline-style', 'solid')
  for (const key of ['Space', 'Enter']) {
    await page.keyboard.press(key)
    await expect(tag).toHaveAttribute('data-active', 'true')
    await page.keyboard.press(key)
    await expect(tag).toHaveAttribute('data-active', 'false')
  }
  await tag.click({ modifiers: ['Control'] })
  const drag = async (dx: number) => {
    const box = (await tag.locator('[data-side=right]').boundingBox())!
    await page.mouse.move(box.x + 4, box.y + 7)
    await page.mouse.down()
    await page.mouse.move(box.x + 4 + dx, box.y + 7, { steps: 4 })
    await page.mouse.up()
  }
  const initial = (await tag.boundingBox())!
  await drag(120)
  await drag(-60)
  const resized = (await tag.boundingBox())!
  expect(Math.abs(resized.width - initial.width - 60)).toBeLessThan(2)
  expect(resized.height).toEqual(initial.height)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await tag.boundingBox())!.width).toBeGreaterThan(resized.width + 55)
  await page.keyboard.press('Control+y')
  await expect.poll(async () => (await tag.boundingBox())!.width).toBe(resized.width)
  await file.click()
  await page.getByRole('menuitem', { name: /Сохранить как/ }).click()
  const input = page.getByLabel('Название папки проекта')
  await expect(input).toBeFocused()
  await input.fill(' ')
  await expect(page.getByRole('button', { name: 'Скачать ZIP' })).toBeDisabled()
  await page.getByRole('button', { name: 'Отмена', exact: true }).click()
  await page.keyboard.press('Control+s')
  await input.fill('Зал')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать ZIP' }).click()
  const archive = unzipSync(await readFile(await (await downloading).path()))
  expect(archive['Зал/Зал.docx']).toBeDefined()
  expect(archive['Зал/.scenario/project.json']).toBeDefined()
  expect(strFromU8(archive['Зал/.scenario/document.json'])).toContain('"width": ' + resized.width)
  expect(Buffer.from(archive['Зал/Music/long.wav']).equals(await readFile(dir + '/long.wav'))).toBe(true)
  await tag.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Ширина по названию' }).click()
  await expect(tag).not.toHaveAttribute('data-width')
  await page.getByRole('button', { name: 'Эфир' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Проверено записей — 1')
  await expect(dialog).toContainText('Изменения ещё не записаны на диск')
  await dialog.getByText('Проверить снова').click()
  await expect(dialog.getByText('В эфир')).toBeEnabled()
  await dialog.getByText('В эфир').click()
  await tag.click()
  await expect(tag).toHaveAttribute('data-active', 'true')
  await tag.locator('small').click()
  await expect(tag).toHaveAttribute('data-active', 'false')
})
