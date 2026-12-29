import { chromium, expect } from '@playwright/test'
import { mkdtemp, mkdir, readFile, cp } from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { serve } from './site.mjs'
import { fixtures } from './fixtures.mjs'
import assert from 'node:assert/strict'
const resume = process.env.PWA_RESUME
if (resume && !/^picker-[a-zA-Z0-9]+$/.test(resume)) throw Error('Invalid isolated profile')
const base = resume ? path.resolve('.cache', resume) : await mkdtemp(path.resolve('.cache/picker-'))
console.log('Test only', base)
const media = path.join(base, 'input')
await fixtures(media)
async function phase(channel) {
  const site = await serve(process.env.TEST_DIST)
  const profile = path.join(base, 'profiles', channel)
  const folder = path.join(base, channel, 'Проект')
  await mkdir(folder, { recursive: true })
  const url = resume
    ? 'http://127.0.0.1:' + Number(process.env.PWA_PORT) + '/scenario-music-tags/'
    : site.url
  const start = async () =>
    chromium.launchPersistentContext(profile, {
      channel,
      headless: false,
      viewport: null,
      acceptDownloads: true,
      args: [
        '--mute-audio',
        '--no-proxy-server',
        '--force-renderer-accessibility',
        '--disable-background-networking',
        '--disable-sync',
        '--no-first-run',
        '--no-default-browser-check',
      ],
    })
  let ctx = await start(),
    browser = await ctx.browser().newBrowserCDPSession(),
    installed = false
  const app = { manifestId: url }
  const stop = async () => {
    await ctx.close()
    await site.close()
  }
  try {
    if (!resume) {
      const page = ctx.pages()[0]
      await page.goto(url)
      await page.evaluate(async () => {
        await navigator.serviceWorker.ready
      })
      await page.reload()
      await page.locator('.ProseMirror').waitFor()
      console.log(
        channel,
        ctx.browser().version(),
        url,
        await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
      )
      await browser.send('PWA.install', { ...app, installUrlOrBundleUrl: url })
      installed = true
      console.log('installed', await browser.send('PWA.getOsAppState', app))
      await browser.send('PWA.changeAppUserSettings', { ...app, displayMode: 'standalone' })
      await page.waitForTimeout(4000)
    } else installed = true
    await stop()
    await new Promise((resolve) => setTimeout(resolve, 2500))
    console.log('first process closed, server stopped')
    ctx = await start()
    browser = await ctx.browser().newBrowserCDPSession()
    await ctx.setOffline(true)
    await ctx.addInitScript(() => {
      const Context = AudioContext
      window.AudioContext = class extends Context {
        constructor(...args) {
          super(...args)
          const gain = this.createGain.bind(this)
          this.createGain = () => {
            const g = gain(),
              probe = this.createAnalyser()
            g.connect(probe)
            window.peak = () => {
              const data = new Float32Array(probe.fftSize)
              probe.getFloatTimeDomainData(data)
              return Math.max(...data)
            }
            this.createGain = gain
            return g
          }
        }
      }
    })
    const [appPage] = await Promise.all([
      ctx.waitForEvent('page', { timeout: 20000 }),
      browser.send('PWA.launch', app),
    ])
    await appPage.locator('.ProseMirror').waitFor()
    const mode = await appPage.evaluate(() => [
      matchMedia('(display-mode: standalone)').matches,
      navigator.onLine,
      !!navigator.serviceWorker.controller,
    ])
    console.log(
      'offline mode',
      mode,
      await appPage.evaluate(() =>
        ['browser', 'minimal-ui', 'window-controls-overlay', 'standalone', 'fullscreen'].filter(
          (v) => matchMedia('(display-mode: ' + v + ')').matches,
        ),
      ),
    )
    assert.deepEqual(mode, [true, false, true])
    await appPage.bringToFront()
    const { processInfo } = await browser.send('SystemInfo.getProcessInfo')
    const pid = processInfo.find((p) => p.type === 'browser').id
    const select = (place, cancel) => {
      const helper = spawn(
        'pwsh',
        [
          '-NoProfile',
          '-File',
          'lab/picker.ps1',
          '-BrowserProcess',
          String(pid),
          '-Folder',
          place,
          ...(cancel ? [] : ['-SelectFirst']),
        ],
        { windowsHide: true, stdio: 'inherit' },
      )
      return new Promise((resolve) => helper.once('exit', resolve))
    }
    const enter = async (place, key) => {
      const done = select(place, true)
      await appPage.keyboard.press(key)
      if (key === 'Control+s') {
        await appPage.getByLabel('Название папки проекта').fill('Спектакль')
        await appPage.getByRole('button', { name: 'Выбрать папку' }).click()
      }
      await expect(appPage.getByText('Выбор отменён')).toBeVisible({ timeout: 135000 })
      console.log(key, 'cancelled')
      await appPage.keyboard.press(key)
      if (key === 'Control+s') {
        await appPage.getByLabel('Название папки проекта').fill('Спектакль')
        await appPage.getByRole('button', { name: 'Выбрать папку' }).click()
      }
      assert.equal(await done, 0)
    }
    if (channel === 'msedge' && process.argv.includes('--transfer')) {
      const copy = path.join(base, channel, 'Копия')
      await cp(path.join(base, 'chrome', 'Проект', 'Спектакль'), copy, {
        recursive: true,
        errorOnExist: true,
        force: false,
      })
      await enter(copy, 'Control+o')
      const placed = appPage.locator('[data-page] [data-cue]')
      await expect(placed).toHaveCount(1, { timeout: 30000 })
      await expect(appPage.locator('footer')).toContainText('Играет 0')
      await placed.click()
      await appPage.waitForFunction(() => window.peak?.() > 0.001)
      await appPage.keyboard.press('Escape')
      await appPage.waitForFunction(() => window.peak() === 0)
      console.log('offline cross-profile folder, PDF pin, master signal and silence verified')
    }
    await appPage.keyboard.press('Control+n')
    await appPage.locator('.ProseMirror').waitFor()
    const input = appPage.getByLabel('Документ для импорта')
    const [choose] = await Promise.all([
      appPage.waitForEvent('filechooser'),
      appPage.keyboard.press('Control+Shift+i'),
    ])
    await choose.setFiles(media + '/sample.docx')
    await expect(appPage.locator('.ProseMirror mark')).toHaveText('Начало', { timeout: 20000 })
    await appPage.locator('aside input[type=file]').setInputFiles(media + '/long.wav')
    await expect(appPage.getByText('Готово 1 из 1')).toBeVisible({ timeout: 20000 })
    await appPage.locator('[data-track]>span').first().press('Enter')
    const tag = appPage.locator('[data-cue]')
    await tag.click()
    await expect(appPage.locator('footer')).toContainText('Играет 1')
    await expect(tag.locator('small')).toHaveText(/0:0[1-9]/)
    const peak = await appPage.evaluate(() => window.peak())
    assert.ok(peak > 0.001)
    console.log('master output', peak)
    await appPage.keyboard.press('Escape')
    await appPage.waitForFunction(() => window.peak() === 0)
    appPage.on('dialog', (d) => d.accept())
    await input.setInputFiles(media + '/long.pdf')
    await expect(appPage.locator('[data-page]')).toHaveCount(2, { timeout: 30000 })
    const row = await appPage.locator('[data-track]>span').first().boundingBox()
    const sheet = await appPage.locator('[data-page]').first().boundingBox()
    await appPage.mouse.move(row.x + 8, row.y + 8)
    await appPage.mouse.down()
    await appPage.mouse.move(sheet.x + 150, sheet.y + 200, { steps: 7 })
    await appPage.mouse.up()
    await expect(appPage.locator('[data-page] [data-cue]')).toHaveCount(1)
    console.log('first offline DOCX, audio, PDF and placement verified')
    if (process.argv.includes('--folder')) {
      await appPage.bringToFront()
      await enter(folder, 'Control+s')
      await expect(appPage.getByText('Проект записан на диск · Спектакль')).toBeVisible({
        timeout: 30000,
      })
      const project = path.join(folder, 'Спектакль')
      for (const file of ['long.pdf', 'long.wav']) {
        const actual = await readFile(path.join(project, file.endsWith('wav') ? 'Music' : '', file))
        assert.ok(actual.equals(await readFile(path.join(media, file))))
      }
      const content = JSON.parse(
        await readFile(path.join(project, '.scenario', 'document.json'), 'utf8'),
      )
      assert.equal(content.pins.length, 1)
      console.log('native folder: disk, PDF and audio bytes, pins verified')
    }
  } finally {
    if (installed)
      await browser.send('PWA.uninstall', app).catch((e) => console.error('uninstall', e.message))
    await stop()
  }
}
for (const channel of process.argv.slice(2).filter((a) => !a.startsWith('--'))) await phase(channel)
