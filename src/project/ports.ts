import type { Project, Track, Format, Manifest, Cue } from './model'

export interface Opened {
  project: Project
  manifest: Manifest
  warnings: string[]
}
export interface ProjectFolder {
  load(folder: FileSystemDirectoryHandle, reuse?: Project): Promise<Opened>
  save(
    folder: FileSystemDirectoryHandle,
    project: Project,
    previous?: Manifest,
    preserve?: (archived: Map<string, File>) => void,
  ): Promise<Manifest>
}
export interface Drafts {
  put(id: string, project: Project, binding?: Binding): Promise<void>
  restore(id: string): Promise<{ project: Project; binding?: Binding }>
  discard(id: string): Promise<void>
}
export interface Binding {
  root: FileSystemDirectoryHandle
  manifest: Manifest
}
export interface DocumentCodec {
  read(
    file: File,
    format: Format,
  ): Promise<{ data: Pick<Project, 'document' | 'assets' | 'original'>; warnings: string[] }>
  write(project: Project, withLabels: boolean): Promise<Blob>
}
export interface Playback {
  prepare(track: Track, file: File): Promise<void>
  play(trackId: string, cue?: Cue): Promise<void>
  stop(trackId?: string): void
  fade(trackId?: string): void
  cancelFade(trackId?: string): void
  seek(trackId: string, seconds: number): void
  setMaster(volume: number, muted: boolean): void
  dispose(): void
}
