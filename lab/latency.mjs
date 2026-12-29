import { chromium, expect } from '@playwright/test'
import { serve } from './site.mjs'
import { fixtures } from './fixtures.mjs'
import { mkdtemp } from 'node:fs/promises'
const base = await mkdtemp('.cache/timing-')
await fixtures(base)
const site = await serve(process.env.TEST_DIST)
try {
  for (const channel of ['chrome', 'msedge']) {
    const browser = await chromium.launch({ channel, args: ['--mute-audio', '--no-proxy-server'] })
    try {
      const page = await browser.newPage({ viewport: { width: 1360, height: 800 } })
      await page.addInitScript(() => {
        const Parent = AudioContext
        window.AudioContext = class extends Parent {
          constructor(...args) {
            super(...args)
            const gain = this.createGain.bind(this)
            this.createGain = () => {
              const bus = gain()
              const meter = this.createAnalyser()
              meter.fftSize = 512
              bus.connect(meter)
              window.probe = meter
              this.createGain = gain
              return bus
            }
          }
        }
        document.addEventListener(
          'pointerup',
          (e) => {
            const tag = e.target.closest('[data-cue]')
            if (!tag) return
            const start = performance.now()
            const result = (window.last = { frames: 0 })
            const elapsed = () => performance.now() - start
            const frame = () => {
              if (tag.dataset.active === 'true' && !result.activeMs) result.activeMs = elapsed()
              result.frames++
              if (elapsed() < 500) requestAnimationFrame(frame)
              else result.fps = (1000 * (result.frames - 1)) / elapsed()
            }
            requestAnimationFrame(frame)
            const samples = new Float32Array(512)
            const check = () => {
              window.probe?.getFloatTimeDomainData(samples)
              if (samples.some((s) => Math.abs(s) > 0.001)) result.signalMs = elapsed()
              else if (elapsed() < 3000) setTimeout(check, 2)
            }
            check()
          },
          true,
        )
      })
      await page.goto(site.url)
      await page.locator('.ProseMirror').fill('Репетиция')
      const started = Date.now()
      await page
        .locator('aside input[type=file]')
        .setInputFiles([base + '/short.wav', base + '/long.wav'])
      await expect(page.getByText('Готово 2 из 2')).toBeVisible({ timeout: 30000 })
      console.log(channel, browser.version(), 'both ready ms', Date.now() - started)
      for (const name of ['short.wav', 'long.wav']) {
        await page
          .locator('[data-track]')
          .filter({ hasText: name })
          .locator(':scope>span')
          .first()
          .press('Enter')
        const tag = page.locator('[data-cue]').filter({ hasText: name })
        const results = []
        for (let i = 0; i < 5; i++) {
          await tag.click()
          await page.waitForFunction(
            () => window.last?.fps && window.last.signalMs && window.last.activeMs,
          )
          results.push(
            await page.evaluate(() =>
              [window.last.activeMs, window.last.signalMs, window.last.fps].map((n) =>
                Number(n.toFixed(1)),
              ),
            ),
          )
          await page.keyboard.press('Escape')
          await page.waitForTimeout(150)
        }
        console.log(name, 'frame ms, master ms, fps', JSON.stringify(results))
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  await site.close()
}
