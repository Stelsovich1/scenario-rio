import { create } from 'zustand'
import { AudioEngine, type Playing, type Readiness } from './engine'
import { notify, session, useSession } from '../project/session'
import { cues, type Track, type Cue } from '../project/model'

interface Transport {
  playing: Playing[]
  ready: Record<string, Readiness>
}
export const useTransport = create<Transport>(() => ({ playing: [], ready: {} }))
export const audio = new AudioEngine({
  playing: (playing) => useTransport.setState({ playing }),
  state: (id, value) => useTransport.setState((s) => ({ ready: { ...s.ready, [id]: value } })),
  error: notify,
})
export function toggleCue(cue: Cue) {
  if (useTransport.getState().playing.some((v) => v.cueId === cue.id)) audio.stop(cue.trackId)
  else void audio.play(cue.trackId, cue)
}
export function fade(id?: string) {
  audio.fade(id, session().fadeSeconds)
}
export function prepare(track: Track) {
  const file = session().project.audio.get(track.id)
  if (file) void audio.prepare(track, file).catch(() => {})
  else useTransport.setState((s) => ({ ready: { ...s.ready, [track.id]: 'недоступно' } }))
}
export function connectAudio() {
  const deferred = new Map<string, File>()
  useTransport.subscribe(({ playing }) => {
    for (const [id, file] of deferred)
      if (!playing.some((v) => v.id === id)) {
        const p = session().project
        const track = p.tracks.find((t) => t.id === id)
        if (track && p.audio.get(id) === file)
          queueMicrotask(() => {
            if (
              deferred.get(id) === file &&
              session().project.audio.get(id) === file &&
              !useTransport.getState().playing.some((v) => v.id === id)
            ) {
              deferred.delete(id)
              prepare(track)
            }
          })
      }
  })
  useSession.subscribe((state, old) => {
    const { project, volume, muted } = state
    if (volume !== old.volume || muted !== old.muted) audio.setMaster(volume, muted)
    if (project.audio !== old.project.audio || project.id !== old.project.id) {
      const fresh = state.initial !== old.initial
      const ready = { ...useTransport.getState().ready }
      for (const id in ready)
        if (fresh || project.audio.get(id) !== old.project.audio.get(id)) {
          const copy = project.audio.get(id)
          if (
            !fresh &&
            state.saved !== old.saved &&
            copy &&
            useTransport.getState().playing.some((v) => v.id === id)
          ) {
            deferred.set(id, copy)
            continue
          }
          deferred.delete(id)
          audio.release(id)
          delete ready[id]
        }
      useTransport.setState({ ready })
      for (const track of project.tracks) if (!ready[track.id]) prepare(track)
      audio.prioritize(cues(project.document).map((c) => c.trackId))
    }
    if (project.document !== old.project.document && useTransport.getState().playing.length) {
      const list = cues(project.document)
      for (const v of useTransport.getState().playing) {
        const cue = list.find((c) => c.id === v.cueId)
        if (cue) audio.setLoop(v.id, cue.loop)
      }
    }
  })
  audio.setMaster(session().volume, session().muted)
}
