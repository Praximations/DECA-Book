# DECA Book — Business Operations Research (2026–27)

**New here? Read [`docs/GUIDE.md`](docs/GUIDE.md) first:** what the project is, how it works, how to edit it and what comes next.

The written entry is built from code: every page is an HTML file and every color or font comes from one CSS file. One command turns that into:

| Output | What it's for |
|---|---|
| `dist/Blis-Farms-DECA-Book.pdf` | The final entry: 8.5 × 11 in pages, vector text, embedded fonts, under 50 MB |
| `dist/Blis-Farms-DECA-Book.pptx` | An editable copy for Canva or PowerPoint, one 8.5 × 11 slide per page. Text boxes, shapes and photos stay native objects; charts come in as sharp, high-resolution images |
| `dist/Blis-Farms-DECA-Book-Canva-Kit.zip` | The PowerPoint plus every photo, the logo, the fonts and a reference image of each page, with import steps |
| `dist/preview/*.png` | Quick page images for review |
| `exports/Blis-Farms-DECA-Book-compact.pdf` | The lighter PDF (1600 px photos) from `npm run condense`, kept in the repo so it can be shared from GitHub |

## Live workspace: the whole team in one book at the same time

On the host's laptop, double-click **Start Live Workspace.cmd** (Windows) or run `npm run live`. It prints a link and
a passcode for the team. Everyone who opens the link works in the same Studio on the same book: changes appear on
every screen within about a second, every change goes to GitHub, and Claude sessions send their work with
`npm run sync`. The Team panel shows who is online, the page tracker and the team chat; the **DECA Live** add-on
puts that panel and the book inside VS Code. See [`docs/LIVE.md`](docs/LIVE.md).

## Studio: edit the book like Canva

```bash
npm run studio
```

Then open http://localhost:4321 in a browser. With the team's live workspace, the same editor also opens in a VS Code tab through the DECA Live add-on (see `docs/LIVE.md`).

- **Canvas.** The pages stacked as in Canva, each with a page bar to move, duplicate, delete or add a page. Zoom with the slider or Ctrl + scroll; grid view shows every page at once. The strip at the bottom shows thumbnails: click one to jump to it, drag it to reorder the pages.
- **Select and edit.** A click selects the outer group and the next click goes inside it (Ctrl + click goes straight to the innermost element). Double-click text to type on the page; Enter or Esc finishes. The floating bar over a selection moves it up or down, duplicates or deletes it, and its handle drags it anywhere, even onto another page.
- **Toolbar.** It changes with what you select: text style, bold and italic, brand colours and alignment for text; replace, shape (rounded, square, circle, cut corners), size and alt text for photos; data, type and size for charts; fills for cards, panels and whole pages; the number and widths of columns for a grid; bar or milestone for a Gantt chart's month cells; and Spacing (space above anything, and between the items of a group).
- **Panels on the left.** Text, Elements (cards, numbers, plans and timelines, research, layouts, tables, lists), Photos (upload, or drop photos from your computer straight onto a page), Charts (add one, then edit its numbers in a table) and Pages. Under **More**: Brand kit (every colour, font and size in `tokens.css`), Book details (`book.config.json`), Layers (every element on the page in view, as a tree: click to select, arrows to reorder), Find and replace (Ctrl + F: searches the text of every page, replace one match or all of them in one undo step) and Advanced (classes, inline style, the source line and "Open in VS Code"). Panel items are drawn with the book's own CSS: click one to add it after the selection, or drag it to the exact spot.
- **Undo and redo** for every change (Ctrl + Z, Ctrl + Shift + Z). In the live workspace, undo only takes back your own changes. Uploaded photos stay in `src/assets/images/raw`.
- **Tracker.** Every page with a status (not started, in progress, ready for review, done) and the name of whoever has it. In the live workspace this panel is called Team and also holds who is online, Claude sessions, page history and the chat.
- **One click selects, a second click types.** The top bar shows where the selection sits (`Two columns › Stack › Paragraph`) and has the text size (− 9.5 +).
- **Pages:** tick a page off as done, hide it on your own screen, or focus on one page at a time. Hiding never changes the book or a download.
- **Comments:** on any element or page, leave a like (keep this), a prompt (for an AI) or a plan (for the team). They are saved in `docs/comments/`, and `npm run book -- todo` hands the prompts to a Claude or Codex session.
- **Photos:** In use (by page), Might use (starred) and All, with folders. **Visuals:** type your own points and numbers and pick a look.
- **For AI agents:** `AGENTS.md` and `docs/AI.md`; `npm run book -- map | page | todo | briefs | place`.
- **Present.** The book as an animated show that flies from page to page (`docs/PRESENT.md`). `npm run present` writes it as one file that works offline.
- **Check and Download.** The penalty-point check, the PDF, the compact PDF and the PowerPoint + Canva kit, with the log and links to the files. Body pages over the limit and text running past the bottom margin are flagged on the page as you work, and each page bar shows its word count.

Everything is written straight back into the same files you edit in VS Code (`src/pages`, `src/charts`, `tokens.css`, `book.config.json`), using the classes in `components.css`, and saving a file in VS Code refreshes the studio. Text that comes from `book.config.json` (the `{{placeholders}}`) is edited under Book details; generated parts (page numbers, the contents rows, charts) are edited in their data, not on the page.

## Commands

```bash
npm install          # once
npm run all          # build, then PDF, then PPTX, then previews, then the penalty check
npm run pdf          # PDF only
npm run pptx         # PowerPoint only
npm run canva        # PowerPoint + Canva kit zip
npm run condense     # a smaller PDF (dist/<name>-compact.pdf, copied to exports/) with 1600 px photos
npm run preview      # PNG of every page (npm run preview -- 3 4 renders only sheets 3 and 4)
npm run check        # penalty-point checklist + layout lint
```

Playwright/Chromium is preinstalled in the Claude Code cloud environment. On your own computer (Windows, macOS or Linux), `npm install` brings in Playwright; then run `npx playwright install chromium` once to download its browser. Every command above works in any shell, Windows cmd and PowerShell included.

## Where things live

```
book.config.json          title-page facts (event, school, names, date), fonts, limits
src/styles/tokens.css     ALL colors, fonts, sizes, margins: change the look here
src/styles/base.css       page frame + typography
src/styles/components.css cards, stats, callouts, tables, charts, cover, TOC
src/pages/                one file per page, in order:
   00-title.html            title page (not numbered)
   01-contents.html         table of contents (rows from `outline` in book.config.json, page numbers automatic)
   p01-…html … p20-…html    body pages 1–20 (numbered automatically)
src/tabs/<name>/          a tab beside the book (presentation slides, a hand-out, a poster): tab.json + its pages in order
src/styles/tabs.css       the shapes of a tab's pages and the sizes of type on a slide
src/charts/*.json         chart data: edit numbers here and the chart redraws
src/assets/images/raw/    drop original photos here (any size); build compresses them
src/styles/front.css      title page and table of contents
src/icons/*.svg           small icons, used as {{icon key-1}}
src/js/runtime.js         page numbers, table of contents, chart drawing
scripts/                  build + export + check tooling, the studio server and the live workspace
.vscode/extensions/deca-live/  the DECA Live add-on for VS Code (team panel and the book inside VS Code)
docs/page-tracker.json    who has each page and how far along it is (kept by the studio)
live.config.json          live workspace settings (live branch, what merges automatically)
Start Live Workspace.cmd  starts the live workspace on Windows
studio/                   the studio's web pages (editor, team panel, sign-in)
docs/                     page plan, visual ideas
```

## Penalty Point Checklist: what's automated

| Checklist item | How it's handled |
|---|---|
| Statement of Assurances signed and submitted | Separate signed form; not part of this book. `npm run check` reminds you |
| 20 pages max (plus title page and TOC) | `check` fails if there are more than 20 body pages |
| Pages numbered from Executive Summary through the appendix, with no divider pages | Numbering is automatic; title page and TOC stay unnumbered |
| Follows the Written Entry outline | `check` confirms sections I–VIII exist, are named correctly and are in order, and that the Executive Summary is 1–3 pages |
| Typed, 8.5 × 11 | Every PDF page is verified as 612 × 792 pt |
| 50 MB file limit | Images are compressed at build time; the PDF export fails if it's over the limit. `npm run condense` makes a smaller copy with 1600 px photos |

`check` also flags text that runs past the margins or gets clipped, and lists pages still holding placeholder blocks.

## Importing into Canva

1. Unzip `dist/Blis-Farms-DECA-Book-Canva-Kit.zip`. In Canva, choose **Create a design → Import file** and pick the `.pptx` inside it.
2. Fonts: EB Garamond, DM Sans and Caveat are all in Canva's font library. If one shows a warning, upload it from the kit's `fonts/` folder.
3. Text is real text. Neighbouring paragraphs and bullet lists share one text box, so they reflow when you edit them.
4. Boxes, lines, rings and the frame are Canva shapes. Photos are separate pictures already cut to their shape (circle, diagonal corner, rounded card); the originals are in `photos/`.
5. Charts and small icons arrive as pictures. To change a number, edit `src/charts/*.json` and export again.
6. Compare each page with the matching image in `pages/`. Small spacing differences are normal.

Do your edits in code first and keep Canva for final touches. Changes made in Canva don't flow back into the code.
