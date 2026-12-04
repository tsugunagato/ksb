import { useEditor } from './store/store'
import { Stage } from './components/Stage'
import { ThemeToggle, TopBar } from './components/TopBar'
import { Toolbar } from './components/Toolbar'
import { ContextPanel } from './components/ContextPanel'
import { Filmstrip, Toast, ZoomControl } from './components/Filmstrip'
import { Presentation, PrintView } from './components/Presentation'
import { ChartDataEditor } from './components/ChartDataEditor'
import { LayoutPicker } from './components/LayoutPicker'
import { PptxExportDialog } from './components/PptxExportDialog'

export function App() {
  const presenting = useEditor((s) => s.presenting)
  const printing = useEditor((s) => s.printing)

  return (
    <div className="app">
      <div className="editor" inert={presenting !== null}>
        <Stage />
        <TopBar />
        <Toolbar />
        <ContextPanel />
        <Filmstrip />
        <ZoomControl />
        <ThemeToggle />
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
