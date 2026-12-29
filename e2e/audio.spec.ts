import { test, expect, type Page } from '@playwright/test'
import { fixtures } from '../lab/fixtures.mjs'

declare global {
  interface Window {
    meter?: AnalyserNode
    timing?: number
    first?: number
  }
}
async function installMeter(page: Page) {
  await page.addInitScript(() => {
    const Base = AudioContext
    window.AudioContext = class extends Base {
      constructor(options?: AudioContextOptions) {
        super(options)
        const meter = this.createAnalyser()
        meter.fftSize = 2048
        window.meter = meter
        const create = this.createGain.bind(this)
        let first = true
        this.createGain = () => {
          const gain = create()
          if (first) {
            gain.connect(meter)
            first = false
          }
          return gain
        }
      }
    }
    document.addEventListener(
      'pointerup',
      () => {
        const meter = window.meter
        if (!meter) return
        window.timing = performance.now()
        window.first = undefined
        const samples = new Float32Array(meter.fftSize)
        const probe = () => {
          meter.getFloatTimeDomainData(samples)
          if (samples.some((v) => Math.abs(v) > 0.001)) window.first = performance.now() - window.timing!
          else if (performance.now() - window.timing! < 1000) setTimeout(probe, 2)
        }
        probe()
      },
      true,
    )
  })
}
const signal = (page: Page) =>
  page.evaluate(() => {
    const meter = window.meter
    if (!meter) return [0, 0]
    const data = new Float32Array(meter.fftSize)
    meter.getFloatTimeDomainData(data)
    return [375, 750].map((freq) => {
      let real = 0,
        imag = 0
      for (let i = 0; i < data.length; i++) {
        const angle = (i * 2 * Math.PI * freq) / meter.context.sampleRate
        real += data[i] * Math.cos(angle)
        imag += data[i] * Math.sin(angle)
      }
      return (2 * Math.hypot(real, imag)) / data.length
    })
  })
async function expectAudio(page: Page, short: boolean, long: boolean) {
  await expect
    .poll(async () => (await signal(page)).map((x) => x > 0.002), { timeout: 4000 })
    .toEqual([short, long])
}
test('measured simultaneous audio, modes, master, fade cancellation, F8 and Esc', async ({
  page,
}, info) => {
  const dir = info.outputPath('files')
  await fixtures(dir)
  await installMeter(page)
  await page.goto('/')
  await page.locator('aside input[type=file]').setInputFiles([dir + '/short.wav', dir + '/long.wav'])
  await expect(page.getByText('Готово 2 из 2')).toBeVisible()
  const row = (name: string) => page.locator('[data-track]').filter({ hasText: name })
  for (const name of ['short.wav', 'long.wav']) {
    await row(name).locator(':scope>span').first().press('Enter')
  }
  const tag = (name: string) => page.locator('[data-cue]').filter({ hasText: name })
  const short = tag('short.wav'),
    long = tag('long.wav')
  await short.click({ modifiers: ['Control'] })
  await page.getByRole('button', { name: 'По кругу', exact: true }).click()
  await page.getByRole('button', { name: 'Готово', exact: true }).click()
  await long.click({ modifiers: ['Control'] })
  await page.getByRole('button', { name: 'Играть в фоне', exact: true }).click()
  await page.getByRole('button', { name: 'Готово', exact: true }).click()
  await short.click()
  await expectAudio(page, true, false)
  const shortMs = await page.evaluate(() => window.first)
  await long.click()
  await expectAudio(page, true, true)
  await page.keyboard.press('Alt+ArrowRight')
  await expectAudio(page, true, true)
  await page.waitForTimeout(1100)
  await expectAudio(page, true, true)
  const both = await signal(page)
  await page.screenshot({ path: info.outputPath('mix.png') })
  await page.getByLabel('Мастер-звук', { exact: true }).click()
  await expectAudio(page, false, false)
  await page.keyboard.press('NumpadAdd')
  await expectAudio(page, false, false)
  await page.getByLabel('Мастер-звук', { exact: true }).click()
  await expectAudio(page, true, true)
  const individual = page.getByRole('button', { name: 'Затухание дорожки' })
  await individual.first().click()
  await page.waitForTimeout(1050)
  const half = await signal(page)
  expect(half[0]).toBeLessThan(0.0067)
  expect(half[1]).toBeGreaterThan(0.007)
  await page.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(page.locator('[data-players]')).not.toContainText(/\d\.\d с/)
  await expect.poll(async () => (await signal(page))[0]).toBeGreaterThan(0.007)
  await page.getByRole('button', { name: 'Плееры' }).click()
  await page.waitForTimeout(2100)
  await page.keyboard.press('F8')
  await page.waitForTimeout(150)
  const secondFade = await signal(page)
  expect(secondFade[0] / secondFade[1]).toBeGreaterThan(0.84)
  expect(secondFade[0]).toBeGreaterThan(0.006)
  await page.waitForTimeout(650)
  await page.getByText('Вернуть звук').click()
  await expect.poll(async () => (await signal(page))[0]).toBeGreaterThan(0.007)
  await page.keyboard.press('F8')
  await page.waitForTimeout(1450)
  await page.keyboard.press('F8')
  await expect(page.locator('footer')).toContainText('Играет 0', { timeout: 2250 })
  await expectAudio(page, false, false)
  await long.click()
  await expectAudio(page, false, true)
  const longMs = await page.evaluate(() => window.first)
  await short.click()
  await expectAudio(page, true, false)
  await page.keyboard.press('F8')
  await page.keyboard.press('Escape')
  await expectAudio(page, false, false)
  await page.getByRole('button', { name: 'Эфир', exact: true }).click()
  await page.getByText('В эфир').click()
  await expect(page.locator('.ProseMirror')).toHaveAttribute('contenteditable', 'false')
  await expect(page.getByLabel('Добавить', { exact: true })).toBeDisabled()
  await short.click()
  await expectAudio(page, true, false)
  const box = (await long.boundingBox())!
  await page.mouse.move(box.x + 12, box.y + 12)
  await page.mouse.down()
  await page.mouse.move(box.x + 180, box.y + 110, { steps: 6 })
  await page.mouse.up()
  await expectAudio(page, true, false)
  await page.locator('[data-track]').filter({ hasText: 'short.wav' }).click({ button: 'right' })
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Проверить снова' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Заменить файл' })).toHaveCount(0)
  await expectAudio(page, true, false)
  await page.keyboard.press('Escape')
  await expectAudio(page, false, false)
  console.log('audio graph', JSON.stringify({ shortMs, longMs, both, half }))
})

test('F8 reaches silence without cutting a lagging context at full level', async ({ page }, info) => {
  const dir = info.outputPath('files')
  await fixtures(dir)
  await installMeter(page)
  await page.goto('/')
  await page.locator('aside input[type=file]').setInputFiles(dir + '/long.wav')
  await expect(page.getByText('Готово 1 из 1')).toBeVisible()
  await page.locator('[data-track]>span').first().press('Enter')
  await page.locator('[data-cue]').click()
  await expectAudio(page, false, true)
  await page.keyboard.press('F8')
  const result = await page.evaluate(async () => {
    const a = window.meter!,
      ctx = a.context as AudioContext
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const start = performance.now()
    await sleep(550)
    await ctx.suspend()
    await sleep(600)
    await ctx.resume()
    const data = new Float32Array(a.fftSize)
    await sleep(Math.max(0, 2800 - (performance.now() - start)))
    a.getFloatTimeDomainData(data)
    return { elapsed: performance.now() - start, peak: Math.max(...data) }
  })
  console.log('interrupted context before deadline', result)
  expect(result.peak).toBeLessThan(0.0017)
  await expect(page.locator('footer')).toContainText('Играет 0')
  await expectAudio(page, false, false)
})
