// `npm run present`: writes dist/<name>-Presentation.html, the book as a show that flies from page to page.
// It is one file with the pages, photos, fonts and the stage inside it, so it opens by double-click and
// runs without the internet (copy it to a USB stick for the day). The editor serves the same show at
// /present. The stage itself is present/stage.js and present/stage.css.
//
// `npm run present -- presentation` (a tab's id) writes that tab as a film instead: dist/<name>-<Tab>-Film.html,
// one offline file made from dist/tab-<id>.html. The stage plays a tab as a film (see "film mode" in stage.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readTab, listTabs, tabOutputBase } from './tabs.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
export const PRESENT = path.join(ROOT, 'present');

/** The built book (or a built tab) with the stage added, for a server that also serves the book's own files. */
export function stagePage(bookHtml, base = 'present/') {
  return bookHtml
    .replace('</head>', `<link rel="stylesheet" href="${base}stage.css">\n</head>`)
    .replace('</body>', `<script src="${base}stage.js"></script>\n</body>`);
}

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const local = (ref) => !/^(?:[a-z]+:|\/\/|#|data:)/i.test(ref);
function dataUri(file) {
  const type = MIME[path.extname(file).toLowerCase()];
  if (!type || !fs.existsSync(file)) return null;
  return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
}
/** A stylesheet with what it imports and every font and picture it names written into it. */
function inlineCss(file, seen = new Set()) {
  if (seen.has(file) || !fs.existsSync(file)) return '';
  seen.add(file);
  const dir = path.dirname(file);
  return fs.readFileSync(file, 'utf8')
    .replace(/@import\s+(?:url\()?\s*["']([^"')]+)["']\s*\)?\s*;/g, (all, ref) => (local(ref) ? inlineCss(path.resolve(dir, ref), seen) : all))
    .replace(/url\(\s*["']?([^"')]+)["']?\s*\)/g, (all, ref) => { const d = local(ref) && dataUri(path.resolve(dir, ref.split(/[?#]/)[0])); return d ? `url("${d}")` : all; });
}
const inScript = (js) => js.replace(/<\/(script)/gi, '<\\/$1');

/** One file that needs nothing beside it: the built book, or a built tab (dist/tab-<id>.html). */
export function standalone(bookHtml) {
  let missing = 0;
  const html = bookHtml
    .replace(/<link rel="stylesheet" href="([^"]+)">/g, (all, ref) => (local(ref) ? `<style>\n${inlineCss(path.join(DIST, ref))}\n</style>` : all))
    .replace(/<script src="([^"]+)"><\/script>/g, (all, ref) => (local(ref) ? `<script>\n${inScript(fs.readFileSync(path.join(DIST, ref), 'utf8'))}\n</script>` : all))
    .replace(/(<img\b[^>]*?\ssrc=")([^"]+)(")/g, (all, a, ref, z) => {
      if (!local(ref)) return all;
      const d = dataUri(path.join(DIST, decodeURIComponent(ref)));
      if (!d) { missing++; return all; }
      return a + d + z;
    })
    .replace('</head>', `<style>\n${inlineCss(path.join(PRESENT, 'stage.css'))}\n</style>\n</head>`)
    .replace('</body>', `<script>\n${inScript(fs.readFileSync(path.join(PRESENT, 'stage.js'), 'utf8'))}\n</script>\n</body>`);
  return { html, missing };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const id = process.argv[2];
  const tab = id ? readTab(id) : null;
  if (id && !tab) {
    console.error(`There is no tab called "${id}".`);
    console.error('Tabs: ' + (listTabs().map((t) => `${t.id} (${t.name})`).join(', ') || 'none yet') + '. With no name, the book itself is written.');
    process.exit(1);
  }
  const { build } = await import('./build.mjs');
  await build();
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'book.config.json'), 'utf8'));
  const { html, missing } = standalone(fs.readFileSync(path.join(DIST, tab ? `tab-${tab.id}.html` : 'book.html'), 'utf8'));
  // a tab's file ends in -Film, so a tab called "Presentation" never overwrites the book's own show
  const out = path.join(DIST, tab ? `${tabOutputBase(cfg, tab)}-Film.html` : `${cfg.outputName || 'book'}-Presentation.html`);
  fs.writeFileSync(out, html);
  console.log(`✓ ${tab ? tab.name + ', as a film' : 'Presentation'}  →  ${path.relative(ROOT, out)}  (${(fs.statSync(out).size / 1048576).toFixed(1)} MB, one file, works offline)`);
  if (missing) console.log(`⚠ ${missing} picture(s) could not be put inside the file`);
  console.log('  Open it in Chrome or Edge, press F for full screen and → to move. Press ? for all the keys.');
}
