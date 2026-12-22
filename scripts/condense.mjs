// `npm run condense`: dist/<name>-compact.pdf with 1600 px photos, then a normal rebuild.
// A copy goes to exports/, which is committed, so the light PDF can be shared straight from the repo.
// Sets IMG_PRESET here rather than in package.json, so it works in any shell (Windows cmd included).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DIST, config, mb } from './lib.mjs';

process.env.IMG_PRESET = 'compact';
const { build } = await import('./build.mjs');
await build();
await import('./export-pdf.mjs');
delete process.env.IMG_PRESET;
await build();

const name = `${config().outputName || 'DECA-Book'}-compact.pdf`;
const from = path.join(DIST, name), to = path.join(ROOT, 'exports', name);
if (fs.existsSync(from)) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  console.log(`✓ copied to exports/${name} (${mb(fs.statSync(to).size)})`);
}
