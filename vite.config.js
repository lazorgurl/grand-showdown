import { defineConfig } from 'vite';

export default defineConfig({
  // relative base so the build works from any subpath (GitHub Pages project sites)
  base: './',
  build: {
    chunkSizeWarningLimit: 900,
  },
});
