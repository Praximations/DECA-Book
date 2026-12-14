// `npm run condense`: dist/<name>-compact.pdf with 1600 px photos, then a normal rebuild.
// Sets IMG_PRESET here rather than in package.json, so it works in any shell (Windows cmd included).
process.env.IMG_PRESET = 'compact';
const { build } = await import('./build.mjs');
await build();
await import('./export-pdf.mjs');
delete process.env.IMG_PRESET;
await build();
