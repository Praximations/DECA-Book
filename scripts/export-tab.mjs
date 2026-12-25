// Downloads of a tab (src/tabs/<id>/, see tabs.mjs). The editor's Download menu runs this; by hand:
//
//   node scripts/export-tab.mjs presentation pdf       its pages as a PDF, at their own size
//   node scripts/export-tab.mjs presentation pptx      an editable PowerPoint (for Canva or Google Slides)
//   node scripts/export-tab.mjs presentation film      one file that plays it as a film, offline
//   node scripts/export-tab.mjs presentation images    every page as a picture, in a zip
//
// The files land in dist/ as <book name>-<tab name>.<ext>.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DIST, config, mb } from './lib.mjs';
import { readTab, listTabs, tabOutputBase } from './tabs.mjs';

const [id, kind] = process.argv.slice(2);
const tab = readTab(id);
if (!tab || !['pdf', 'pptx', 'film', 'images'].includes(kind)) {
  console.error('Use: node scripts/export-tab.mjs <tab> pdf | pptx | film | images');
  console.error('Tabs: ' + (listTabs().map((t) => `${t.id} (${t.name})`).join(', ') || 'none yet'));
  process.exit(1);
}
process.env.DECA_TAB = tab.id;
const cfg = config();
const base = path.join(DIST, tabOutputBase(cfg, tab));
const said = (file, extra = '') => console.log(`✓ ${tab.name}  →  ${path.relative(ROOT, file)}  (${mb(fs.statSync(file).size)}${extra})`);

const { build } = await import('./build.mjs');
await build({ quiet: true, clean: false });

if (kind === 'pptx') {
  await import('./export-pptx.mjs');
} else if (kind === 'film') {
  const { standalone } = await import('./present.mjs');
  const { html, missing } = standalone(fs.readFileSync(path.join(DIST, `tab-${tab.id}.html`), 'utf8'));
  fs.writeFileSync(base + '-Film.html', html);
  said(base + '-Film.html', ', one file, works offline');
  if (missing) console.log(`⚠ ${missing} picture(s) could not be put inside the file`);
  console.log('  Open it in Chrome or Edge, press F for full screen and → to move. Press ? for all the keys.');
} else {
  const { openBook } = await import('./lib.mjs');
  const { browser, page } = await openBook({ scale: kind === 'images' ? 2 : 1, width: tab.w * 96 + 80 });
  if (kind === 'pdf') {
    await page.emulateMedia({ media: 'print' });
    await page.pdf({ path: base + '.pdf', width: `${tab.w}in`, height: `${tab.h}in`, printBackground: true, tagged: true });
    said(base + '.pdf');
  } else {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    const pages = await page.$$('.page');
    for (let i = 0; i < pages.length; i++) zip.file(`${tab.name.replace(/[^A-Za-z0-9]+/g, '-')}-${String(i + 1).padStart(2, '0')}.png`, await pages[i].screenshot({ type: 'png' }));
    fs.writeFileSync(base + '-Pictures.zip', await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' }));
    said(base + '-Pictures.zip', `, ${pages.length} picture${pages.length === 1 ? '' : 's'}`);
  }
  await browser.close();
}
