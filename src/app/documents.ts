import { cues, uniqueFile } from '../project/model'
import { session, patch, edit, notify } from '../project/session'
import { errorText } from './files'
import { documentFile } from '../documents/export'

export async function importDocument(file: File) {
  const state = session()
  if (state.read || state.busy) return
  const count = cues(state.project.document).length
  if (
    count &&
    !confirm(
      'Заменить сценарий? Будут удалены привязки тегов (' + count + '). Записи останутся в фонотеке.',
    )
  )
    return
  patch({ busy: true })
  try {
    const { importFile } = await import('../documents/formats')
    const { data, warnings } = await importFile(file)
    uniqueFile(data.source, [])
    if (session().project.document !== state.project.document || session().read)
      throw Error('Сценарий изменён во время импорта. Повторите операцию.')
    edit('import', (p) => ({ ...p, ...data }))
    patch({ selected: [], focusId: undefined })
    if (warnings.length) notify(warnings.join(' '))
    requestAnimationFrame(() => document.querySelector('article')?.scrollTo(0, 0))
  } catch (error) {
    notify(errorText(error))
  } finally {
    patch({ busy: false })
  }
}
export async function exportDocument(labels: boolean) {
  const project = session().project
  try {
    const blob = await documentFile(project, labels)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = labels
      ? project.source.replace(/\.[^.]+$/, ' — с метками.' + project.format)
      : project.source
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  } catch (error) {
    notify(errorText(error))
  }
}
