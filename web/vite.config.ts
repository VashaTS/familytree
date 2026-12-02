import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In development the API runs on :5080 and Vite proxies /api to it.
// `npm run build` writes straight into the server's wwwroot so one process serves everything.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:5080', '/index.php': 'http://localhost:5080' },
  },
  build: {
    outDir: '../server/FamilyTree.Api/wwwroot',
    emptyOutDir: true,
  },
})
