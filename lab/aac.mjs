import { chromium, expect } from '@playwright/test'
import { serve } from './site.mjs'
import { writeFile, mkdtemp } from 'node:fs/promises'
import assert from 'node:assert/strict'
const site = await serve()
try {
  const folder = await mkdtemp('.cache/aac-')
  for (const channel of ['chrome', 'msedge']) {
    const browser = await chromium.launch({ channel, args: ['--no-proxy-server', '--mute-audio'] })
    try {
      const page = await browser.newPage()
      await page.addInitScript(() => {
        const Audio = AudioContext
        window.AudioContext = class extends Audio {
          constructor(...opts) {
            super(...opts)
            const gain = this.createGain.bind(this)
            this.createGain = () => {
              const g = gain(),
                probe = this.createAnalyser()
              g.connect(probe)
              window.peak = () => {
                const a = new Float32Array(probe.fftSize)
                probe.getFloatTimeDomainData(a)
                return Math.max(...a)
              }
              this.createGain = gain
              return g
            }
          }
        }
      })
      await page.goto(site.url)
      await page.locator('.ProseMirror').click()
      const data = await page.evaluate(async () => {
        const mimeType = 'audio/mp4;codecs=mp4a.40.2'
        if (!MediaRecorder.isTypeSupported(mimeType)) return null
        const ctx = new AudioContext(),
          media = ctx.createMediaStreamDestination()
        const osc = ctx.createOscillator(),
          gain = ctx.createGain()
        gain.gain.value = 0.01
        osc.frequency.value = 375
        osc.connect(gain).connect(media)
        const record = new MediaRecorder(media.stream, { mimeType })
        const chunks = []
        record.ondataavailable = (e) => chunks.push(e.data)
        const end = new Promise((resolve) => {
          record.onstop = resolve
        })
        record.start()
        osc.start()
        await new Promise((r) => setTimeout(r, 3200))
        record.stop()
        osc.stop()
        await end
        await ctx.close()
        return [...new Uint8Array(await new Blob(chunks).arrayBuffer())]
      })
      if (!data) {
        console.log(channel, 'no mp4 encoder')
        continue
      }
      const file = folder + '/sample.m4a'
      await writeFile(file, Buffer.from(data))
      await page.locator('aside input[type=file]').setInputFiles(file)
      await expect(page.getByText('Готово 1 из 1')).toBeVisible({ timeout: 12000 })
      await page.locator('[data-track]>span').first().press('Enter')
      await page.locator('[data-cue]').click()
      await page.waitForFunction(() => window.peak?.() > 0.001)
      const peak = await page.evaluate(() => window.peak())
      assert.ok(peak > 0.001)
      console.log(channel, browser.version(), data.length, peak)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => window.peak() === 0)
    } finally {
      await browser.close()
    }
  }
} finally {
  await site.close()
}
