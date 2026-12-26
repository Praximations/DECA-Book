# Working on the book as an AI agent

For Codex, Claude Code or any other agent that has never seen this project. `CLAUDE.md` holds the rules and they come
first; this is the how-to. Everything here runs with Node on Windows, macOS and Linux.

## How the book is put together

- Each page is one file in `src/pages/`: `00-title.html`, `01-contents.html`, then `p01…p20`. The file names set the order.
- A page is one `<section class="page body …">`. Its look comes from classes in `src/styles/components.css`.
- Colours, fonts and sizes live in `src/styles/tokens.css` and nowhere else.
- `{{key}}` in a page is filled from `book.config.json` (names, school, date).
- A chart is `<figure class="chart" data-chart="name">` with its numbers in `src/charts/name.json`.
- Photos go in `src/assets/images/raw/`. A page refers to one as `assets/images/<name>.jpg`.
- `npm run all` builds the PDF and the PowerPoint and runs the DECA penalty check.
- The body is at most 20 pages, and the section names and their order are fixed. Never add a page without being asked.
- The research and figures are sample data, listed in `docs/sample-data.md`. They must agree on every page.
- The team edits one shared copy. You work on your own branch and send changes with `npm run sync` (`docs/LIVE.md`).

## Finding things

```bash
npm run book -- map
```

One block per page: file, section, status and owner, word count, headings, blanks, photos, charts, open comments.

```bash
npm run book -- page p07
```

One page as a tree. Each line has the element's **path** (`4.0.1`), the **line** it starts on in the file, its tag and
classes, and its text. Open `src/pages/<file>` at that line to edit it. A page is named `p07` (the file), `7` (the
page number), `findings` or `p07-findings.html`.

The path is the element's position counted from the page's `<section>`: `4.0.1` is the second child of the first child
of the fifth child. The editor and the comments use the same paths.

Add `--json` to `map`, `page`, `todo`, `photos`, `briefs` or `blocks` for machine output. Call it as
`node scripts/book.mjs map --json` then: `npm run` prints two lines of its own before the answer.

## Doing what people asked

People leave three kinds of comment on an element or a page:

- **prompt**: an instruction for an AI. These are yours to do.
- **plan**: a note or to-do the team left for itself. Read it; act only if it asks you to.
- **like**: the team wants this kept as it is. Leave it alone unless a prompt says otherwise.

```bash
npm run book -- todo
```

Prompts come first. Each shows `src/pages/<file>:<line>` of the element as it is now, its current HTML, who asked and
when. If the tool says the element has moved or cannot be found, read the whole page before you change anything.

Then, for each prompt:

1. `npm run sync -- claim <page>`.
2. Make the change in `src/pages/<file>`.
3. `npm run all`.
4. Tick it off and say what you did:

```bash
npm run book -- done c-abc123-4d0 "Cut the paragraph to two sentences"
```

If you cannot do a prompt (it needs a real photo, a number you don't have, a decision), don't tick it off. Leave a plan
on the same element that says what is missing.

## Leaving notes

```bash
npm run book -- comment p07 4.0.1 plan "This figure needs the team's real survey count"
```

Use the word `page` in place of the path for a note on the whole page. Notes show in the editor's Comments panel.
`--by Name` signs it; without it the note carries your session's name.

## Tabs: the presentation and other things beside the book

The team keeps its presentation slides, hand-outs and posters in tabs. A tab is a folder, `src/tabs/<id>/`, with a `tab.json`
(`name`, `shape`: `slide` 16:9, `sheet` 8.5 × 11, `wide` 11 × 8.5 or `square`) and its pages as `01-name.html`, `02-…`, in order.
`npm run book -- map` lists the tabs after the book, and a tab's page is named `<tab>/<number>`:

```bash
npm run book -- page presentation/3
```

```bash
npm run book -- comment presentation/3 1 prompt "Say this in fewer words"
```

- A tab's page is a `<section class="page slide">` (or `page sheet`, `page sheet wide`, `page sheet square`) built from the same blocks as the
  book. It is not a body page: no `.section-head`, no page number, and none of the DECA limits apply. `npm run check` does not read it.
- Slides have less room than a page: a title and one idea (a row of numbers, one chart, one quote, three steps). On a slide, `middle` or
  `foot` places the content, and `accent` makes a title card in the section's colour (set the colour with a `tone-*` class, as in the book).
- How a slide moves in the film is a class too, and all of them are optional: `cut-fade`, `cut-push`, `cut-zoom`, `cut-wipe`, `cut-morph` or
  `cut-none` on the slide (how it arrives), `at-once` (no part-by-part build), and on one of the slide's own blocks `with-last` (appears with
  the block before) or `with-slide` (already there). With none, the film chooses. `docs/PRESENT.md` has the details.
- Figures and quotes on a slide come from the book and `docs/sample-data.md`. Never put a number on a slide that the book does not have.
- Tabs are content: they sync without the host's approval, and no claim is needed for a tab's page. Pull first, and say in your sync
  message which tab you changed. To add, move or remove a page by hand, keep the `01-`, `02-` numbering in order.
- Downloads: `node scripts/export-tab.mjs <tab> pdf|pptx|film|images` (the editor's Download button does the same).

## Building a page

`npm run book -- blocks` lists the building blocks (cards, tables, quotes, timelines…) with their HTML. Use those
classes. Never write inline styles, and never draw decoration with `::before` or `::after`: it does not export.

## Making and placing pictures

Pictures the book still needs show a grey placeholder. Its `alt` text says what belongs there.

```bash
npm run book -- briefs
```

One brief per picture: the page and line, what is wanted, the shape and pixel size of its box, and the command to
place the result. The house style (`docs/image-style.md`) is printed with them; with `--json` each brief also carries a
ready prompt. Each brief is one of three kinds:

- **scene**: a landscape, ingredients, a texture. Fine to generate.
- **stand-in**: Blis's own people, stand, products or the team's research. A generated picture is only a stand-in until
  the team has the real photo. No recognisable faces, no logos, no readable labels.
- **real-only**: a real, named person. Do not generate it. Leave the placeholder and tell the team.

Generate the picture with whatever image tool you have, then place it:

```bash
npm run book -- place tasting-table.jpg p07 1 --ai --alt "A customer tasting olive oil at a market table"
```

This copies the file into the library, records it in `docs/photos.json` and changes that one `<img>`'s `src` and `alt`.
Nothing else in the page changes. Without a page and path it only adds the file to the library; add `--maybe` to file
it under "might use".

**A picture made by an AI is always marked `--ai`.** The team must be able to tell it from a real Blis photo. If you
forgot, run `npm run book -- mark <photo> --ai`. The alt text describes what the picture shows; it does not say "AI".

If you have no image tool: for a diagram, write an SVG that uses the book's colours and fonts and place it the same
way. For a photograph, leave the placeholder, and say in your report which pictures are still missing.

`npm run book -- photos` lists the library: size, folder, and whether each photo is in use, might be used, or unused.
Check there before you make a new picture. A real Blis photo that fits is always better than a generated one.

## Checking your own work

```bash
npm run all
```

It must end with "No penalty risks found" and no overflow warnings. If a page overflows, it has too much text: cut
words. Do not shrink the type.

It also writes one image per page to `dist/preview/*.png`. Look at every page you changed: a photo squeezed very low,
or a large empty area, means the page needs rebalancing. To make only the images again:

```bash
npm run preview
```

Then `npm run sync -- "what changed"`. If the send is refused, read the reason, pull, redo your change on top, and send
again. Never work around a refusal.
