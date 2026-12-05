import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { DEFAULT_FONT, NUMBER_FONT, googleCssUrl } from './src/model/fonts'

export default defineConfig({
  base: './',
  plugins: [
    preact(),
    {
      name: 'preload-start-fonts',
      transformIndexHtml: () =>
        [DEFAULT_FONT, NUMBER_FONT].map((family) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'style', href: googleCssUrl(family) },
          injectTo: 'head',
        })),
    },
  ],
})
