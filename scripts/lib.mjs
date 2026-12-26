import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIST = path.join(ROOT, 'dist');
export const BOOK_HTML = path.join(DIST, 'book.html');
export const config = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'book.config.json'), 'utf8'));

// Playwright is pre-installed globally in this environment; fall back to a local install.
export async function chromium() {
  const require = createRequire(import.meta.url);
  let pw;
  try { pw = require('playwright'); } catch {
    try { pw = await import('playwright'); } catch {
      throw new Error('Exporting needs the Playwright browser, which is not installed on this computer.\n' +
        '  Install it once with:  npm i -D playwright   then   npx playwright install chromium\n' +
        '  (or ask a Claude session to export: it works there without any setup)');
    }
  }
  return pw.chromium || pw.default.chromium;
}
/** Starts the browser. If this Playwright version's own browser was never downloaded, uses one that is already on the computer. */
export async function launchBrowser(options = {}) {
  const c = await chromium();
  try { return await c.launch(options); }
  catch (e) {
    const spare = [process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium'].find((f) => f && fs.existsSync(f));
    if (!spare || !/Executable doesn't exist|playwright install/i.test(String(e.message))) throw e;
    return c.launch({ ...options, executablePath: spare });
  }
}

/** The tab an export is for (scripts/export-tab.mjs sets DECA_TAB); empty for the book. */
export const exportTab = () => (/^[a-z0-9][a-z0-9-]{0,39}$/.test(process.env.DECA_TAB || '') ? process.env.DECA_TAB : '');

/** Open dist/book.html (or the tab's page when DECA_TAB is set) and wait until runtime.js finished numbering, TOC and charts. */
export async function openBook({ scale = 1, width = 1000 } = {}) {
  const tab = exportTab();
  const html = path.join(DIST, tab ? `tab-${tab}.html` : 'book.html');
  if (!fs.existsSync(html)) throw new Error(`dist/${path.basename(html)} missing — run \`npm run build\` first`);
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: Math.max(1000, Math.ceil(width)), height: 1200 }, deviceScaleFactor: scale });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(pathToFileURL(html).href);
  await page.waitForFunction(() => window.__bookReady === true, null, { timeout: 30000 });
  if (errors.length) console.warn('⚠ Browser errors:\n  ' + errors.join('\n  '));
  return { browser, page };
}

export const mb = (bytes) => (bytes / 1024 / 1024).toFixed(2) + ' MB';
