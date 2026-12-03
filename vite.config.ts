import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'

// base: './' にすると GitHub Pages のどのリポジトリ名でもそのまま動く。
// コードは React の書き方のまま、preact/compat で動かす（react と react-dom をつなぎ替える）
export default defineConfig({
  base: './',
  plugins: [preact()],
})
