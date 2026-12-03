import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/app.css'
import { App } from './App'
import { initTheme } from './lib/theme'
import { restoreAutosave, startAutosave } from './store/fileActions'
import { startFontLoading } from './lib/webFonts'

initTheme()

// 前回の作業をブラウザ内から復元してから、自動保存を始める
await restoreAutosave()
startAutosave()
startFontLoading()

createRoot(document.getElementById('root')!).render(<App />)
