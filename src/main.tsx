import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/app.css'
import { App } from './App'
import { initTheme } from './lib/theme'
import { installApi, installFileDrop, openFromHash, restoreAutosave, startAutosave } from './store/fileActions'
import { installShortcuts } from './lib/shortcuts'
import { startFontLoading } from './lib/webFonts'

initTheme()

startFontLoading()
// 前回の作業をブラウザ内から復元してから、自動保存を始める
await restoreAutosave()
startAutosave()
installApi()
installShortcuts()
installFileDrop()

createRoot(document.getElementById('root')!).render(<App />)

// #doc= のリンクで来たとき（開いたままリンクを貼り直したときも）
openFromHash()
window.addEventListener('hashchange', openFromHash)
