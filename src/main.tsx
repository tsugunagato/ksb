import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/app.css'
import { App } from './App'
import { initTheme } from './lib/theme'
import { restoreAutosave, startAutosave } from './store/fileActions'

initTheme()

// 前回の作業をブラウザ内から復元してから、自動保存を始める
await restoreAutosave()
startAutosave()

createRoot(document.getElementById('root')!).render(<App />)
