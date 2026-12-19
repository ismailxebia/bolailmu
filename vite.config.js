import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    {
      // the import map in index.html is only for serving the source without
      // Vite; the bundle has no bare imports left
      name: 'drop-dev-importmap',
      apply: 'build',
      transformIndexHtml: (html) => html.replace(/\s*<!-- dev-importmap:[\s\S]*?<\/script>/, ''),
    },
  ],
  // relative asset paths: the built dist/ works from any sub-folder (e.g. GitHub Pages)
  base: './',
  build: {
    target: 'es2020',
    // three.js alone is ~600 kB minified (+ the glTF loader and animation
    // system for the player); one chunk is fine for this scene
    chunkSizeWarningLimit: 1100,
  },
});
