import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title' | 'aria-label' | 'className'> & {
  label: string
  kbd?: string
  dir: 'right' | 'left'
  quiet?: boolean
  on?: boolean
  children: ReactNode
}

export function PillButton({ label, kbd, dir, quiet, on, children, ...rest }: Props) {
  const cls = ['pill-btn', `to-${dir}`, on && 'is-on', quiet && 'is-quiet'].filter(Boolean).join(' ')
  return (
    <button {...rest} className={cls} aria-label={label} aria-keyshortcuts={kbd}>
      <span className="pill">
        <span className="pill-icon">{children}</span>
        <span className="pill-label" aria-hidden="true">
          {label}
          {kbd && <kbd>{kbd}</kbd>}
        </span>
      </span>
    </button>
  )
}
