import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title' | 'aria-label' | 'className'> & {
  label: string
  kbd?: string
  on?: boolean
  children: ReactNode
}

export function PillButton({ label, kbd, on, children, ...rest }: Props) {
  const cls = on ? 'pill-btn is-on' : 'pill-btn'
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
