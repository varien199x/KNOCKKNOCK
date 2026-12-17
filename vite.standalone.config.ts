import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Self-contained single-file HTML build (`dist-standalone/index.html`) that runs directly
 * via `file://` (double-click from a folder or flash drive, zero local HTTP server required).
 * Keeps the normal GitHub Pages build (`vite.config.ts`) unaffected.
 */
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: {
    outDir: 'dist-standalone',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    minify: 'esbuild',
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        inlineDynamicImports: true
      }
    }
  }
});
