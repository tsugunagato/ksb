/** ref に渡して、出てきたときにフォーカスする。関数を毎回作り直すと、描き直すたびにフォーカスが戻ってしまう */
export const focusOnMount = (el: HTMLElement | null) => el?.focus()

/** 編集を始めた要素にフォーカスし、中身を全部選ぶ */
export const focusAll = (el: HTMLElement) => {
  el.focus()
  const range = document.createRange()
  range.selectNodeContents(el)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
}

/** フォーカスを戻し、カーソルを末尾に置く */
export const focusEnd = (el: HTMLElement) => {
  el.focus()
  const sel = window.getSelection()
  sel?.selectAllChildren(el)
  sel?.collapseToEnd()
}
