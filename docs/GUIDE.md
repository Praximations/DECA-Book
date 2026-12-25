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

- **Done:** the cover, the table of contents, all 20 pages with their titles, and the shared live workspace
  (see [`LIVE.md`](LIVE.md)).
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

**B. The Studio.** A Canva-style editor for the book. On your own it runs on your computer:

```bash
npm run studio
```

Then open http://localhost:4321 in a browser. With the team, it's the same editor behind the live workspace's link (section 7).

**C. Edit the files in VS Code.** Save a file and the Studio refreshes.

| I want to change… | Do this |
|---|---|
| Words on a page | Studio: click the text, then click it again and type. Click away when you are done |
| The size of some text | Studio: click the text, then **−** or **+** next to the size in the top bar (or pick a size from the number) |
| Names, school, date, title | Studio → **More** → **Book details** |
| The words at the foot of every page | Studio: click them on any page, then click again to type, or press Delete to remove them from every page. They are also **Footer** under **More** → **Book details**. The page number stays |
| A color, font or text size | Studio → **More** → **Brand kit** |
| A photo | Studio → **Photos**: upload it, then drag it onto the page, or click a photo on the page and choose Replace |
| Numbers in a chart | Studio: click the chart, then **Edit data** |
| Make your own visual | Studio → **Visuals**: type your points and numbers, pick a look, **Add to page** |
| Add a card, table, timeline or list | Studio → **Elements**: click one to add it, or drag it to the exact spot |
| Move, copy or delete something | Studio: select it, then use the small bar above it (its handle drags it anywhere) |
| Add, reorder or delete a page | Studio: select the page (click its bar), then the top bar; or **Pages** → **…**; or drag the thumbnails at the bottom |
| Tick a page off as done | Studio: the circle at the left of the page's bar, or in **Pages** |
| Hide a page for now, or work on one page only | Studio: the eye and the focus buttons on the page's bar |
| Leave a like, a prompt for an AI, or a plan | Studio: select something, then the speech-bubble button |
| A brand-new layout or design | Ask Claude |
| Final small touch-ups | Canva: import the PowerPoint from the Canva kit |
| Present the book | Studio: the **Present** button (see below) |
| Work on the presentation slides | Studio: the **Presentation** tab at the top, next to **Book** |
| Start a hand-out, a poster or a card | Studio: the **+** next to the tabs: give it a name and pick a shape |
| How a slide moves in the film | Studio: open the slides tab, click a slide's bar, then **Film** |

Two things to know:
- **The Studio builds with the book's own blocks.** Everything it adds matches the design and exports cleanly. For something it doesn't have, ask Claude.
- **Canva is the last step.** Changes made in Canva don't come back into the code, so do everything you can here first.

**Selecting.** One click selects exactly what you clicked: a paragraph, a number, a photo, a chart. The top bar shows where it sits (`Two columns › Stack › Paragraph`); click a name there to select the box around it, or press Esc to step out one box at a time.

**Ticking pages off, hiding and focusing.**
- **Done:** the circle on a page's bar ticks it off. Everyone sees the tick, and **Pages** shows how many are done.
- **Hide:** the eye hides a page on your screen only, for example the Executive Summary while you work on the rest. The book, the downloads and your teammates still have it. **Pages → Show hidden** brings everything back.
- **Focus:** shows one page on its own, larger. The arrows in the bar at the top move to the next page; Esc leaves.

**Comments.** Select anything (or use the speech bubble on a page's bar for the whole page) and leave one of three:
- **Like:** keep this as it is. No text needed.
- **Prompt:** an instruction for an AI, such as "make this shorter and more direct".
- **Plan:** a note or to-do for the team.

A pin appears on the page and the comment is listed under **Comments**. To have an AI do the prompts, open a Claude or Codex session on the project and say **do the prompts in the book**. It finds each one, makes the change, and ticks it off with a line saying what it did. **Copy them** in the Comments panel gives the same list as text for any other AI chat.

**Photos.** The **Photos** panel has three tabs: **In use** (grouped by page, with a list of spots still waiting for a photo), **Might use** (photos you starred) and **All**. Star a photo to keep it in mind. Make a folder with **+ Folder** and drag photos onto it.

**Working with an AI (Claude, Codex or another).** The project explains itself to an agent: `AGENTS.md` is where it starts and `docs/AI.md` is the how-to. An agent can list the book (`npm run book -- map`), read what people asked for (`npm run book -- todo`), and get a brief for every picture the book still needs (`npm run book -- briefs`), with the right shape and size and the book's picture style. A picture made by an AI is marked **AI** in the Photos panel so nobody mistakes it for a real Blis photo.

**Tabs: the presentation and everything else beside the book.** The strip at the top of the Studio starts with **Book**. Next to it is **Presentation**, a set of slides, and **+** adds more: give the tab a name and pick one of four shapes.

| Shape | Size | Good for |
|---|---|---|
| Slides | 16:9 | The presentation |
| Pages | 8.5 × 11 in, upright | A hand-out to leave with the judge |
| Wide pages | 11 × 8.5 in | A journey map, a poster, a one-page plan |
| Squares | 8 × 8 in | A loyalty card, a social post |

- **Editing is the same as in the book.** Click to select, click again to type, add from Text, Elements, Photos and Visuals, undo with Ctrl+Z. The slides use the book's colours, fonts and charts, in sizes made for a screen.
- **A tab is not part of the 20 pages.** It has no page limit, no page numbers and no penalty check, and nothing in it changes the book.
- **The first Presentation was made from the book.** Each slide is a piece of the book as it stood then: a section title, a row of numbers, a chart, a quote. It is a first cut to trim and reword. Later changes to the book's text do not reach the slides; the charts do, because both use the same chart files. A new slides tab can start the same way: tick **Start with slides made from the book**.
- **Rename or delete a tab:** click the open tab's name. Deleting can be undone.
- **Download** in a tab gives that tab only: a PDF, an editable PowerPoint, the film as one offline file, or every page as a picture.
- **Everyone sees the tabs.** They are saved with the book (`src/tabs/`), so teammates and AI sessions work on them the same way.

**The film.** In a slides tab, **Present** plays the slides as a film: each slide builds itself part by part, numbers count up, charts draw, and one slide turns into the next. With no settings at all the film chooses what suits each slide. To direct it yourself, click a slide's bar and press **Film**:
- **Arrives:** how the slide comes in. Auto, Fade, Push, Zoom, Wipe, Morph (what both slides share glides into place) or Cut.
- **Builds:** step by step (each part on its own click) or all at once.
- **Content sits:** top, middle or bottom.
- For one part of a slide, select it and use **Appears**: on its own click, with the one before, or already there when the slide arrives.
- **Play from here** starts the film on that slide. Slides you hid with the eye are left out.

**Presenting.** The **Present** button turns the book into an animated show: a camera flies from page to page, each page builds itself, and the close-ups count the numbers up and draw the charts. Press → to move and ? for all the keys. For the day itself, `npm run present` makes one file that runs with no internet. The full how-to is in `docs/PRESENT.md`.

## 6. Setting it up on your own computer

You need [Node.js](https://nodejs.org) (version 20 or newer) and VS Code.

```bash
git clone https://github.com/praximations/deca-book
```

```bash
cd deca-book
```

```bash
npm install
```

That's enough for the Studio and the live workspace. To host the live workspace on Windows, follow
[`LIVE.md`](LIVE.md) instead: it is one double-click. To export the PDF and PowerPoint on your own computer as well, install the browser the exporter uses:

```bash
npx playwright install chromium
```

Or skip that and ask Claude to export; it works here without any setup.

## 7. Working with other people at the same time

The team shares one live copy of the book. Full instructions are in [`LIVE.md`](LIVE.md); the short version:

- **The host** double-clicks `Start Live Workspace.cmd` on their Windows laptop. The window prints a link and a
  passcode to send to the team. While that window is open, the workspace is online.
- **Everyone** opens the link, signs in with their name and the passcode, and edits the same book in the same
  Canva-style editor. A save shows up on everyone's screen within about a second, and you can see who is on which
  page and where they are typing.
- **The Team panel** has the page tracker (who has each page and how far along it is), what Claude sessions are
  doing, each page's history and the team chat.
- **In VS Code**, the DECA Live add-on that comes with the project shows the same Team panel in the side bar and
  the book in a tab.
- **Claude sessions** send their work with `npm run sync`, and the workspace merges it in within seconds.
- **GitHub** gets every change as it happens, with the name of who made it. Any page can be restored to an
  earlier version.
- **Nothing gets overwritten.** One person types in a text at a time, a change based on an out-of-date screen is
  refused, undo only takes back your own change, a session's work is merged or refused, and sessions claim the
  pages they work on.
- **When the host's laptop is off**, the workspace is offline. Work that sessions send in the meantime waits on
  GitHub and merges when the host starts it again.
- **Live, letter-by-letter editing** only happens in Canva, at the end.

## 8. Commands

| Command | What it does |
|---|---|
| `npm run live` | Starts the shared live workspace on this computer (on Windows: double-click `Start Live Workspace.cmd`) |
| `npm run sync` | In a Claude session: sends its work to the live book (see `LIVE.md`) |
| `npm run studio` | Opens the editor for one person on their own computer |
| `npm run all` | Builds everything and runs the DECA check |
| `npm run pdf` | The PDF only |
| `npm run canva` | The PowerPoint and the Canva kit |
| `npm run condense` | A smaller PDF with lighter photos, if the full one ever gets heavy |
| `npm run present` | The presentation as one file that works offline (see `PRESENT.md`) |
| `npm run tab -- presentation pdf` | A tab's download without the editor: `pdf`, `pptx`, `film` or `images` |
| `npm run check` | The DECA check only |
| `npm run book -- map` | For an AI agent: every page with its status, blanks and open comments (`todo`, `page`, `briefs`, `photos`, `place`, `done` are in `AI.md`) |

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
3. Rehearse the presentation in Present mode (`docs/PRESENT.md`) and make the hand-outs. Ideas are saved in `docs/presentation-visuals.md`.

## 10. Rules that cost points if broken

- No more than 20 numbered pages. Each extra page costs 5 points.
- Pages numbered from the Executive Summary to the end. The cover and contents page are not numbered.
- No blank divider pages or section title pages.
- Sections in the official order with the official names.
- 8.5 × 11 pages, typed. No handwritten corrections.
- Title page shows the event, school name, school address, city/state/ZIP, participants and date.
- The signed Statement of Assurances is submitted with the entry.
