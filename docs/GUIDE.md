# The DECA book project: a simple guide

## 1. What this is

A model DECA written entry for **Blis Farms**, in the **Buying and Merchandising Operations Research** event. The 2026–27 topic is customer loyalty and repeat engagement. It isn't being entered in competition; it's an example other students can learn from, so it has to look professional and follow every DECA rule.

The book is built with code instead of being drawn by hand in Canva. Each page is a small file, and one command turns all of them into the finished PDF and an editable PowerPoint for Canva.

## 2. What we decided along the way

| Topic | Decision |
|---|---|
| Look | Last year's cover layout, cleaned up, in a style that fits the new Blis website without copying it |
| Fonts | EB Garamond for titles, DM Sans for text, Caveat for handwritten notes. Canva has all three |
| Colors | Blis gold, charcoal text, warm sand on the cover and contents page, white body pages |
| Photos | Blis's own photos, used with permission. A labelled placeholder goes wherever no photo fits |
| Blis website repo | Look only. Nothing in it is ever changed |
| Page count | 20 numbered pages plus the cover and contents. No appendix |
| File size | Photos are compressed automatically. The PDF is about 1.6 MB; the limit is 50 MB |
| Canva | The PowerPoint is built so text, shapes and photos stay editable after import |

The page plan:

| Pages | Section |
|---|---|
| 1–2 | I. Executive Summary |
| 3 | II. Introduction |
| 4–6 | III. Research Methods Used in the Study |
| 7–9 | IV. Findings and Conclusions of the Study |
| 10–18 | V. Proposed Strategic Plan (A: 10–11, B: 12–16, C: 17–18) |
| 19–20 | VI. Proposed Budget (page 19 and the top half of 20) |
| 20 | VII. Bibliography (bottom half) |

## 3. Where things stand

- **Done:** the cover, the table of contents, and all 20 pages with their titles.
- **Empty:** every body page below its title.
- **Still placeholders on the cover:** school name, school address, participants. The date is a guess (April 8, 2027) and the title "Rooted in Return" is a suggestion.

## 4. How the program works

1. **Pages** live in `src/pages/`, one file per page. The file names set the order: `00-title`, `01-contents`, then `p01` to `p20`.
2. **The look** lives in one file, `src/styles/tokens.css`. Change a color or font there and every page follows.
3. **The facts** (names, school, date, title, the contents list) live in `book.config.json`.
4. **One command** builds everything:

```bash
npm run all
```

It produces, in the `dist/` folder:

| File | What it is |
|---|---|
| `Blis-Farms-DECA-Book.pdf` | The finished book |
| `Blis-Farms-DECA-Book.pptx` | The editable copy for Canva |
| `Blis-Farms-DECA-Book-Canva-Kit.zip` | The PowerPoint plus photos, logo, fonts and a picture of every page |
| `preview/` | A picture of each page, for a quick look |

The same command runs the **DECA check**. It confirms the book has at most 20 numbered pages, every page is 8.5 × 11, the sections are all there in the right order with the right names, the Executive Summary is 1–3 pages, nothing runs off a page, and the PDF is under 50 MB. Page numbers and the contents page update themselves.

## 5. How to edit things

There are three ways. Pick whichever suits the change.

**A. Ask Claude.** Best for designing a page, adding charts or tables, or anything about layout. Paste the text for a section and say which page it's for.

**B. The Studio.** A small editor that runs on your computer, for quick changes without touching code.

```bash
npm run studio
```

Then open http://localhost:4321 in a browser.

**C. Edit the files in VS Code.** Save a file and the Studio preview refreshes.

| I want to change… | Do this |
|---|---|
| Words on a page | Studio: double-click the text, type, press Enter |
| Names, school, date, title | Studio → **Book details** |
| A color, font or text size | Studio → **Brand kit** |
| A photo | Put the new photo in `src/assets/images/raw/`, then in the Studio click the old photo and pick the new one |
| Numbers in a chart | Edit that chart's file in `src/charts/` |
| The layout of a page, or a new design | Ask Claude |
| Which page a subsection starts on | Move its title line to another page file; the contents page follows |
| Final small touch-ups | Canva: import the PowerPoint from the Canva kit |

Two things to know:
- **The Studio can't drag things around.** It edits words, photos, colors and details. Moving things is a layout change, so ask Claude or use Canva.
- **Canva is the last step.** Changes made in Canva don't come back into the code, so do everything you can here first.

## 6. Setting it up on your own computer

You need [Node.js](https://nodejs.org) (version 20 or newer) and VS Code.

```bash
git clone https://github.com/praximations/deca-book
```

```bash
cd deca-book
```

```bash
git checkout claude/ecstatic-maxwell-s4y4x1
```

```bash
npm install
```

That's enough for the Studio. To export the PDF and PowerPoint on your own computer as well, install the browser the exporter uses:

```bash
npm i -D playwright
```

```bash
npx playwright install chromium
```

Or skip that and ask Claude to export; it works here without any setup.

## 7. Working with other people at the same time

- **One environment, many sessions.** A cloud environment is a saved setup: what gets installed when a session starts and
  which websites it can reach. It is not a shared folder. Every session gets its own private copy of the project.
- **The "DECA Book" environment** installs the book's tools automatically. When starting a session at claude.ai/code or in
  the Claude desktop app, pick the `deca-book` repo and the "DECA Book" environment.
- **Sessions share work through GitHub.** Each session works on its own branch. Press **Create PR** when a piece is ready,
  and merge it so the other sessions can pull it in. Until then, sessions don't see each other's changes.
- **Split by page** so nobody overwrites anybody: each page is its own file. Only one person at a time should change the
  shared files (`tokens.css`, `components.css`, `book.config.json`).
- **Teammates on their own Claude accounts** can't pick someone else's personal environment. They make their own and paste
  this as its setup script (sharing one environment between accounts needs a Team or Enterprise plan):

```bash
#!/bin/bash
for d in DECA-Book deca-book; do
  if [ -f "$d/package.json" ]; then
    (cd "$d" && npm install --no-audit --no-fund) || echo "npm install failed; run it again in the session"
    break
  fi
done
```

- **Live, same-screen editing** only happens in Canva, at the end.

## 8. Commands

| Command | What it does |
|---|---|
| `npm run studio` | Opens the editor with live preview |
| `npm run all` | Builds everything and runs the DECA check |
| `npm run pdf` | The PDF only |
| `npm run canva` | The PowerPoint and the Canva kit |
| `npm run condense` | A smaller PDF with lighter photos, if the full one ever gets heavy |
| `npm run check` | The DECA check only |

## 9. Next steps

**From you:**
1. The school name, school address, city/state/ZIP, the participants' names and the date.
2. Yes or no on the title "Rooted in Return", and on the event (Buying and Merchandising).
3. The text, section by section. Any order works. The Executive Summary is easiest to write last, since it sums up everything else.
4. The research: survey questions and results, interview notes, any numbers. These become the charts.
5. Photos of your own work: interviews, the farmers market, the warehouse, the survey.

**Then Claude:**
1. Designs each page as its text arrives, and sends a picture to approve.
2. Builds the charts from your data.
3. Runs the DECA check after every change.

**At the end:**
1. Export the final PDF and import the PowerPoint into Canva for last touches.
2. Sign the Statement of Assurances and Academic Integrity. It's a separate form and isn't part of the page count.
3. Build the presentation and the hand-outs. Ideas are saved in `docs/presentation-visuals.md`.

## 10. Rules that cost points if broken

- No more than 20 numbered pages. Each extra page costs 5 points.
- Pages numbered from the Executive Summary to the end. The cover and contents page are not numbered.
- No blank divider pages or section title pages.
- Sections in the official order with the official names.
- 8.5 × 11 pages, typed. No handwritten corrections.
- Title page shows the event, school name, school address, city/state/ZIP, participants and date.
- The signed Statement of Assurances is submitted with the entry.
