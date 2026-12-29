// @ts-check
// The Freenet edition of the website: run with `npm run build:freenet`
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import freenet from './integration.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const oetFolder = path.resolve(
    root,
    process.env.OET_DIR ?? '../OpenEnglishTranslation--OET',
);

export default defineConfig({
    root,
    site: 'https://openenglishtranslation.bible/',
    trailingSlash: 'always',
    outDir: './dist-freenet',
    cacheDir: './node_modules/.astro-freenet',
    integrations: [freenet()],
    vite: {
        define: { 'import.meta.env.OET_DIR': JSON.stringify(oetFolder) },
    },
});
