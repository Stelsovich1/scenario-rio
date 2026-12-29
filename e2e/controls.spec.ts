import { expect, test } from '@playwright/test'
import { fixtures } from '../lab/fixtures.mjs'

test('Enter starts a paragraph after a final dragged cue, with or without trailing text', async ({
  page,
}, info) => {
  const dir = info.outputPath('sounds')
  await fixtures(dir)
  await page.goto('/')
  const doc = page.locator('.ProseMirror')
  await doc.fill('Начало')
  await page.locator('aside input[type=file]').setInputFiles(dir + '/long.wav')
  const row = page.locator('[data-track]')
  const cell = row.locator(':scope>span').first()
  const start = (await cell.boundingBox())!
  const p = (await doc.locator('p').boundingBox())!
  await page.mouse.move(start.x + 6, start.y + 6)
  await page.mouse.down()
  await page.mouse.move(p.x + 55, p.y + 95, { steps: 7 })
  await page.mouse.up()
  const cue = doc.locator('[data-row] [data-cue]')
  await expect(cue).toHaveCount(1)
  const tag = (await cue.boundingBox())!
  await page.mouse.click(tag.x + tag.width + 24, tag.y + tag.height / 2)
  await page.keyboard.press('Enter')
  await expect(doc.locator(':scope > p:last-child')).toHaveCount(1)
  await page.keyboard.press('Backspace')
  await expect(doc.locator(':scope > [data-row]:last-child')).toHaveCount(1)
  await page.keyboard.insertText(' а')
  await expect(doc.locator('[data-row]')).toContainText(' а')
  await page.mouse.click(tag.x + tag.width + 65, tag.y + tag.height + 18)
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Дальше')
  await expect(doc.locator(':scope > p:last-child')).toHaveText('Дальше')
  await expect(cue).toHaveAttribute('data-active', 'false')
  await expect(doc.locator('[data-row]')).toContainText(' а')
  for (const theme of ['light', 'dark']) {
    if ((await page.locator('html').getAttribute('data-theme')) !== theme)
      await page.getByLabel('Сменить тему').click()
    await cell.hover()
    await row.screenshot({ path: info.outputPath(theme + '-hover.png') })
    const bg = await row.evaluate((el) => getComputedStyle(el).backgroundColor)
    for (const pinned of [row.locator('input'), row.locator('button').first()]) {
      expect(await pinned.evaluate((el) => getComputedStyle(el).boxShadow)).toContain(bg)
    }
  }
})

test('sort library columns without changing selection, playing track or cue order', async ({
  page,
}, info) => {
  const dir = info.outputPath('sounds')
  await fixtures(dir)
  await page.goto('/')
  const files = page.locator('aside input[type=file]')
  const rows = page.locator('[data-track]')
  for (const [i, filename] of ['short.wav', 'long.wav'].entries()) {
    await files.setInputFiles(dir + '/' + filename)
    await expect(rows).toHaveCount(i + 1)
    const cells = rows.nth(i).locator(':scope > span')
    await cells.nth(1).press('F2')
    const input = page.getByLabel('Имя тега', { exact: true })
    await input.fill(i === 0 ? 'Сцена 10' : 'Сцена 2')
    await input.press('Enter')
    await cells.first().press('Enter')
  }
  const tags = page.locator('[data-cue]')
  await expect(tags).toHaveCount(2)
  const order = await tags.allTextContents()
  await rows.first().getByRole('checkbox').check()
  await tags.filter({ hasText: 'Сцена 2' }).click()
  const names = rows.locator(':scope > span:nth-child(3)')
  const initial = ['short.wav', 'long.wav']
  for (const [name, reverse] of [
    ['Файл', true],
    ['Тег', true],
    ['Цвет', false],
    ['Время', false],
    ['Добавлено', false],
  ] as const) {
    const header = page.getByRole('button', { name: 'Сортировка · ' + name, exact: true })
    const asc = reverse ? [...initial].reverse() : initial
    await header.click()
    await expect(header).toHaveAttribute('data-sort', 'asc')
    await expect(names).toHaveText(asc)
    await header.click()
    await expect(header).toHaveAttribute('data-sort', 'desc')
    await expect(names).toHaveText([...asc].reverse())
    await expect(rows.filter({ hasText: 'short.wav' }).getByRole('checkbox')).toBeChecked()
    await expect(rows.filter({ hasText: 'long.wav' })).toHaveAttribute('data-active', 'true')
    await header.click()
    await expect(header).not.toHaveAttribute('data-sort')
    await expect(names).toHaveText(initial)
  }
  await page.keyboard.press('Escape')
  await expect(tags).toHaveText(order)
})

test('cue switches, badge anchoring, icon size and animated light in both directions', async ({
  page,
}, info) => {
  const dir = info.outputPath('sounds')
  await fixtures(dir)
  await page.setViewportSize({ width: 1360, height: 800 })
  await page.goto('/')
  await page.locator('aside input[type=file]').setInputFiles(dir + '/long.wav')
  await page.getByText('Готово 1 из 1').waitFor()
  await page.locator('[data-track]>span').first().press('Enter')
  const cue = page.locator('[data-cue]')
  await cue.click({ button: 'right' })
  const menu = page.getByRole('menu')
  await expect(menu.locator(':scope > *').first()).toContainText('Размер')
  for (const name of ['Играть по кругу', 'Играть в фоне']) {
    const toggle = menu.getByRole('menuitemcheckbox', { name })
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await expect(toggle.locator('span[aria-hidden=true]')).toHaveCSS('width', '28px')
  }
  await menu.screenshot({ path: info.outputPath('tag-menu.png') })
  await page.keyboard.press('Escape')
  await cue.click()
  await expect(cue).toHaveAttribute('data-playing', 'true')
  const glow = () =>
    cue.evaluate((el) => {
      const style = getComputedStyle(el, '::before')
      return [style.animationDirection, style.animationDuration, style.animationIterationCount]
    })
  expect(await glow()).toEqual(['alternate', '4s', 'infinite'])
  const stop = cue.locator(':scope > span > svg').first()
  const square = (await stop.boundingBox())!
  const ring = (await stop.locator('..').boundingBox())!
  expect(square.width / ring.width).toBeLessThan(0.45)
  expect(Math.abs(square.x + square.width / 2 - ring.x - ring.width / 2)).toBeLessThan(1)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect((await glow())[1]).toBe('0s')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.keyboard.press('Escape')
  await expect(cue).toHaveAttribute('data-playing', 'false')
  expect((await glow())[1]).toBe('0s')
  const check = async () => {
    const tag = (await cue.boundingBox())!
    const badges = cue.locator(':scope > svg')
    await expect(badges).toHaveCount(2)
    for (const [i, badge] of (await badges.all()).entries()) {
      const b = (await badge.boundingBox())!
      expect(Math.abs(b.y + b.height / 2 - tag.y)).toBeLessThan(3)
      const edge = i ? tag.x + tag.width - b.x - b.width / 2 : b.x + b.width / 2 - tag.x
      expect(edge).toBeGreaterThanOrEqual(0)
      expect(edge).toBeLessThan(1.15 * b.width)
    }
    const icon = cue.locator(':scope > span > svg').first()
    const shape = (await icon.boundingBox())!
    const circle = (await icon.locator('..').boundingBox())!
    expect(shape.width / circle.width).toBeLessThan(0.51)
    expect(Math.abs(circle.y + circle.height / 2 - shape.y - shape.height / 2)).toBeLessThan(1)
  }
  for (const [action, count, zoom, steps] of [
    ['Уменьшить', 4, '50%', 6],
    ['Увеличить', 22, '250%', 15],
  ] as const) {
    await cue.click({ button: 'right' })
    const step = menu.getByRole('menuitem', { name: action + ' тег' })
    await step.focus()
    for (let i = 0; i < count; i++) await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    const scale = page.getByLabel(action + ' масштаб')
    for (let i = 0; i < steps; i++) await scale.click()
    await expect(page.getByTitle('Сбросить масштаб')).toHaveText(zoom)
    await check()
    await cue.click({ modifiers: ['Control'] })
    await check()
    await page.screenshot({ path: info.outputPath('badges-' + zoom + '.png') })
    await page.getByTitle('Сбросить масштаб').click()
  }
  await page.locator('[data-track]>span').first().press('Enter')
  const group = page.locator('[data-cue]')
  await expect(group).toHaveCount(2)
  for (const tag of await group.all()) {
    if ((await tag.getAttribute('data-selected')) !== 'true') await tag.click({ modifiers: ['Control'] })
  }
  await group.locator(':scope > svg').first().locator('..').click({ button: 'right' })
  const loop = menu.getByRole('menuitemcheckbox', { name: 'Играть по кругу' })
  await expect(loop).toHaveAttribute('aria-checked', 'mixed')
  await loop.click()
  await expect(loop).toHaveAttribute('aria-checked', 'true')
  await loop.click()
  await expect(loop).toHaveAttribute('aria-checked', 'false')
  const mix = menu.getByRole('menuitemcheckbox', { name: 'Играть в фоне' })
  await expect(mix).toHaveAttribute('aria-checked', 'mixed')
  await expect(group.locator(':scope > svg')).toHaveCount(1)
  await mix.click()
  await expect(mix).toHaveAttribute('aria-checked', 'true')
  await expect(group.locator(':scope > svg')).toHaveCount(2)
  await page.keyboard.press('Escape')
  for (const tag of await group.all()) {
    await expect(tag).toHaveAttribute('aria-label', 'long.wav, в фоне')
  }
})
