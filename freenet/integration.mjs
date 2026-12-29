// Turn the normal OET website build into one that works on Freenet, where
// - the site is served from /v1/contract/web/<key>/, so links must be relative
// - nothing can be loaded from other websites, so fonts are bundled
// - visitors download the whole site first, so large files are left out
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_SITE = 'https://openenglishtranslation.bible';
const LEFT_OUT = [
    'Paratext_backups',
    'Reader',
    '404.html',
    'robots.txt',
    'sitemap-index.xml',
    'sitemap-0.xml',
];
const MAX_IMAGE_WIDTH = 1200;

const listFiles = (folder) =>
    fs
        .readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name));

/** Change a root-relative URL into one that's relative to the page or CSS file. */
export function relativeUrl(url, fromFolder, exists) {
    const [, pathname, suffix] = url.match(/^([^?#]*)(.*)$/);
    if (pathname.startsWith('/Paratext_backups/'))
        return PUBLIC_SITE + encodeURI(decodeURI(pathname)) + suffix;
    let target = pathname.replace(/^\/Reader\/?$/, '/Bible/');
    const isPage = !path.posix.extname(target);
    if (isPage && !target.endsWith('/')) target += '/';
    if (!exists(isPage ? `${target}index.html` : target)) return undefined;
    let relative = path.posix.relative(`/${fromFolder}`, target);
    if (isPage) relative = relative ? `${relative}/` : './';
    return relative + suffix;
}

function cleanHtml(html) {
    return (
        html
            // Google Fonts, analytics, and addresses that are only for the web
            .replace(
                /<link\b[^>]*(?:fonts\.(?:googleapis|gstatic)\.com|rel="(?:sitemap|canonical)")[^>]*>/g,
                '',
            )
            .replace(/<meta property="og:url"[^>]*>/g, '')
            .replace(
                /<script>(?:(?!<\/script>)[\s\S])*dataLayer[\s\S]*?<\/script>/g,
                '',
            )
            .replace(/<script\b[^>]*googletagmanager[^>]*>\s*<\/script>/g, '')
            // Freenet blocks other websites in frames, so link to them instead
            .replace(
                /<iframe\b[^>]*\bsrc="([^"]*)"[^>]*>\s*<\/iframe>/g,
                (_, src) =>
                    `<p><a href="${src}" target="_blank" rel="noopener">Open ${new URL(src).hostname} in a new tab</a></p>`,
            )
    );
}

async function shrinkImage(file) {
    const extension = path.extname(file).toLowerCase();
    if (!['.jpg', '.png', '.webp'].includes(extension)) return;
    let image = sharp(fs.readFileSync(file))
        .rotate()
        .resize({ width: MAX_IMAGE_WIDTH, withoutEnlargement: true });
    if (extension === '.jpg')
        image = image.jpeg({ quality: 68, mozjpeg: true });
    else if (extension === '.webp') image = image.webp({ quality: 60 });
    else image = image.png({ palette: true, compressionLevel: 9 });
    const smaller = await image.toBuffer();
    if (smaller.length < fs.statSync(file).size)
        fs.writeFileSync(file, smaller);
}

export default function freenet() {
    return {
        name: 'oet-freenet',
        hooks: {
            'astro:config:setup': ({ injectRoute }) => {
                for (const [pattern, page] of [
                    ['/Bible', 'index'],
                    ['/Bible/[book]', 'book'],
                    ['/Bible/[book]/[chapter]', 'chapter'],
                ])
                    injectRoute({
                        pattern,
                        entrypoint: path.join(here, `pages/${page}.astro`),
                    });
            },
            'astro:build:done': async ({ dir, logger }) => {
                const root = fileURLToPath(dir);
                for (const name of LEFT_OUT)
                    fs.rmSync(path.join(root, name), {
                        recursive: true,
                        force: true,
                    });
                fs.cpSync(path.join(here, 'fonts'), path.join(root, 'fonts'), {
                    recursive: true,
                });

                const files = listFiles(root);
                const present = new Set(
                    files.map((file) => `/${path.relative(root, file)}`),
                );
                const exists = (url) => present.has(decodeURI(url));
                const missing = new Map();
                await Promise.all(files.map(shrinkImage));
                for (const file of files) {
                    const extension = path.extname(file);
                    if (extension !== '.html' && extension !== '.css') continue;
                    const folder = path.relative(root, path.dirname(file));
                    const convert = (url) => {
                        const result = relativeUrl(url, folder, exists);
                        if (!result)
                            missing.set(url, path.relative(root, file));
                        return result ?? url;
                    };
                    let text = fs.readFileSync(file, 'utf8');
                    if (extension === '.html') {
                        text = cleanHtml(text)
                            .replace(
                                /\b(href|src)="(\/(?!\/)[^"]*)"/g,
                                (_, name, url) => `${name}="${convert(url)}"`,
                            )
                            .replace(
                                '</head>',
                                `<link rel="stylesheet" href="${convert('/fonts/fonts.css')}"></head>`,
                            );
                    }
                    text = text.replace(
                        /url\((['"]?)(\/(?!\/)[^'")]*)\1\)/g,
                        (_, quote, url) =>
                            `url(${quote}${convert(url)}${quote})`,
                    );
                    fs.writeFileSync(file, text);
                }
                for (const [url, page] of missing)
                    logger.warn(`Broken link to ${url} (in ${page})`);
                logger.info(`${files.length} files ready for Freenet`);
            },
        },
    };
}
