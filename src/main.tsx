import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import { checkUpdates } from './app/updates'
import { createEditor } from './editor/editor'
import { Shell } from './ui/Shell'
import { bindKeys } from './app/commands'
import { bindFiles } from './library/actions'
import { connectAudio } from './audio/transport'
import { connectLocal } from './app/recovery'
import { currentFolder } from './app/files'

document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches
  ? 'dark'
  : 'light'
const editor = createEditor()
bindKeys(editor)
bindFiles()
connectAudio()
connectLocal(currentFolder)
createRoot(document.getElementById('root')!).render(<Shell editor={editor} />)
if (import.meta.env.PROD) checkUpdates()
