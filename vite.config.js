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
    // Cache the engine independently of gameplay and the on-demand styles.
    // Keep Three addons (especially optional bloom) outside this group.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]build[\\/]/ }],
        },
      },
    },
    chunkSizeWarningLimit: 1100,
  },
});
