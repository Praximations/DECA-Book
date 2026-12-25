# House style for pictures made by an AI

`npm run book -- briefs` prints this with every brief. It describes the look of the real Blis photos already in
`src/assets/images/raw/`, so a generated picture sits beside them without standing out. The team can edit it.

Prompt: Editorial documentary photograph, warm late-afternoon Mediterranean sunlight, muted gold, olive green and stone tones, natural materials, shallow depth of field, calm composition with open space, no text, no logos, no readable labels, no recognisable faces.

## The look

- **Light:** low, warm sun, as in late afternoon. Soft shadows. Never flash, studio lighting or neon.
- **Colour:** the book's own palette: gold (`#BA9561`), olive green, clay, warm stone and paper whites, with charcoal for
  depth. Muted and natural, never saturated or cold blue.
- **Subject:** olive groves, rocky hillsides and coast; hands at work; food and oil on stone, wood, linen or plain
  ceramics; a simple market table. Real places and things, never a studio set.
- **Composition:** one clear subject with room around it. Close-ups have a soft, out-of-focus background. Every picture
  is cropped to its box on the page, so keep the subject in the middle and nothing important at the edges.
- **Kind of image:** a photograph. No illustration, 3D render, collage or drawn style. A diagram is the exception: make
  that as an SVG in the book's colours and fonts.

## Never

- **No text in the picture:** no signs, captions, watermarks or words on packaging.
- **No logos and no product labels.** An invented label would pass for a real Blis product. Show bottles and jars
  unlabelled or turned away.
- **No recognisable people.** Show hands, backs or people out of focus. Never generate the founder, the team or anyone
  named in the book: those spots need the team's own photo.
- **Nothing that passes for evidence.** A generated picture of the survey, the interviews or the stand is a stand-in
  until the team has the real photo. It is always marked `--ai`.

## Technical

- Make it in the shape the brief asks for, 2400 px on the long edge (the book keeps no more than that). If the image
  tool only makes fixed sizes, use its nearest shape and no less than the brief's "print needs" size.
- JPG or PNG, sRGB. No transparency for a photo.
- Give it a plain file name that says what it shows, for example `tasting-table-stand-in.jpg`.
- Place it with `npm run book -- place <file> <page> <path> --ai --alt "what the picture shows"`. The alt text
  describes the picture; it never says "AI".
