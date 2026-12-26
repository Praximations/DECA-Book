# Working on the DECA book

A DECA Business Operations Research written entry (2026–27 topic: customer loyalty and repeat engagement). It is meant as a model example, so it has to look professional and follow the official guidelines exactly.

## Rules that must never break (penalty points)
- Body is at most 20 pages: `src/pages/p01…p20`. The title page and TOC sit outside that count and stay unnumbered.
- No divider or section title pages. Every body page carries content.
- Section order and names are fixed (see `requiredSections` in `book.config.json`). Each section starts with
  `<h1 data-section="I">Executive Summary</h1>` inside a `.section-head`. Subsections are `<h2>` and appear in the TOC automatically.
- The Executive Summary runs 1–3 pages.
- The PDF must stay under 50 MB.
- Run `npm run all` after changes. It must end with "No penalty risks found" and no overflow warnings.

## Brand: inspired by the NEW Blis Farms theme (repo Praximations/blis, VIEW ONLY: never change it)
- The new theme in `/home/user/blis` is the reference for the look, not a template to copy. The book should
  fit the website's style without matching it exactly. Read its `assets/blis-*.css` and `sections/*.liquid`.
  Never edit, commit or run code in that repo.
- Type: EB Garamond (titles, plus small letterspaced caps for labels), DM Sans (text; the site uses Google Sans,
  and DM Sans is the closest match that Canva has built in), Caveat (handwritten notes).
- Colors: gold `#BA9561`, gold-deep `#9C6C28` for small gold text, charcoal `#2A2A2A`, soft text `#4F4F4F`,
  warm paper `#FCF9F3`, sand `#EFE6D8` on the cover, and the shop's section tones.
- The title page is last year's cover, simplified as the user asked: photo corners top right and bottom left with a gold
  band and a narrow, lighter stripe, date top left, event in letterspaced EB Garamond capitals, BLIS FARMS, logo medallion,
  gold frame, and the school and participant details in large serif type. No thin lines, rules or arcs. The table of contents pairs with it
  (same sand, frame and photo corners; soft bands instead of lines).
  Both live in `src/styles/front.css`; the TOC rows come from `outline` in `book.config.json`, with page
  numbers read from the body pages (sections by `data-section`, sub-items by their letter in the `<h2>`).
- Body pages: each section has its own colour and opener. Set the colour with a class on the page (`tone-mist` research,
  `tone-clay` findings, `tone-olive` plan, `tone-ink` budget, `tone-sage` bibliography; none = sand and gold): titles, rules,
  tables and charts follow it. A section's first page is tinted (`tint`); the others are plain paper. `runtime.js` adds the
  section's index tab to every `.page.body` (`.dress`), so don't put it in a page. Table-heavy pages use `page body dense`.
  Full-bleed photos and fills (`hero`, `photo-right`, `photo-side`, `fill-top`, `fill-side`) carry `data-bleed`.
- The style is editorial, as the user asked: finished text, large photos, hairline tables, few graphics. No icons, badges, meters or
  mock-ups; the one exception is the Grove Club card on page 13. Use a chart only where it shows something a sentence cannot (five in the book). Keep `data-section` the only attribute on
  the `<h1>` (the studio reads it when it adds a page).
- Blocks for the pages: `lede`, `ruled` (a part under a hairline), `sub-head`, `panel`, `card`, `kpis`, `big`, `quote` with `by`, `steps`,
  `table.data` (`keyed`, rows `group` and `total`), `gantt year`, `loyalty`. Photos with captions are `<figure class="fig">`: `tall` is as high as
  the text beside it, `grow` takes the space left on the page, so a page fills itself. If such a photo gets very low, the page has too much text.
- Sample data: the user asked for the research and figures to be made up so that the draft reads as a finished book. They are listed in
  `docs/sample-data.md` and must stay consistent with each other: change a number there and on every page that uses it. While `"sampleData": true`
  is set in `book.config.json`, the charts say so and `npm run check` warns. Set it to `false` only when the numbers are the
  team's real ones. The words beside the page number are their own setting, `"footer"` (any text, or empty for none; in the editor, click
  them on a page or open Book details). The team may change or remove them; the page number itself always stays. The sources in the bibliography are real: never add one that has not been looked up.
- Pictures still to add use `photo-placeholder.jpg`, `-wide` or `-tall`; the `alt` text says which photo belongs there. `npm run check` counts them,
  and any `[text in brackets]` or `00%`, by page.
- Photos: the user has given permission to use Blis photos. Copy them from `/home/user/blis/assets/` into
  `src/assets/images/raw/`. Where no photo fits, use a labelled placeholder.

## Live workspace: the team edits one shared copy (read `docs/LIVE.md`)
- The host runs `npm run live` on their laptop. That folder is the one live copy; it saves every change to the
  `main` branch on GitHub. Nothing else writes to `main`: never push to it, never force-push, never rewrite history.
- In a Claude session, work on the session's own branch and use `npm run sync` (git only, no install needed):
  1. `npm run sync -- pull` before you edit, so you start from everyone's latest work.
  2. `npm run sync -- claim p07 p08` for the pages you are about to change. If a claim is refused, someone else
     has that page: pick another or wait. Do not edit it anyway.
  3. `npm run sync -- "what changed"` after each finished change. It commits, merges the latest, pushes this
     session's branch and waits for the workspace to merge it.
  4. `npm run sync -- release p07` when you are done with a page.
- If a send is refused, read the reason. A conflict means newer work touched the same lines: pull, redo your change
  on top of it, sync again. Never work around a refusal.
- Changes outside `src/`, `docs/` and `book.config.json` wait for the host to approve them, so keep content work
  and code work in separate sends.
- If the workspace is offline, sends wait on GitHub and merge when the host starts it again. Carry on working.
- The page tracker (`docs/page-tracker.json`) is kept by the workspace: a claim marks the page "in progress" under the
  session's name and a release marks it "ready for review". Don't edit that file by hand. Team chat is not in the repo.
- Code: `scripts/live.mjs` (start), `scripts/live/sync.mjs` (GitHub engine), `scripts/studio-server.mjs` (the editor's
  server, with sign-in, presence, the overwrite guards, tracker and chat when live), `studio/live.js` and
  `studio/team.html` (who is here, the Team panel), `scripts/live-sync.mjs` (`npm run sync`),
  `.vscode/extensions/deca-live/` (the VS Code add-on; `npm run test:addon`) and `scripts/live-test.mjs`
  (`npm run test:live`). Both tests must pass after any change to these.

## Studio and file size
- `npm run studio` serves a Canva-style editor (http://localhost:4321): pages canvas with thumbnails, contextual
  toolbar, panels (text, elements, photos, visuals, pages, comments, brand kit, details), drag and drop, undo/redo, exports.
  `npm run live` serves the same editor to the whole team. The server (`scripts/studio-server.mjs`; `scripts/studio.mjs`
  only starts it) is the only part that writes: `src/pages`, `src/charts`, `tokens.css`,
  `book.config.json` and uploads into `src/assets/images/raw`. The browser side is `studio/` (`studio.js`, and
  `library.js` for what the panels add). Elements the runtime generates carry `data-generated` and are not editable there.
- What the studio adds uses classes from `components.css`, never inline styles: text colour `tc-*`, alignment `ta-*`,
  fills `bg-*` (pages, cards, panels), photo `square/circle/cut/contain` and `h-xs/s/m/l/xl`, spacing `mt-s/m/l`,
  `push-down` and `gap-0/s/l`, grid widths `cols-*`, plus `quote`, `note`, `divider` and the `timeline`, `steps`,
  `table.gantt` (`td.on`, `td.key`), `checks` and `biblio` components (their dots, rails and diamonds are real elements).
  If you add a snippet to `studio/library.js`, keep it to those classes so it exports to PDF, PowerPoint and Canva.
- Keep the PDF light: photos go through `optimize-images.mjs` (2400 px max). `npm run condense` makes a 1600 px copy
  and copies it to `exports/`, which is committed.
  Don't add heavy decoration (big textures, many full-page photos) that would bloat the PDF.

## Comments, the photo library and the tools for agents (read `docs/AI.md`)
- `npm run book` is the way in for any agent (Codex reads `AGENTS.md`, which points here): `map` (every page), `page p07` (one page as
  a tree with each element's path and source line), `todo` (what people asked an AI to do), `done <id> "what I did"`, `comment`,
  `briefs` (one brief per picture the book still needs), `place` (put a picture in the library and on a page), `photos`, `blocks`.
- When the user says "do the prompts in the book": `npm run book -- todo`, do each prompt on its page (claim it first), run
  `npm run all`, then `npm run book -- done <id> "what changed"`. A `like` means leave it as it is; a `plan` is the team's own note.
  If a prompt cannot be done, don't tick it: leave a plan on the same element saying what is missing.
- Comments are one file each in `docs/comments/` and the photo marks (folders, "might use", made by an AI) are `docs/photos.json`.
  Both are content, so they sync without the host's approval. Change them only through `npm run book` or the editor
  (`scripts/book-data.mjs` is the one place that reads and writes them). A comment points at its element by path, tag and opening
  words; nothing is written into the page for it.
- A picture made by an AI is always marked (`--ai`), and never stands in for a real, named person. `docs/image-style.md` is the
  house style for pictures.
- Hiding a page or focusing on one is a personal view in the editor (kept in the browser): it never changes the book, a download or
  what a teammate sees. A page ticked off is the tracker's status `done`.
- Text size in the editor is a class, `fs-7` … `fs-72` (points), from `components.css`. Use it sparingly by hand: a page that
  overflows needs fewer words, not smaller type.
- Editor code: `studio/notes.js` (comments), `studio/photos.js` (the Photos panel), `studio/maker.js` (the Visuals panel: your own
  points and numbers as a chart, number row, steps, timeline or table). They plug into `studio.js` through `studio.on(...)` and
  `studio.addPanel(...)`; add a new panel the same way. `npm run test:book` must pass after a change to `scripts/book*.mjs`.

## Tabs: the presentation and what else the team makes beside the book
- The editor's strip at the top is `Book | Presentation | +`. A tab is a folder `src/tabs/<id>/`: `tab.json` (`name`, `shape`, `order`) and its
  pages `01-name.html`, `02-…` in order. Shapes: `slide` (16:9, `class="page slide"`), `sheet` (8.5 × 11, `page sheet`), `wide`
  (`page sheet wide`) and `square` (`page sheet square`). A tab's page is named `<id>/01-name.html` everywhere (the editor, comments,
  `npm run book -- page presentation/3`); a name with a `/` is always a tab's page.
- A tab is never part of the 20 pages: its pages are not `.body`, so they get no page number, footer or index tab, and `npm run check`
  does not read them. Keep it that way: never give a tab's page the class `body`.
- Tabs are content (`src/`), so they sync without the host's approval and need no claim. The Presentation tab was made from the book
  (`deckFromBook()` in `scripts/tabs.mjs`: titles, number rows, charts and quotes copied word for word). Its figures are the sample data:
  keep them the same as the book and `docs/sample-data.md`. Never put a number on a slide that the book does not have.
- Slides build from the book's blocks; `src/styles/tabs.css` only resizes them for a screen (through the size tokens on `.page.slide`).
  On a slide: `middle` / `foot` place the content, `accent` is a title card in the section's colour (`tone-*`).
- How a slide moves in the film is a class, all optional: on the slide `cut-fade | cut-push | cut-zoom | cut-wipe | cut-morph | cut-none`
  and `at-once`; on one of its own blocks `with-last` or `with-slide`. The editor's **Film** and **Appears** controls set exactly these.
- Code: `scripts/tabs.mjs` (the one place that reads and writes tabs), `scripts/export-tab.mjs` (a tab's PDF, PowerPoint, film file and
  pictures; `npm run tab -- <id> pdf`), `studio/tabs.js` (the strip, the + chooser, the film controls), and the tab parts of
  `scripts/studio-server.mjs` (`tab` and `page` actions, `/present?tab=<id>`). `build.mjs` writes `dist/tab-<id>.html` beside `book.html`.

## Present mode (read `docs/PRESENT.md`)
- The editor's **Present** button (`/present`) and `npm run present` (one offline file in `dist/`) show the real book as an
  animated presentation: a camera flies page to page, pages build, close-ups count numbers up and draw the charts.
- It is `present/stage.js` + `present/stage.css`, added to the built book after `runtime.js` (`scripts/present.mjs`). The
  storyboard is worked out from each page's layout, so pages need no extra markup and nothing is written twice.
- A tab plays in the same presenter as a film (`body[data-tab]` switches it on): one slide fills the screen, its parts build one
  press at a time, and the cut between two slides is chosen from what they are (wipe into a title card, zoom out of one, fade into
  a quote, morph when they share a label or chart, push otherwise). `npm run present -- <tab>` writes `dist/<name>-<Tab>-Film.html`.
- Keep it that way: no content in `present/`, nothing invented (blanks stay blanks; zeros don't count up), and all movement
  goes through the stage's `animate()`/`tween()` so it stays on the one clock. New page components animate if they use the
  usual classes (`.value`, `figure.chart`, `.meter-fill`, `table`, `.timeline`…).

## Canva
- `npm run canva` writes the PowerPoint and `dist/<name>-Canva-Kit.zip` (pptx, photos, logo, fonts, page images).
- Keep pages Canva-friendly: real text, not images of text. Use simple shapes (rect, rounded rect, circle, lines,
  45° rotated bars). Cut photos with `border-radius` or `clip-path: polygon(...)`; the exporter bakes those shapes.
  Avoid gradients, masks and blend modes on anything that should stay editable. Those get flattened.
- Paragraphs (`p`) and list items (`li`) that are neighbours, with the same width, share one text box in Canva.

## Conventions
- Change colors, fonts and spacing only in `src/styles/tokens.css`. Don't hard-code hex values in pages.
- Each page is a `<section class="page body">` in its own file. Filenames set the order. The page allocation is in
  `docs/page-plan.md` (no appendix; Budget and Bibliography share page 20). A section's first page opens with a
  `.section-head`; continuation pages open with a `.running-head`.
- Subsection `<h2>`s start with the outline letter (`A. …`) so the table of contents can find their page.
- Reuse the classes in `components.css` (`card`, `stat`, `callout`, `grid-2/3/4`, `table.data`, `figure.chart`). Add new components there, not inline.
- Charts: `<figure class="chart" data-chart="name" data-height="2">` with data in `src/charts/name.json`.
  Types: `bar`, `hbar`, `donut`, `line`, `stacked`.
- Photos: originals go in `src/assets/images/raw/`. Reference them as `assets/images/<name>.jpg` (`.png` if they have transparency).
- PowerPoint export: don't draw visible decoration with `::before`/`::after`, because it can't be exported. Use real elements.
  Use `data-pptx="raster"` to flatten a complex element into an image, and `data-pptx="skip"` to omit one.
- Fonts must be Google Fonts (Canva has them). Add them through `@fontsource/*` and the `fonts` list in `book.config.json`.
- Inline an icon with `{{icon name}}`, which inserts `src/icons/name.svg`. Fill page text from `book.config.json` with `{{key}}`.
- Visual QA: `npm run preview`, then look at `dist/preview/*.png`.
