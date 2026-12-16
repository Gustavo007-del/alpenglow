import { defineConfig } from 'vite'
import { attachMeadow } from './server/meadow.mjs'

function multiplayer({ httpServer }) {
  if (httpServer) attachMeadow(httpServer)
}

export default defineConfig({
  server: {
    watch: { ignored: ['**/*.zip', '**/.qa/**', '**/blender/**', '**/Alpenglow.html'] }
  },
  plugins: [{
    name: 'alpenglow-multiplayer',
    configureServer: multiplayer,
    configurePreviewServer: multiplayer
  }]
})
