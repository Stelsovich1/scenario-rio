import type { ComponentProps } from 'react'
import type { LucideIcon } from 'lucide-react'
type Props = ComponentProps<'button'> & { label: string; icon: LucideIcon }
export function Button({ icon: Icon, label, children, ...props }: Props) {
  return (
    <button type="button" aria-label={label} title={label} {...props}>
      <Icon size={16} aria-hidden />
      {children}
    </button>
  )
}
