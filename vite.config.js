import { defineConfig } from 'vite'
import { attachMeadow } from './server/meadow.mjs'
import { accounts } from './server/accounts.mjs'

function multiplayer({ httpServer,middlewares }) {
  const auth=accounts()
  middlewares.use('/api/account',auth.handle)
  if (httpServer) attachMeadow(httpServer,auth)
}

export default defineConfig({
  server: {
    fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/.rabitcon.sqlite*']},
    watch: { ignored: ['**/*.zip', '**/.qa/**', '**/blender/**', '**/Alpenglow.html'] }
  },
  plugins: [{
    name: 'alpenglow-multiplayer',
    configureServer: multiplayer,
    configurePreviewServer: multiplayer
  }]
})
