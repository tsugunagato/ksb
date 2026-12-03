import { useEffect } from 'react'
import { useEditor } from './store/store'
import { openFile } from './store/fileActions'
import { addImageFiles } from './store/actions'
import { installShortcuts } from './lib/shortcuts'
import { Stage } from './components/Stage'
import { TopBar } from './components/TopBar'
import { Toolbar } from './components/Toolbar'
import { ContextPanel } from './components/ContextPanel'
import { Filmstrip, Toast, ZoomControl } from './components/Filmstrip'
import { Presentation, PrintView } from './components/Presentation'
import { ChartDataEditor } from './components/ChartDataEditor'
import { LayoutPicker } from './components/LayoutPicker'
import { PptxExportDialog } from './components/PptxExportDialog'

/** キャンバス以外に落とされたファイル：.ksb か .json なら開き、画像なら中央に置く */
const useFileDrop = () =>
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    const drop = (e: DragEvent) => {
      const files = [...(e.dataTransfer?.files ?? [])]
      if (!files.length) return
      e.preventDefault()
      const ksb = files.find((f) => /\.(ksb|json)$/i.test(f.name))
      if (ksb) openFile(ksb)
      else addImageFiles(files)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])

export function App() {
  const presenting = useEditor((s) => s.presenting)
  const printing = useEditor((s) => s.printing)
  useEffect(installShortcuts, [])
  useFileDrop()

  return (
    <div className="app">
      <div className="editor" inert={presenting !== null}>
        <Stage />
        <TopBar />
        <Toolbar />
        <ContextPanel />
        <Filmstrip />
        <ZoomControl />
        <ChartDataEditor />
        <LayoutPicker />
        <PptxExportDialog />
      </div>
      <Toast />
      <Presentation />
      {printing && <PrintView />}
    </div>
  )
}
