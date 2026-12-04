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
await restoreAutosave()
startAutosave()
installApi()
installShortcuts()
installFileDrop()

createRoot(document.getElementById('root')!).render(<App />)

openFromHash()
window.addEventListener('hashchange', openFromHash)
