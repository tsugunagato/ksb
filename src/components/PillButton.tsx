import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title' | 'aria-label'> & {
  label: string
  /** ショートカットキー。あれば名前の横に小さく出す */
  kbd?: string
  /** 名前がのびる向き */
  dir: 'right' | 'left'
  /** true のあいだは名前を出さない（すぐ下にメニューを開いているときなど） */
  quiet?: boolean
  on?: boolean
  children: ReactNode
}

/** アイコンだけのボタン。ホバーすると角丸がそのままのびて名前を見せる */
export function PillButton({ label, kbd, dir, quiet, on, className, children, ...rest }: Props) {
  const cls = ['pill-btn', `to-${dir}`, on && 'is-on', quiet && 'is-quiet', className].filter(Boolean).join(' ')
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
