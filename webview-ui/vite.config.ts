import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../dist/webview',
    emptyOutDir: true,
    target: 'chrome120',
    cssTarget: 'chrome120',
    cssCodeSplit: false,
        chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        entryFileNames: 'webview.js',
        chunkFileNames: 'chunks/[name].js',
        assetFileNames: (assetInfo) => {
          const isCss =
            assetInfo.names?.some((n) => n.endsWith('.css')) ||
            assetInfo.name?.endsWith('.css');
          return isCss ? 'webview.css' : 'assets/[name][extname]';
        }
      }
    }
  }
});