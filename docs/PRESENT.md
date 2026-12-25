# Present mode: the book as a show

Present mode turns the book into a presentation. A camera flies from page to page, each page builds itself
in front of the judge, and the close-ups bring the numbers and charts to life. It shows the real pages, so
there is nothing to write twice: change the book and the show changes with it.

## Open it

- **In the editor:** click **Present** (top right). It opens on the page you are looking at.
- **As one file for the day:** run this, then open `dist/Blis-Farms-DECA-Book-Presentation.html` in Chrome or Edge.

```bash
npm run present
```

The file holds the pages, photos and fonts inside it. It needs no internet and no other file, so copy it to
the laptop you will present from (and to a USB stick as a spare). DECA supplies no power and no internet at
the presentation, so charge the laptop and use this file, not the editor.

## How a show runs

1. **The whole book**, with the title over it.
2. **Each page**: the camera flies to it and its parts rise into place. A new section is announced with its
   number and name on the way.
3. **Two or three close-ups** down the page, large enough to read. Here the numbers count up, the charts draw
   themselves, bars fill and tables light up row by row. The rest of the page steps back.
4. **The whole book again**, with a thank-you.

Press → for every step, or ↓ to skip straight to the next page when you are short of time.

## Keys

| Key | What it does |
|---|---|
| → or Space | Next step (a presentation clicker sends this) |
| ← | Back one step |
| ↓ / ↑ | Next / previous page |
| Click a part of the page | Close in on it. Click again to step back |
| O | The whole book. Click any page to fly there |
| A number, then Enter | Go to that page (for a judge's question: "can we see the budget again?") |
| F | Full screen |
| L | Pointer (a glowing dot that follows the mouse) |
| T | Timer, counting towards the 15 minutes DECA allows (it turns amber at 12 and red at 15) |
| B | Black screen, to bring the eyes back to you |
| A | Play on its own |
| R | Play this step again |
| ? | Show all the keys |

On a phone or tablet: swipe left and right for steps, up and down for pages, tap a part to close in.

## Options in the address

Add these after the file name or after `/present`, for example `...Presentation.html?timer=1#p7`.

| Option | Effect |
|---|---|
| `#p7` | Start on page 7 (`#p7.2` = its second close-up, `#title`, `#contents`, `#end`) |
| `?timer=1` | Start with the timer running |
| `?min=12` | Count towards 12 minutes, not 15 (`?min=0` for no limit) |
| `?auto=1` | Play on its own; add `&dwell=6` for six seconds a step and `&loop=1` to start again at the end |
| `?motion=off` | No flying and no build-up, only cuts (this is also what a computer set to "reduce motion" gets) |

## Before you present

- Finish the book first. Blanks (`[text in brackets]`, `00%`) show in the show exactly as they do in the book,
  and a number made of zeros does not count up.
- Rehearse with the timer on. Set-up time counts towards the 15 minutes.
- Present from Chrome or Edge in full screen. The show fits the screen it is on, so check it once on the
  screen or projector you will use: a wider screen gets larger close-ups, a tall one fewer of them.
- Each participant must take part: split the sections between you and use ↓ to hand over at a section.

## The slides as a film

The **Presentation** tab (and any other tab) plays in the same presenter, but as a film, not a fly-through:
one slide fills the screen, its parts arrive one after the other, and the cut to the next slide is chosen to
fit what the two slides are.

### Open it

- **In the editor:** open the tab and click **Present**. It starts on the slide you are looking at and leaves
  out the slides you have hidden.
- **As one file for the day:** run this, then open `dist/Blis-Farms-DECA-Book-Presentation-Film.html` in
  Chrome or Edge. Like the book's file, it needs no internet and no other file.

```bash
npm run present -- presentation
```

  (`presentation` is the tab's folder name in `src/tabs/`. The editor's download menu for a tab gives the same file.)

### How a slide plays

1. **The slide arrives** with its heading: the small label settles into place and the title rises line by line.
   A title card or a quote arrives whole.
2. **Each press of → brings the next part**: a row of numbers counts up, a chart draws itself, a photo wipes
   open, a table comes in row by row. A list of up to six steps, checks or dates comes one item at a time.
3. **The cut to the next slide**: a section's title card wipes across in the section's colour; the first slide
   after a title card is zoomed into through it; a quote fades in; two slides with the same label or the same
   chart keep it on screen while the rest changes; otherwise the old slide is pushed away.

While a slide is up, the picture pushes in very slowly, so the screen is never quite still.
← goes back one step and shows it at once, without playing it again.

### Keys

| Key | What it does |
|---|---|
| →, Space or a click | Next step (a clicker's forward button works too) |
| ← | Back one step |
| ↓ / ↑ | Next / previous slide, skipping its steps |
| A number, then Enter | Go to that slide |
| O | All the slides at once. Click one, or move with the arrows and press Enter |
| Home / End | First / last slide |
| R | Play this step again |
| F, L, T, B, A, ? | Full screen, pointer, timer, black screen, play on its own, the keys: as in the book's show |

On a phone or tablet: swipe left and right for steps, up and down for slides.
The corner shows where you are ("7 / 22") and the thin line at the bottom how far through the film you are.
At the end the last slide stays up.

### Options in the address

| Option | Effect |
|---|---|
| `#s7` | Start on slide 7 (`#s7.2` = with its second step already showing) |
| `?hide=…` | Leave slides out of this showing, by file name, with commas between (the editor adds this for hidden slides) |
| `?auto=1` | Play on its own. Each step stays as long as it takes to read; `&dwell=6` makes it six seconds, `&loop=1` starts again at the end |
| `?timer=1`, `?min=12` | The timer, as in the book's show |
| `?motion=off` | Plain fades only: no cuts, no build-up, no camera (also what "reduce motion" gets) |

### Choosing how a slide moves

The film decides by itself, and that is usually right. To decide yourself, select a slide in the editor and use
**Film** (the cut into this slide) or select one of its parts and use **Appears**. They set these classes, which
can also be typed in the slide's file:

| Where | Class | Effect |
|---|---|---|
| The slide | `cut-fade`, `cut-push`, `cut-zoom`, `cut-wipe`, `cut-morph`, `cut-none` | The cut into this slide |
| The slide | `at-once` | The whole slide arrives in one step |
| A part of it | `with-slide` | This part arrives with the slide, not on its own press |
| A part of it | `with-last` | This part arrives together with the part before it |

## How it works (for whoever changes it)

- `present/stage.js` and `present/stage.css` are the whole thing. They are added to the built book
  (`dist/book.html`) after `runtime.js`: by the editor's server at `/present`, and by `scripts/present.mjs`
  for the one-file version. Pages need no extra markup.
- **The storyboard is worked out from the layout.** Each page is scanned for its parts (cards, panels, tables,
  charts, headings…), and the parts are grouped top to bottom into close-ups that fit the screen. A heading
  stays with what it introduces. Full-bleed photos and fills (`data-bleed`) stay behind as the backdrop.
- **The camera** follows the smooth zoom-and-pan path of van Wijk and Nuij (pull back, travel, close in as one
  move), and the stage leans slightly into each move.
- **One clock drives everything.** Movement uses the browser's own animations (transform and opacity, so it
  stays smooth); only the counting numbers are moved by script. `window.__stage.capture.begin()` freezes the
  clock and `.step(ms)` moves it, which is how a show can be filmed frame by frame.
- New components animate without changes if they use the usual classes: a `.value` counts up, a
  `figure.chart` draws, a `.meter-fill` fills, a `table` lights up row by row, and the children of
  `.timeline`, `.steps`, `.ladder`, `.chips`, `.checks`, `.punch` and `.stall` pulse in turn.
- It never invents content: every word and number on screen comes from the page or from `book.config.json`.
- **A tab plays as a film.** The same two files do it: a built tab (`dist/tab-<id>.html`) has `data-tab` on its
  `<body>`, and that switches `stage.js` to film mode. Nothing else about the book's show changes.
  `scripts/present.mjs <tab>` writes the one-file film; the editor serves it at `/present?tab=<id>`.
- **The film's storyboard is also read from the slide.** The heading (`.eyebrow`, `h1`, `h2`) is the arrival,
  then each direct child is a step; a single wrapper (`grid-2`, `stack`…) is opened up so its columns are the
  steps. Backdrops and fills (`data-bleed`, `.backdrop`, `.shade`) are never a step.
- **Text is split only while it moves.** Titles are cut into lines and quotes into words when their step
  plays, and the slide's own markup is put back the moment it ends, so a slide at rest is exactly the built
  slide. Only `transform`, `opacity`, `clip-path` and `filter` are animated, and only the slide on screen and
  the one arriving are drawn.
- **For tests:** `window.__stage.film` is true in a film; `state` gives `slide`, `beat`, `beats`, `busy`, `cut`,
  `mode` (`show` or `grid`) and `camera`; `shots` lists the slides with their steps and cuts;
  `go(slide, beat, { built, cut })` jumps; `settle()` ends whatever is moving.
