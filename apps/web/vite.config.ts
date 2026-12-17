import { createReadStream, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const target = process.env.API_URL ?? 'http://localhost:3000';

/**
 * Schriften des Zeicheneditors (Wiki) unter /excalidraw/fonts ausliefern; sonst lädt er sie von einem fremden Server.
 * Ohne Xiaolai: 13 MB für chinesische Schriftzeichen.
 */
function excalidrawFonts(): Plugin {
  const root = fileURLToPath(new URL('../../node_modules/@excalidraw/excalidraw/dist/prod/fonts', import.meta.url));
  return {
    name: 'excalidraw-fonts',
    configureServer(server) {
      server.middlewares.use('/excalidraw/fonts', (req, res, next) => {
        const file = normalize(join(root, decodeURIComponent((req.url ?? '').split('?')[0]!)));
        if (!file.startsWith(normalize(root)) || !file.endsWith('.woff2') || !existsSync(file)) return next();
        res.setHeader('Content-Type', 'font/woff2');
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const family of readdirSync(root)) {
        if (family === 'Xiaolai') continue;
        for (const name of readdirSync(join(root, family)).filter((n) => n.endsWith('.woff2')))
          this.emitFile({ type: 'asset', fileName: `excalidraw/fonts/${family}/${name}`, source: readFileSync(join(root, family, name)) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), excalidrawFonts()],
  // Zwei React-Kopien (über Unterpakete) würden die ganze App lahmlegen
  resolve: { dedupe: ['react', 'react-dom'] },
  server: {
    host: process.env.VITE_HOST ?? 'localhost',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target },
      '/auth': { target },
      '/feeds': { target },
      '/embed': { target },
      '/datenschutz': { target },
      '/melden': { target },
      '/privacy': { target },
      '/impressum': { target },
      '/imprint': { target },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
