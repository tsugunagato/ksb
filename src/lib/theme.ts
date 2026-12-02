export type Theme = 'light' | 'dark'

const KEY = 'ksb:theme'

const stored = (): Theme | null => {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

const system = (): Theme => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

export const currentTheme = (): Theme => (document.documentElement.dataset.theme as Theme) ?? 'light'

export const initTheme = () => {
  document.documentElement.dataset.theme = stored() ?? system()
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!stored()) document.documentElement.dataset.theme = system()
  })
}

export const toggleTheme = () => {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = next
  try {
    localStorage.setItem(KEY, next)
  } catch {
    // 保存できなくても表示は切り替わる
  }
  return next
}
