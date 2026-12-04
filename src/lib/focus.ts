export const focusOnMount = (el: HTMLElement | null) => el?.focus()

export const focusAll = (el: HTMLElement) => {
  el.focus()
  const range = document.createRange()
  range.selectNodeContents(el)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
}

export const focusEnd = (el: HTMLElement) => {
  el.focus()
  const sel = window.getSelection()
  sel?.selectAllChildren(el)
  sel?.collapseToEnd()
}
