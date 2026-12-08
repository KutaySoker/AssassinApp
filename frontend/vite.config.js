import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  // file:// uzerinden (paketlenmis Electron) yuklenince asset yollari
  // rölatif olmali — aksi halde "/assets/..." bulunamaz.
  base: './',
  plugins: [react()],
})
