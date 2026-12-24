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
