import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base: './' にすると GitHub Pages のどのリポジトリ名でもそのまま動く
export default defineConfig({
  base: './',
  plugins: [react()],
})
