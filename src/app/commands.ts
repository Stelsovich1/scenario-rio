import type { Editor } from '@tiptap/core'
import { AllSelection } from '@tiptap/pm/state'
import { session, master, travel } from '../project/session'
import { saveProject, createProject, loadProject } from './files'
import { audio, fade } from '../audio/transport'
import { navigate, playFocus } from '../editor/cues'
import { scope, shortcut, type Command } from './keyboard'

export function execute(command: Command, editor: Editor) {
  switch (command) {
    case 'new':
      void createProject()
      break
    case 'open':
      void loadProject()
      break
    case 'import':
      document.querySelector<HTMLInputElement>('input[data-document-import]')?.click()
      break
    case 'save':
    case 'copy':
      void saveProject(command === 'copy')
      break
    case 'stop':
      audio.stop()
      break
    case 'fade':
      fade()
      break
    case 'play':
      playFocus()
      break
    case 'previous':
    case 'next':
      navigate(command === 'next' ? 1 : -1)
      break
    case 'undo':
    case 'redo':
      travel(command)
      break
    case 'all':
      editor.view.dispatch(editor.state.tr.setSelection(new AllSelection(editor.state.doc)))
      break
    case 'louder':
    case 'quieter':
      master(session().volume + (command === 'louder' ? 5 : -5))
      break
  }
}
export function bindKeys(editor: Editor) {
  const root = document.documentElement
  window.addEventListener(
    'pointerdown',
    () => {
      root.dataset.input = 'pointer'
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        ['Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'F10'].includes(e.key)
      )
        root.dataset.input = 'keyboard'
      const command = shortcut(e, scope(e.target), session().read)
      if (!command) return
      if (command !== 'stop') {
        e.preventDefault()
        e.stopPropagation()
      }
      if ((command === 'fade' || command === 'play') && e.repeat) return
      if (
        ['undo', 'redo', 'previous', 'next', 'new', 'open', 'import'].includes(command) &&
        document.querySelector('[role="dialog"]')
      )
        return
      execute(command, editor)
    },
    true,
  )
}
