// `npm run test:book`: checks `npm run book` (scripts/book.mjs), the tools an AI agent uses on the book.
//
// It copies the project into a temporary folder (without .git, node_modules, dist), adds a small page of its
// own, runs every command there and compares the answers with the files. Nothing is written in the project
// itself, nothing is fetched, and the copy is removed at the end. The checks on the real pages only say what
// must hold for any page, so they keep passing when the team rewrites the book.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['.git', 'node_modules', 'dist', '.live', 'exports']);
const FIX = 'p90-book-test.html';

let passed = 0;
const failed = [];
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`  ✓ ${name}`); }
  else { failed.push(name); console.log(`  ✗ ${name}${detail ? `\n      ${String(detail).split('\n').join('\n      ')}` : ''}`); }
}
const note = (text) => console.log(`  · ${text}`);

/* ---------- a private copy of the project ---------- */
if (!fs.existsSync(path.join(ROOT, 'node_modules', 'parse5'))) {
  console.error('✗ The tools are not installed yet. Run `npm install` once in the project folder, then try again.');
  process.exit(1);
}
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deca-book-test-'));
const COPY = path.join(TMP, 'book');
const LINK = path.join(COPY, 'node_modules');
let linked = false;

function makeCopy() {
  fs.cpSync(ROOT, COPY, { recursive: true, filter: (src) => src === ROOT || !SKIP.has(path.basename(src)) || path.dirname(src) !== ROOT });
  try {
    fs.symlinkSync(path.join(ROOT, 'node_modules'), LINK, 'junction');   // a junction on Windows (no admin rights needed), a link elsewhere
    linked = true;
  } catch {
    // no links on this disk: copy the one package the tools cannot do without (and what it needs)
    for (const pkg of ['parse5', 'entities']) {
      const from = path.join(ROOT, 'node_modules', pkg);
      if (fs.existsSync(from)) fs.cpSync(from, path.join(LINK, pkg), { recursive: true });
    }
    note('node_modules could not be linked, so the copy has only the page reader: picture sizes are not checked in this run');
  }
}
function removeCopy() {
  // take the link away first, and never delete through it
  if (linked) {
    try { fs.unlinkSync(LINK); } catch { try { fs.rmdirSync(LINK); } catch { /* checked below */ } }
    let still = true;
    try { fs.lstatSync(LINK); } catch { still = false; }
    if (still) { console.log(`  · could not remove the link ${LINK}: the temporary folder is left in place, delete it by hand`); return; }
  }
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 3 });
}

/* ---------- running the tool in the copy ---------- */
function run(...args) {
  const r = spawnSync(process.execPath, [path.join(COPY, 'scripts', 'book.mjs'), ...args], {
    cwd: COPY, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, LIVE_NAME: 'Test agent' },
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}
function json(...args) {
  const r = run(...args, '--json');
  try { return { ...r, data: JSON.parse(r.out) }; } catch { return { ...r, data: null }; }
}
const read = (...p) => fs.readFileSync(path.join(COPY, ...p), 'utf8');
const pagePath = (f) => path.join(COPY, 'src', 'pages', f);
/** Everything a read-only command must leave alone, as one string. */
function fingerprint() {
  const rows = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else { const s = fs.statSync(p); rows.push(`${p}:${s.size}:${s.mtimeMs}`); }
    }
  };
  walk(path.join(COPY, 'src', 'pages')); walk(path.join(COPY, 'src', 'assets', 'images', 'raw')); walk(path.join(COPY, 'docs'));
  return rows.sort().join('\n');
}

/* ---------- a small PNG, made here so the test needs no image library ---------- */
function png(width, height, alpha) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = alpha ? 6 : 2;
  const px = alpha ? [154, 143, 106, 0] : [154, 143, 106];
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => px).flat())]);
  const data = zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', data), chunk('IEND', Buffer.alloc(0))]);
}

/* ---------- the test's own page: every line is known, so the answers can be checked exactly ---------- */
const FIXTURE = `<!-- A page for scripts/book-test.mjs. It exists only in the test's temporary copy. -->
<section class="page body">
  <header class="running-head">
    <span class="rh-section">Test Section</span>
    <span class="rh-sub">A test page</span>
  </header>
  <h2><span class="letter">Z.</span> A test heading for {{business}}</h2>
  <div class="grid-2">
    <div class="stack">
      <p>{{business}} is named here, and the first paragraph has <b>bold words</b> in it.</p>
      <p>The second paragraph is the one the test comments on.</p>
    </div>
    <figure class="fig">
      <img src="assets/images/photo-placeholder.jpg" alt="Photo to add: a bowl of olives on a stone wall">
      <figcaption>A caption</figcaption>
    </figure>
  </div>
  <table class="data">
    <thead><tr><th>Measure</th><th>Value</th></tr></thead>
    <tbody>
      <tr><td>Members</td><td class="num">120</td></tr>
    </tbody>
  </table>
  <p>Still blank: [write this] and 00%.</p>
  <img class="h-s" src="assets/images/photo-placeholder-wide.jpg" alt="Photo to add: the founder at the market">
</section>
`;
const FIX_SRC = `src/pages/${FIX}`;

function main() {
  console.log('Book tools test (npm run book)\n');
  makeCopy();
  fs.writeFileSync(pagePath(FIX), FIXTURE);
  // and a tab of its own (src/tabs/): two slides whose lines are known
  const TAB_DIR = path.join(COPY, 'src', 'tabs', 'zz-test');
  fs.mkdirSync(TAB_DIR, { recursive: true });
  fs.writeFileSync(path.join(TAB_DIR, 'tab.json'), JSON.stringify({ name: 'Test deck', shape: 'slide', order: 99 }));
  fs.writeFileSync(path.join(TAB_DIR, '01-opening.html'), '<section class="page slide middle">\n  <h1>Opening</h1>\n</section>\n');
  fs.writeFileSync(path.join(TAB_DIR, '02-numbers.html'), '<section class="page slide">\n  <h2>Three numbers</h2>\n  <p>One sentence about {{business}}.</p>\n</section>\n');
  // start without comments or photo marks, whatever the project has: the counts below are then exact
  fs.rmSync(path.join(COPY, 'docs', 'comments'), { recursive: true, force: true });
  fs.rmSync(path.join(COPY, 'docs', 'photos.json'), { force: true });

  const files = fs.readdirSync(path.join(COPY, 'src', 'pages')).filter((f) => f.endsWith('.html')).sort();
  const sources = Object.fromEntries(files.map((f) => [f, read('src', 'pages', f)]));
  const placeholdersIn = (text) => (text.match(/<img\b[^>]*\bsrc="[^"]*photo-placeholder[^"]*"/g) || []).length;
  const placeholders = files.reduce((n, f) => n + placeholdersIn(sources[f]), 0);

  /* ----- help ----- */
  console.log('Commands');
  const help = run();
  check('with no command it lists the commands', help.code === 0 && ['map', 'page', 'todo', 'comment', 'done', 'photos', 'briefs', 'place', 'mark', 'blocks'].every((c) => new RegExp(`^\\s+${c}\\b`, 'm').test(help.out)));
  const wrong = run('nonsense');
  check('an unknown command is refused', wrong.code === 1 && /no command "nonsense"/.test(wrong.err), wrong.err);

  /* ----- map ----- */
  console.log('\nmap');
  const map = json('map');
  const pages = map.data?.pages || [];
  check('lists every page file, in order', map.code === 0 && JSON.stringify(pages.map((p) => p.file)) === JSON.stringify(files), `${pages.length} listed, ${files.length} files\n${map.err}`);
  const body = pages.filter((p) => p.number);
  check('numbers the body pages 1, 2, 3… and leaves the title page and contents out', body.length === files.filter((f) => /^p\d+/.test(f)).length && body.every((p, i) => p.number === i + 1));
  check('counts the photos still to add', map.data?.totals?.photosToAdd === placeholders, `map says ${map.data?.totals?.photosToAdd}, the files have ${placeholders}`);
  const fx = pages.find((p) => p.file === FIX);
  check('reads a page: section, headings, words, blanks, photos', !!fx && fx.section === 'Test Section' && fx.headings.length === 1 && /^Z\. A test heading for \S/.test(fx.headings[0].text) &&
    fx.words > 30 && fx.blanks.brackets === 1 && fx.blanks.zeros === 1 && fx.photos.length === 2 && fx.photos.every((p) => p.placeholder) && fx.status === 'todo', JSON.stringify(fx, null, 1));
  const mapText = run('map');
  check('the plain listing names every file too', mapText.code === 0 && files.every((f) => mapText.out.includes(f)));

  /* ----- page ----- */
  console.log('\npage');
  let wrongLines = [], wrongTree = [], elements = 0;
  for (const f of files) {
    const r = json('page', f);
    if (!r.data) { wrongLines.push(`${f}: no answer (${r.err.trim()})`); continue; }
    const lines = sources[f].split('\n'), seen = new Set(['page']);
    for (const e of r.data.elements) {
      elements++;
      // an element starts where its opening tag is written (an icon: where its {{icon name}} is written)
      const line = lines[e.line - 1] || '';
      if (e.line === null || !(new RegExp(`<${e.tag}\\b`, 'i').test(line) || (e.tag === 'svg' && line.includes('{{icon ')))) wrongLines.push(`${f} ${e.path} <${e.tag}> line ${e.line}`);
      // and its path is its parent's path plus its place among the children
      const parts = e.path.split('.'), parent = parts.slice(0, -1).join('.') || 'page', n = +parts.at(-1);
      if (!seen.has(parent) || (n > 0 && !seen.has([...parts.slice(0, -1), n - 1].join('.')))) wrongTree.push(`${f} ${e.path}`);
      seen.add(e.path);
    }
  }
  check(`every element's line is where its tag starts (${elements} elements on ${files.length} pages)`, elements > 0 && !wrongLines.length, wrongLines.slice(0, 8).join('\n'));
  check('every path follows from its parent and the element before it', !wrongTree.length, wrongTree.slice(0, 8).join('\n'));

  const fxPage = json('page', 'p90').data;
  const el = (p) => fxPage?.elements.find((e) => e.path === p);
  check('paths and lines are exact on a known page, also after a {{placeholder}}',
    el('1')?.tag === 'h2' && el('1')?.line === 7 && el('2.0.0')?.line === 10 && el('2.0.0.0')?.tag === 'b' &&
    el('2.0.1')?.line === 11 && el('2.0.1')?.text === 'The second paragraph is the one the test comments on.' &&
    el('2.1.0')?.tag === 'img' && el('2.1.0')?.line === 14 && el('2.1.0')?.placeholder === true &&
    el('3.1.0')?.tag === 'tr' && el('3.1.0')?.line === 21 && el('3.1.0.1')?.text === '120' && el('5')?.tag === 'img' && el('5')?.line === 25,
    JSON.stringify(fxPage?.elements.map((e) => [e.path, e.tag, e.line]), null, 0));
  const sameFile = ['p90', FIX, 'book-test', String(body.length), FIX_SRC].map((a) => json('page', a).data?.file);
  check('a page can be named by file, number or name', sameFile.every((f) => f === FIX), sameFile.join(', '));
  const tree = run('page', 'p90');
  check('the plain tree folds table cells in and shows the row', /^3\.1\.0\s+21\s+tr\s+Members \| 120$/m.test(tree.out) && !/^3\.1\.0\.0\b/m.test(tree.out) && /^2\.1\.0\s+14\s+img\s+PHOTO TO ADD/m.test(tree.out), tree.out);
  const noPage = run('page', 'p77');
  check('an unknown page is refused', noPage.code === 1 && /no page/i.test(noPage.err), noPage.err);

  /* ----- tabs ----- */
  console.log('\ntabs');
  const tabRow = json('map').data?.tabs?.find((t) => t.id === 'zz-test');
  check('map lists a tab after the book, with its pages', !!tabRow && tabRow.name === 'Test deck' && tabRow.unit === 'slide' && tabRow.pages.length === 2 &&
    tabRow.pages[1].id === 'zz-test/2' && tabRow.pages[1].title === 'Three numbers' && tabRow.pages[1].words > 5 && /Tab "Test deck" · 2 slides/.test(run('map').out), JSON.stringify(tabRow, null, 1));
  const slide = json('page', 'zz-test/2');
  check('a page of a tab is read like a page of the book: path, line, text', slide.code === 0 && slide.data?.source === 'src/tabs/zz-test/02-numbers.html' &&
    slide.data.elements?.some((e) => e.path === '0' && e.line === 2 && e.text === 'Three numbers'), slide.err || JSON.stringify(slide.data, null, 1).slice(0, 600));
  const sameSlide = [json('page', 'zz-test/numbers'), json('page', 'zz-test/02-numbers.html'), json('page', 'src/tabs/zz-test/02-numbers.html'), json('page', 'Test deck/2')].map((r) => r.data?.file);
  check('it can be named by number, name or file', sameSlide.every((f) => f === 'zz-test/02-numbers.html'), sameSlide.join(', '));
  const noTab = run('page', 'no-such-tab/1'), noSlide = run('page', 'zz-test/9');
  check('an unknown tab or page is refused, naming what there is', noTab.code === 1 && /zz-test/.test(noTab.err) && noSlide.code === 1 && /has 2/.test(noSlide.err), noTab.err + noSlide.err);
  const onSlide = json('comment', 'zz-test/2', '1', 'prompt', 'Say this in fewer words');
  const slideTodo = json('todo').data?.prompts?.find((c) => c.id === onSlide.data?.id);
  check('a prompt on a slide is in the to-do list with its file and line', onSlide.code === 0 && !!slideTodo && slideTodo.where === 'src/tabs/zz-test/02-numbers.html:3' && /slide 2 of Test deck/.test(slideTodo.pageName),
    onSlide.err + JSON.stringify(slideTodo));
  if (onSlide.data?.id) fs.rmSync(path.join(COPY, 'docs', 'comments', onSlide.data.id + '.json'), { force: true });

  /* ----- comments ----- */
  console.log('\ncomment, todo, done');
  const plan = json('comment', 'p90', 'page', 'plan', 'Ask the team for the real photo', '--by', 'Tester');
  const like = json('comment', 'p90', '1', 'like', '--by', 'Tester');
  const prompt = json('comment', 'p90', '2.0.1', 'prompt', 'Make this paragraph shorter', '--by', 'Tester');
  const id = prompt.data?.id;
  check('leaves a prompt, a plan and a like', prompt.code === 0 && plan.code === 0 && like.code === 0 && /^c-[a-z0-9]+-[a-z0-9]+$/.test(id || '') && fs.existsSync(path.join(COPY, 'docs', 'comments', `${id}.json`)), prompt.err + plan.err + like.err);
  const unsigned = json('comment', 'p90', '4', 'plan', 'A note without a name');
  check('a note without --by still carries a name', unsigned.code === 0 && !!unsigned.data?.by, JSON.stringify(unsigned.data));
  const empty = run('comment', 'p90', '2.0.1', 'prompt');
  const nowhere = run('comment', 'p90', '9.9', 'plan', 'x');
  check('refuses a prompt without text and a position that does not exist', empty.code === 1 && nowhere.code === 1 && /no element at 9\.9/.test(nowhere.err), empty.err + nowhere.err);

  let todo = json('todo').data;
  let mine = todo?.prompts.find((p) => p.id === id);
  check('todo gives the prompt its file, line and current HTML', !!mine && mine.where === `${FIX_SRC}:11` && mine.path === '2.0.1' && mine.found === 'same' &&
    mine.html === '<p>The second paragraph is the one the test comments on.</p>' && mine.by === 'Tester', JSON.stringify(mine, null, 1));
  check('todo keeps prompts, plans and likes apart', todo?.prompts.length === 1 && todo?.plans.length === 2 && todo?.likes.length === 1 && todo.plans.some((p) => p.path === 'page' && p.found === 'page'));
  const todoText = run('todo').out;
  const order = ['PROMPTS', 'PLANS', 'KEEP AS IT IS'].map((h) => todoText.indexOf(h));
  check('the plain list puts prompts first, then plans, then likes, with the command to tick off', order[0] === 0 && order[0] < order[1] && order[1] < order[2] && todoText.includes(`done ${id}`), todoText);
  const pageWith = run('page', 'p90').out;
  check('the page tree shows the prompt under its element', new RegExp(`^2\\.0\\.1 .*\\n\\s+>> PROMPT ${id}: Make this paragraph shorter`, 'm').test(pageWith), pageWith);
  const counted = json('map').data?.pages.find((p) => p.file === FIX)?.comments;
  check('map counts the open comments by kind', counted?.prompt === 1 && counted?.plan === 2 && counted?.like === 1, JSON.stringify(counted));

  // someone adds a paragraph above: the element moves down one place and one line
  const withNew = read('src', 'pages', FIX).replace('      <p>{{business}} is named', '      <p>A paragraph added later.</p>\n      <p>{{business}} is named');
  fs.writeFileSync(pagePath(FIX), withNew);
  mine = json('todo').data?.prompts.find((p) => p.id === id);
  check('finds the element again after it moved', mine?.found === 'moved' && mine?.path === '2.0.2' && mine?.where === `${FIX_SRC}:12` && /second paragraph/.test(mine?.html || ''), JSON.stringify(mine, null, 1));
  // and then its words are rewritten: no longer certain, and it says so
  fs.writeFileSync(pagePath(FIX), withNew.replace('The second paragraph is the one the test comments on.', 'Entirely different words now.'));
  mine = json('todo').data?.prompts.find((p) => p.id === id);
  check('says so when it cannot be sure which element was meant', ['changed', 'lost'].includes(mine?.found) && !!mine?.note, JSON.stringify(mine, null, 1));
  fs.writeFileSync(pagePath(FIX), FIXTURE);

  const done = run('done', id, 'Cut to one sentence', '--by', 'Tester');
  const saved = JSON.parse(read('docs', 'comments', `${id}.json`));
  todo = json('todo').data;
  check('done ticks it off with a note, and it leaves the list', done.code === 0 && saved.done === true && saved.reply === 'Cut to one sentence' && !todo.prompts.some((p) => p.id === id), done.err + JSON.stringify(saved));
  const reopen = run('reopen', id.slice(0, id.length - 2));
  check('reopen brings it back (a shortened id is enough)', reopen.code === 0 && json('todo').data.prompts.some((p) => p.id === id), reopen.err);
  check('an unknown id is refused', run('done', 'c-nothing-000').code === 1);

  /* ----- photos and blocks ----- */
  console.log('\nphotos, blocks');
  const photos = json('photos');
  const raws = fs.readdirSync(path.join(COPY, 'src', 'assets', 'images', 'raw')).filter((f) => /\.(jpe?g|png|webp|heic|tiff?|svg)$/i.test(f));
  check('lists every photo in the library with how it is used', photos.code === 0 && photos.data?.photos.length === raws.length &&
    photos.data.photos.every((p) => ['in use', 'might use', 'not used'].includes(p.state) && p.built.startsWith('assets/images/')) &&
    photos.data.photos.find((p) => p.raw === 'photo-placeholder.jpg')?.usedOn.includes('p90'), photos.err);
  if (linked) check('knows each photo\'s size in pixels', photos.data?.photos.filter((p) => !/\.svg$/i.test(p.raw)).every((p) => p.size?.width > 0 && p.size?.height > 0));
  const blocks = json('blocks');
  check('lists the building blocks with their HTML', blocks.code === 0 && blocks.data?.length > 2 && blocks.data.every((g) => g.items.length && g.items.every((i) => i.label && /^</.test(i.html.trim()))), blocks.err);

  /* ----- briefs ----- */
  console.log('\nbriefs');
  const briefs = json('briefs', '--no-measure');
  const list = briefs.data?.briefs || [];
  check('there is a brief for every placeholder photo', briefs.code === 0 && list.length === placeholders && briefs.data.count === placeholders, `${list.length} briefs, ${placeholders} placeholders\n${briefs.err}`);
  check('every brief points at the line of its <img>', list.length > 0 && list.every((b) => {
    const [, f, n] = /^src\/pages\/(.+):(\d+)$/.exec(b.where) || [];
    return f && /photo-placeholder/.test((sources[f] || '').split('\n')[n - 1] || '');
  }));
  check('every brief gives a shape, a size with a 2400 px long edge and the command to place it', list.every((b) => b.shape && Math.max(b.make.width, b.make.height) === 2400 && Math.min(b.make.width, b.make.height) > 0 &&
    b.place.includes(`place <your-file> ${b.page} ${b.path} --ai`) && ['scene', 'stand-in', 'real-only'].includes(b.kind)));
  const scene = list.find((b) => b.file === FIX && b.path === '2.1.0'), real = list.find((b) => b.file === FIX && b.path === '5');
  check('a scene gets a prompt in the house style; a named real person is never to be generated',
    scene?.kind === 'scene' && scene.wanted === 'A bowl of olives on a stone wall' && scene.prompt.startsWith('A bowl of olives on a stone wall.') && scene.prompt.length > 60 &&
    real?.kind === 'real-only' && real.prompt === '' && /house style/i.test(briefs.data.style || ''), JSON.stringify([scene, real], null, 1));
  const briefText = run('briefs', '--no-measure').out;
  check('the plain briefs say they are estimates and print the house style once', /estimates/.test(briefText) && (briefText.match(/HOUSE STYLE/g) || []).length === 1 && /Leave the placeholder/.test(briefText) &&
    /then the house style: \S/.test(briefText) && briefText.includes('place <your-file> p90 2.1.0 --ai --alt "A bowl of olives on a stone wall"'));

  const untouched = fingerprint();
  for (const args of [['map'], ['page', 'p90'], ['page', 'p90', '--all'], ['todo'], ['photos'], ['blocks'], ['briefs', '--no-measure'], ['help']]) { run(...args); run(...args, '--json'); }
  check('the reading commands write nothing in the pages, the photos or docs/', fingerprint() === untouched);

  const measured = json('briefs');
  if (measured.data?.measured) {
    const m = measured.data.briefs, own = m.filter((b) => b.file === FIX);
    const sane = (b) => b.measured && b.box.inches[0] > 0.2 && b.box.inches[1] > 0.2 && b.box.inches[0] < 9 && b.box.inches[1] < 11.5 && Math.max(b.make.width, b.make.height) === 2400;
    check('measures a picture\'s real box on the built page', m.length === placeholders && own.length === 2 && own.every(sane) && m.filter((b) => b.measured).every(sane),
      JSON.stringify(m.filter((b) => !sane(b)).map((b) => [b.where, b.box])));
    const wide = own.find((b) => b.path === '5');
    check('and takes the shape from the box, not from the placeholder file', wide.box.inches[0] > wide.box.inches[1] && Math.abs(wide.make.width / wide.make.height - wide.box.inches[0] / wide.box.inches[1]) < 0.05, JSON.stringify(wide));
  } else {
    check('falls back to an estimate when the book cannot be opened in a browser', measured.code === 0 && measured.data?.briefs.length === placeholders && !!measured.data.note, measured.err);
    note(`sizes were not measured in this run: ${measured.data?.note || measured.err.trim()}`);
  }

  /* ----- place ----- */
  console.log('\nplace, mark');
  const pic = path.join(TMP, 'Olive Bowl (Stand-in) #2.PNG'), cut = path.join(TMP, 'cut out.png');
  fs.writeFileSync(pic, png(40, 30, false));
  fs.writeFileSync(cut, png(20, 20, true));
  const rawDir = path.join(COPY, 'src', 'assets', 'images', 'raw');
  const rawBefore = fs.readdirSync(rawDir).sort().join('|');

  const notImg = run('place', pic, 'p90', '2.0.1');
  check('refuses to place a picture on something that is not an <img>, and copies nothing', notImg.code === 1 && /not a picture/.test(notImg.err) &&
    fs.readdirSync(rawDir).sort().join('|') === rawBefore && read('src', 'pages', FIX) === FIXTURE, notImg.err);
  const figure = run('place', pic, 'p90', '2.1');
  check('and says where the picture is when a figure was named', figure.code === 1 && /picture inside it is at 2\.1\.0/.test(figure.err), figure.err);

  const placed = json('place', pic, 'p90', '2.1.0', '--ai', '--alt', 'A bowl of olives on a "stone" wall & more', '--folder', 'Stand-ins');
  const after = read('src', 'pages', FIX);
  const wantLine = '      <img src="assets/images/olive-bowl-stand-in-2.jpg" alt="A bowl of olives on a &quot;stone&quot; wall &amp; more">';
  const a = FIXTURE.split('\n'), b = after.split('\n');
  const changed = a.map((l, i) => (l === b[i] ? null : i + 1)).filter(Boolean);
  check('copies the file into the library under a safe name', placed.code === 0 && placed.data?.raw === 'olive-bowl-stand-in-2.png' && fs.existsSync(path.join(rawDir, 'olive-bowl-stand-in-2.png')) &&
    fs.readFileSync(path.join(rawDir, 'olive-bowl-stand-in-2.png')).equals(fs.readFileSync(pic)), placed.err + placed.out);
  check('changes that one <img>\'s src and alt and nothing else in the page', a.length === b.length && changed.length === 1 && changed[0] === 14 && b[13] === wantLine, `lines changed: ${changed.join(', ')}\n${b[13]}`);
  const meta = JSON.parse(read('docs', 'photos.json'));
  check('records it in docs/photos.json as made by an AI, in its folder', meta.photos['olive-bowl-stand-in-2.png']?.ai === true && meta.photos['olive-bowl-stand-in-2.png']?.folder === 'Stand-ins' && meta.folders.includes('Stand-ins'), JSON.stringify(meta));

  const again = json('place', pic);
  check('never writes over a photo that is already there', again.code === 0 && again.data?.raw === 'olive-bowl-stand-in-2-2.png' && again.data.page === null, again.err);
  const maybe = json('place', cut, '--maybe');
  check('a picture with transparency stays a PNG; --maybe files it under "might use"', maybe.code === 0 && maybe.data?.built === 'assets/images/cut-out.png' && JSON.parse(read('docs', 'photos.json')).photos['cut-out.png']?.maybe === true, maybe.err + maybe.out);

  const lib = json('photos').data?.photos || [];
  const mineNow = lib.find((p) => p.raw === 'olive-bowl-stand-in-2.png');
  check('photos shows it in use on its page, marked AI', mineNow?.state === 'in use' && mineNow.usedOn.includes('p90') && mineNow.ai === true && mineNow.folder === 'Stand-ins' &&
    lib.find((p) => p.raw === 'cut-out.png')?.state === 'might use', JSON.stringify(mineNow));
  check('and that spot no longer needs a brief', json('briefs', '--no-measure').data?.count === placeholders - 1);

  const svgBad = path.join(TMP, 'bad.svg'), text = path.join(TMP, 'notes.txt'), nothing = path.join(TMP, 'empty.jpg');
  fs.writeFileSync(svgBad, '<svg xmlns="http://www.w3.org/2000/svg" onload="go()"><rect width="4" height="4"/></svg>');
  fs.writeFileSync(text, 'not a picture'); fs.writeFileSync(nothing, '');
  const refusals = [run('place', svgBad), run('place', text), run('place', nothing), run('place', path.join(TMP, 'missing.jpg')), run('place', pic, 'p90')];
  check('refuses an SVG with code in it, a file that is not an image, an empty file, a missing file and half a position', refusals.every((r) => r.code === 1 && r.err.startsWith('✗')), refusals.map((r) => `${r.code} ${r.err.trim()}`).join('\n'));
  const svgOk = path.join(TMP, 'Diagram One.svg');
  fs.writeFileSync(svgOk, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>');
  const svg = json('place', svgOk, 'p90', '5', '--ai');
  check('an SVG diagram is placed as it is, and an alt it was not given is left alone', svg.code === 0 && svg.data?.built === 'assets/images/diagram-one.svg' &&
    read('src', 'pages', FIX).includes('<img class="h-s" src="assets/images/diagram-one.svg" alt="Photo to add: the founder at the market">'), svg.err);

  const mark = run('mark', 'cut-out.png', '--ai', '--folder', 'Ideas');
  const unmark = run('mark', 'assets/images/cut-out.png', '--not-ai', '--not-maybe');
  const row = JSON.parse(read('docs', 'photos.json')).photos['cut-out.png'];
  check('mark sets and takes away a photo\'s marks', mark.code === 0 && unmark.code === 0 && row.folder === 'Ideas' && !row.ai && !row.maybe && run('mark', 'no-such-photo.jpg', '--ai').code === 1, mark.err + unmark.err);
}

let crashed = null;
try { main(); } catch (e) { crashed = e; }
try { removeCopy(); } catch (e) { console.log(`  · could not remove ${TMP}: ${e.message}`); }
if (crashed) { console.error(`\n✗ The test stopped: ${crashed.stack || crashed}`); process.exit(1); }
if (failed.length) { console.error(`\n✗ ${failed.length} of ${passed + failed.length} checks failed:\n${failed.map((f) => `  - ${f}`).join('\n')}`); process.exit(1); }
console.log(`\n✓ All ${passed} checks passed.`);
