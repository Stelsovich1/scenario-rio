import { useRef, type RefObject } from 'react'
export function NameInput({
  value,
  confirm,
  cancel,
  label,
  focusAfter,
}: {
  focusAfter: RefObject<HTMLElement | null>
  value: string
  label: string
  confirm: (s: string) => void
  cancel: () => void
}) {
  const done = useRef(false)
  function commit(text: string) {
    if (done.current) return
    done.current = true
    confirm(text.trim())
  }
  return (
    <input
      aria-label={label}
      data-name-input=""
      autoFocus
      defaultValue={value}
      onFocus={(e) => {
        e.target.select()
        if (e.target.closest('[data-track]'))
          e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => commit(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault()
          requestAnimationFrame(() => {
            if (document.activeElement === document.body)
              focusAfter.current?.focus({ preventScroll: true })
          })
        }
        if (e.key === 'Escape') {
          done.current = true
          cancel()
        }
        if (e.key === 'Enter') commit(e.currentTarget.value)
      }}
    />
  )
}
