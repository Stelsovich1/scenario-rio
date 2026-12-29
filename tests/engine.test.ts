import { afterEach, expect, it, vi } from 'vitest'
import { AudioEngine, type Playing } from '../src/audio/engine'
import { newCue, type Track } from '../src/project/model'
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
function harness() {
  vi.useFakeTimers()
  const starts: string[] = []
  const gains: Outlet['gain'][] = []
  let delay = 0
  const decoding = Promise.withResolvers<void>()
  class Outlet {
    connect() {}
    disconnect() {}
    gain = {
      value: 1,
      cancelAndHoldAtTime: vi.fn(),
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    }
  }
  class Context {
    state = 'running'
    get currentTime() {
      return (performance.now() - delay) / 1000
    }
    createGain() {
      const outlet = new Outlet()
      gains.push(outlet.gain)
      return outlet
    }
    createChannelSplitter() {
      return new Outlet()
    }
    createAnalyser() {
      return new Outlet()
    }
    createBufferSource() {
      return Object.assign(new Outlet(), { start: () => starts.push('pcm'), stop: vi.fn() })
    }
    async decodeAudioData() {
      await decoding.promise
      return { length: 10, numberOfChannels: 1, duration: 5, getChannelData: () => new Float32Array(10) }
    }
    async close() {}
  }
  class Sound {
    readyState = 4
    duration = 2
    removeAttribute() {}
    pause() {}
    load() {}
  }
  vi.stubGlobal('AudioContext', Context)
  vi.stubGlobal('Audio', Sound)
  vi.stubGlobal('window', globalThis)
  let active: Playing[] = []
  const engine = new AudioEngine({
    state: vi.fn(),
    error: vi.fn(),
    playing: (v) => {
      active = v
    },
  })
  const load = (id: string) => engine.prepare({ id } as Track, new File(['sample'], id))
  const start = (id: string, mix = false) => engine.play(id, { ...newCue(id), mix, loop: true })
  return {
    engine,
    load,
    start,
    starts,
    gains,
    decoding,
    voices: () => active.map((v) => v.id),
    lag: (ms: number) => {
      delay = ms
    },
  }
}
it.each(['esc', 'fade', 'replace'])('pending preparation does not sound after %s', async (stop) => {
  const h = harness()
  const first = h.load('A'),
    pending = h.start('A')
  const second = h.load('B')
  if (stop === 'esc') h.engine.stop()
  else if (stop === 'fade') h.engine.fade()
  const other = stop === 'replace' ? h.start('B') : undefined
  h.decoding.resolve()
  await Promise.all([first, pending, second, other])
  expect(h.starts.length).toBe(stop === 'replace' ? 1 : 0)
  expect(h.voices()).toEqual(stop === 'replace' ? ['B'] : [])
  h.engine.dispose()
})
it('F8 preserves each deadline, cancellation and restart ignore old timers', async () => {
  const h = harness()
  h.decoding.resolve()
  await Promise.all([h.load('A'), h.load('B')])
  await h.start('A')
  await h.start('B', true)
  expect(h.voices()).toEqual(['A', 'B'])
  h.engine.fade('A')
  expect(h.gains[1].linearRampToValueAtTime).toHaveBeenCalledWith(0, 3)
  vi.advanceTimersByTime(1000)
  h.engine.fade()
  vi.advanceTimersByTime(1000)
  h.engine.fade()
  vi.advanceTimersByTime(999)
  expect(h.voices()).toEqual(['A', 'B'])
  vi.advanceTimersByTime(1)
  expect(h.voices()).toEqual(['B'])
  vi.advanceTimersByTime(1000)
  expect(h.voices()).toEqual([])
  await h.start('B')
  h.engine.fade()
  vi.advanceTimersByTime(2750)
  h.engine.cancelFade()
  expect(h.gains.at(-1)!.linearRampToValueAtTime).toHaveBeenLastCalledWith(
    1,
    performance.now() / 1000 + 0.12,
  )
  vi.advanceTimersByTime(5000)
  expect(h.voices()).toEqual(['B'])
  h.engine.fade()
  await h.start('B')
  vi.advanceTimersByTime(5000)
  expect(h.voices()).toEqual(['B'])
  h.engine.dispose()
})

it.each([1, 2, 3, 4, 5] as const)('fades for %i seconds and keeps that deadline', async (duration) => {
  const h = harness()
  h.decoding.resolve()
  await h.load('A')
  await h.start('A')
  h.engine.fade('A', duration)
  expect(h.gains[1].linearRampToValueAtTime).toHaveBeenLastCalledWith(0, duration)
  vi.advanceTimersByTime(300)
  h.engine.fade(undefined, duration === 5 ? 1 : 5)
  vi.advanceTimersByTime(duration * 1000 - 301)
  expect(h.voices()).toEqual(['A'])
  vi.advanceTimersByTime(1)
  expect(h.voices()).toEqual([])
  h.engine.dispose()
})

it('shortens the remaining gain ramp after an audio clock interruption', async () => {
  const h = harness()
  h.decoding.resolve()
  await h.load('A')
  await h.start('A')
  h.engine.fade()
  vi.advanceTimersByTime(1100)
  h.lag(600)
  vi.advanceTimersByTime(100)
  expect(h.gains[1].linearRampToValueAtTime).toHaveBeenLastCalledWith(0, expect.closeTo(2.4, 4))
  vi.advanceTimersByTime(1800)
  expect(h.voices()).toEqual([])
  h.engine.dispose()
})
