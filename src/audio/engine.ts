import type { Cue, Track } from '../project/model'
import type { Playback } from '../project/ports'

export type Readiness = 'подготовка' | 'готово' | 'недоступно' | 'ошибка декодирования'
export interface Playing {
  id: string
  cueId?: string
  loop: boolean
  mix: boolean
  pending: boolean
  until?: number
}
interface Voice extends Playing {
  gain: GainNode
  source?: AudioBufferSourceNode
  started: number
  stream?: HTMLAudioElement
  timer?: number
}
interface AudioAsset {
  file: File
  snapshot: boolean
  loaded: Promise<void>
  stream?: HTMLAudioElement
  url?: string
  node?: MediaElementAudioSourceNode
  buffer?: AudioBuffer
  abort: AbortController
  last: number
  ready?: boolean
  opening?: Promise<void>
  waveform?: number[]
}
export const fadeTimes = [1, 2, 3, 4, 5] as const
export type FadeSeconds = (typeof fadeTimes)[number]
export const FADE_SECONDS = 3
export const PCM_LIMIT = 96 * 1024 * 1024
export const WARM_STREAMS = 24
export function envelope(data: Float32Array, columns = 144) {
  const values: number[] = []
  for (let i = 0; i < columns; i++) {
    let max = 0
    const end = Math.floor(((i + 1) * data.length) / columns)
    for (
      let j = Math.floor((i * data.length) / columns);
      j < end;
      j += Math.max(1, Math.floor(data.length / columns / 128))
    )
      max = Math.max(max, Math.abs(data[j]))
    values.push(max)
  }
  const scale = Math.max(0.00001, ...values)
  return values.map((v) => v / scale)
}
export function seconds(n: number) {
  return Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0')
}

export function mediaReady(audio: HTMLAudioElement, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const finish = (failure?: Error) => {
      clearTimeout(timer)
      audio.oncanplay = audio.onerror = null
      signal.removeEventListener('abort', cancel)
      if (failure) reject(failure)
      else resolve()
    }
    const cancel = () => finish(new DOMException('Отменено', 'AbortError'))
    const timer = setTimeout(() => finish(Error('Файл не отвечает')), 15000)
    audio.oncanplay = () => finish()
    audio.onerror = () => finish(Error('Не удалось декодировать аудио'))
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    else if (audio.readyState >= 3) finish()
  })
}
function releaseStream(asset: AudioAsset) {
  asset.node?.disconnect()
  if (asset.stream) {
    asset.stream.pause()
    asset.stream.removeAttribute('src')
    asset.stream.load()
  }
  if (asset.url) URL.revokeObjectURL(asset.url)
  asset.url = undefined
  asset.node = undefined
  asset.stream = undefined
}
export class AudioEngine implements Playback {
  private interruption = 0
  get stopGeneration() {
    return this.interruption
  }
  private ctx?: AudioContext
  private output?: GainNode
  private analysers: AnalyserNode[] = []
  private samples = new Float32Array(512)
  private volume = 0.75
  private assets = new Map<string, AudioAsset>()
  private voices = new Map<string, Voice>()
  private waiting: string[] = []
  private loading = 0
  private priority: string[] = []
  constructor(
    private events: {
      playing: (voices: Playing[]) => void
      state: (id: string, state: Readiness) => void
      error: (message: string) => void
    },
  ) {}
  private context() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }))
      const master = (this.output = ctx.createGain())
      master.gain.value = this.volume
      master.channelCountMode = 'explicit'
      master.channelCount = 2
      master.connect(ctx.destination)
      const stereo = ctx.createChannelSplitter(2)
      master.connect(stereo)
      this.analysers = [0, 1].map((i) => {
        const a = ctx.createAnalyser()
        a.fftSize = this.samples.length
        stereo.connect(a, i)
        return a
      })
    }
    return this.ctx
  }
  levels() {
    return this.analysers.map((a) => {
      a.getFloatTimeDomainData(this.samples)
      let peak = 0
      for (const x of this.samples) peak = Math.max(peak, Math.abs(x))
      return peak
    })
  }
  setMaster(volume: number, muted: boolean) {
    this.volume = muted ? 0 : Math.min(100, Math.max(0, volume)) / 100
    if (this.output) this.output.gain.value = this.volume
  }
  private publish() {
    this.events.playing(
      Array.from(this.voices.values(), ({ id, cueId, pending, loop, mix, until }) => ({
        id,
        cueId,
        pending,
        loop,
        mix,
        until,
      })),
    )
  }
  private queue = new Map<string, () => Promise<void>>()
  private pump() {
    while (this.loading < 2 && this.waiting.length) {
      const id = this.waiting.shift()!,
        load = this.queue.get(id)
      if (!load) continue
      this.queue.delete(id)
      this.loading++
      void load().finally(() => {
        this.loading--
        this.pump()
      })
    }
  }
  prioritize(ids: string[]) {
    this.priority = [...new Set(ids)].slice(0, 8)
    // Discard stale prefetch requests, never pending initial checks or actual starts.
    this.waiting = this.waiting.filter((id) => {
      if (!this.assets.get(id)?.ready) return true
      this.queue.delete(id)
      return false
    })
    const order = new Map([...new Set(ids)].map((id, i) => [id, i]))
    this.waiting.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity))
    for (const id of this.priority.slice(0, 2)) {
      const a = this.assets.get(id)
      if (a?.ready && !a.buffer && !a.stream && !this.voices.has(id)) {
        this.queue.set(id, () => this.openStream(id, a).catch(() => {}))
        this.waiting.unshift(id)
      }
    }
    this.pump()
  }
  waveform(id: string) {
    return this.assets.get(id)?.waveform
  }
  private trimStreams() {
    const streams = [...this.assets].filter(([, a]) => a.ready && a.stream)
    let count = streams.length
    for (const [id, asset] of streams.sort(([, a], [, b]) => a.last - b.last)) {
      if (count <= WARM_STREAMS) break
      if (this.priority.includes(id) || this.voices.has(id) || asset.opening) continue
      releaseStream(asset)
      count--
    }
  }
  private openStream(id: string, asset: AudioAsset) {
    if (asset.opening) return asset.opening
    if (asset.stream) return Promise.resolve()
    const open = async () => {
      // File-backed URLs stop serving ranges after rename/removal. Detach the
      // encoded bytes of warm streams without allocating a PCM buffer on the JS heap.
      const signal = asset.abort.signal
      const source = asset.snapshot
        ? await new Response(asset.file.stream().pipeThrough(new TransformStream(), { signal }), {
            headers: { 'Content-Type': asset.file.type },
          }).blob()
        : asset.file
      signal.throwIfAborted()
      const media = (asset.stream = new Audio())
      media.preload = 'auto'
      media.src = asset.url = URL.createObjectURL(source)
      return mediaReady(media, signal)
    }
    asset.opening = open()
      .catch((error) => {
        releaseStream(asset)
        if (asset.ready && this.assets.get(id) === asset) {
          asset.ready = false
          this.events.state(id, 'недоступно')
        }
        throw error
      })
      .finally(() => {
        asset.opening = undefined
        this.trimStreams()
      })
    return asset.opening
  }
  prepare(track: Track, file: File) {
    const id = track.id
    this.release(id)
    const abort = new AbortController()
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    const asset: AudioAsset = {
      file,
      snapshot: track.duration > 15 || file.size >= 12 * 1024 * 1024,
      abort,
      last: performance.now(),
      loaded: promise,
    }
    this.assets.set(id, asset)
    this.events.state(id, 'подготовка')
    abort.signal.addEventListener('abort', () => reject(new DOMException('Отменено', 'AbortError')), {
      once: true,
    })
    this.queue.set(id, async () => {
      try {
        await file.slice(0, 1).arrayBuffer()
        abort.signal.throwIfAborted()
        await this.openStream(id, asset)
        abort.signal.throwIfAborted()
        const audio = asset.stream!
        if (audio.duration <= 15 && file.size < 12 * 1024 * 1024) {
          const buffer = await this.context().decodeAudioData(await file.arrayBuffer())
          abort.signal.throwIfAborted()
          const bytes = (b: AudioBuffer) => b.length * b.numberOfChannels * 4
          const total = Array.from(this.assets.values()).reduce(
            (n, a) => n + (a.buffer ? bytes(a.buffer) : 0),
            0,
          )
          if (total + bytes(buffer) <= PCM_LIMIT) {
            asset.buffer = buffer
            asset.waveform = envelope(buffer.getChannelData(0))
            releaseStream(asset)
          }
        }
        abort.signal.throwIfAborted()
        asset.ready = true
        this.trimStreams()
        this.events.state(id, 'готово')
        resolve()
      } catch (error) {
        releaseStream(asset)
        if (!abort.signal.aborted)
          this.events.state(
            id,
            error instanceof DOMException && ['NotReadableError', 'NotFoundError'].includes(error.name)
              ? 'недоступно'
              : 'ошибка декодирования',
          )
        reject(error)
      }
    })
    this.waiting.push(id)
    this.pump()
    return promise
  }
  release(id: string) {
    this.stop(id)
    const asset = this.assets.get(id)
    if (!asset) return
    this.assets.delete(id)
    this.queue.delete(id)
    this.waiting = this.waiting.filter((t) => t !== id)
    asset.abort.abort()
    releaseStream(asset)
  }
  private startBuffer(voice: Voice, buffer: AudioBuffer, offset = 0) {
    const ctx = this.context()
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = voice.loop
    source.connect(voice.gain)
    source.onended = () => {
      if (voice.source === source && this.voices.get(voice.id) === voice) this.stop(voice.id)
    }
    voice.source = source
    voice.started = ctx.currentTime - offset
    source.start(0, offset)
  }
  async play(id: string, cue?: Cue) {
    this.stop(cue && !cue.mix ? undefined : id)
    const asset = this.assets.get(id)
    if (!asset) {
      this.events.error('Запись недоступна. Замените файл в фонотеке.')
      return
    }
    const ctx = this.context(),
      gain = ctx.createGain()
    const voice: Voice = {
      id,
      gain,
      cueId: cue?.id,
      mix: !!cue?.mix,
      loop: !!cue?.loop,
      pending: true,
      started: 0,
    }
    this.voices.set(id, voice)
    this.prioritize([id])
    this.publish()
    try {
      await Promise.all([asset.loaded, ctx.state === 'running' ? undefined : ctx.resume()])
      if (this.voices.get(id) !== voice) return
      asset.last = performance.now()
      gain.connect(this.output!)
      if (asset.buffer) this.startBuffer(voice, asset.buffer)
      else {
        await this.openStream(id, asset)
        if (this.voices.get(id) !== voice) return
        if (!asset.ready) {
          asset.ready = true
          this.events.state(id, 'готово')
        }
        const audio = (voice.stream = asset.stream!)
        asset.node ??= ctx.createMediaElementSource(audio)
        asset.node.connect(gain)
        audio.currentTime = 0
        audio.loop = voice.loop
        audio.onended = () => {
          if (this.voices.get(id) === voice && audio.ended) this.stop(id)
        }
        audio.onerror = () => {
          if (this.voices.get(id) === voice) {
            this.stop(id)
            asset.ready = false
            releaseStream(asset)
            this.events.state(id, 'недоступно')
          }
        }
        await audio.play()
        if (this.voices.get(id) !== voice) return
      }
      voice.pending = false
      this.publish()
    } catch {
      if (this.voices.get(id) === voice) {
        this.stop(id)
        this.events.error('Не удалось запустить запись. Проверьте файл и доступ к звуку.')
      }
    }
  }
  private matching(id?: string) {
    return Array.from(this.voices.values()).filter((t) => !id || id === t.id)
  }
  stop(id?: string) {
    if (!id) this.interruption++
    const targets = this.matching(id)
    for (const voice of targets) {
      this.voices.delete(voice.id)
      clearTimeout(voice.timer)
      voice.gain.disconnect()
      voice.source?.stop()
      voice.source?.disconnect()
      if (voice.stream) {
        voice.stream.onended = voice.stream.onerror = null
        voice.stream.pause()
        this.assets.get(voice.id)?.node?.disconnect()
      }
    }
    if (targets.length) {
      this.trimStreams()
      this.publish()
    }
  }
  setLoop(id: string, value: boolean) {
    const v = this.voices.get(id)
    if (!v || v.loop === value) return
    v.loop = value
    if (v.stream) v.stream.loop = value
    if (v.source) v.source.loop = value
    this.publish()
  }
  position(id: string) {
    const v = this.voices.get(id)
    if (!v || v.pending) return 0
    if (v.stream) return v.stream.currentTime
    const elapsed = this.context().currentTime - v.started
    return elapsed % (v.source?.buffer?.duration || Infinity)
  }
  seek(id: string, seconds: number) {
    const v = this.voices.get(id)
    if (!v || v.pending || !Number.isFinite(seconds)) return
    const buffer = v.source?.buffer
    const offset = Math.min(Math.max(0, seconds), buffer?.duration ?? v.stream?.duration ?? 0)
    if (v.stream) v.stream.currentTime = offset
    else if (buffer) {
      v.source!.stop()
      v.source!.disconnect()
      this.startBuffer(v, buffer, offset)
    }
  }
  fade(id?: string, duration: FadeSeconds = FADE_SECONDS) {
    if (!id) this.interruption++
    for (const v of this.matching(id)) {
      if (v.pending) {
        this.stop(v.id)
        continue
      }
      if (v.until) continue
      const param = v.gain.gain,
        now = this.context().currentTime
      v.until = performance.now() + duration * 1000
      // A completed recovery ramp may have ended minutes ago. Anchor the new
      // ramp at today's gain, not the end of the previous automation event.
      const level = param.value
      param.cancelAndHoldAtTime(now)
      param.setValueAtTime(level, now)
      param.linearRampToValueAtTime(0, now + duration)
      // The device clock can pause even as the operator's countdown continues.
      // Re-anchor a lagging ramp without extending the stop deadline.
      let end = now + duration
      const check = () => {
        if (this.voices.get(v.id) !== v || !v.until) return
        const left = v.until - performance.now()
        if (left <= 0) {
          this.stop(v.id)
          return
        }
        const ctx = this.context()
        const at = ctx.currentTime
        if (ctx.state === 'running' && end - at - left / 1000 > 0.035) {
          const current = param.value
          param.cancelAndHoldAtTime(at)
          param.setValueAtTime(current, at)
          end = at + left / 1000
          param.linearRampToValueAtTime(0, end)
        }
        v.timer = window.setTimeout(check, Math.min(80, Math.ceil(left)))
      }
      v.timer = window.setTimeout(check, 80)
    }
    this.publish()
  }
  cancelFade(id?: string) {
    for (const v of this.matching(id)) {
      if (!v.until) continue
      if (performance.now() >= v.until) {
        this.stop(v.id)
        continue
      }
      clearTimeout(v.timer)
      v.until = undefined
      const param = v.gain.gain,
        now = this.context().currentTime
      const level = param.value
      param.cancelAndHoldAtTime(now)
      param.setValueAtTime(level, now)
      param.linearRampToValueAtTime(1, now + 0.12)
    }
    this.publish()
  }
  dispose() {
    this.stop()
    for (const id of this.assets.keys()) this.release(id)
    this.analysers = []
    void this.ctx?.close()
    this.ctx = undefined
    this.output = undefined
  }
}
