import { defineConfig } from 'vite';

export default defineConfig({
  root: __dirname,
  base: './',
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 1e8, minify: false },
  server: { fs: { allow: ['../..'] } },
});
