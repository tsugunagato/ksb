// The harness runs its own dev server next to the user's. A separate cache dir keeps the two
// from fighting over node_modules/.vite.
import { mergeConfig } from 'vite'
import base from '../../../../vite.config.ts'

export default mergeConfig(base, { cacheDir: '.verify/vite-cache', server: { watch: { ignored: ['**/.verify/**'] } } })
