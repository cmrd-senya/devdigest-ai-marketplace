import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://cmrd-senya.github.io',
  base: '/devdigest-ai-marketplace/', // GitHub Pages serves a project site from a subdirectory
  trailingSlash: 'always',
  devToolbar: { enabled: false },
  vite: {
    resolve: {
      alias: {
        // The leak check builds the site from a test catalog, see scripts/check-leaks.mjs.
        '#catalog': process.env.CATALOG_FILE ?? fileURLToPath(new URL('./src/data/catalog.json', import.meta.url))
      }
    }
  }
});
