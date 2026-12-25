// What the studio can add to a page, and the icons it draws with.
// Every snippet uses the book's own classes (src/styles/components.css), so what you add
// looks like the rest of the book and exports cleanly to PDF, PowerPoint and Canva.

const svg = (body, vb = 24) => `<svg viewBox="0 0 ${vb} ${vb}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  team: svg('<circle cx="9" cy="8" r="3.2"/><path d="M2.8 19.5c.5-3.4 3-5.5 6.2-5.5s5.7 2.1 6.2 5.5"/><circle cx="17.5" cy="9" r="2.4"/><path d="M17 14.2c2.3.2 3.8 1.7 4.3 4.3"/>'),
  elements: svg('<rect x="3" y="3" width="8" height="8" rx="1.5"/><circle cx="17" cy="7" r="4"/><path d="M7 13.5l4.2 7.5H2.8z"/><rect x="13" y="13" width="8" height="8" rx="2"/>'),
  text: svg('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
  photos: svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'),
  charts: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  brand: svg('<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>'),
  details: svg('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
  pages: svg('<rect x="7" y="3" width="13" height="16" rx="2"/><path d="M4 7v12a2 2 0 0 0 2 2h10"/>'),
  advanced: svg('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: svg('<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  up: svg('<path d="M12 19V5M5 12l7-7 7 7"/>'),
  down: svg('<path d="M12 5v14M19 12l-7 7-7-7"/>'),
  left: svg('<path d="M19 12H5M12 19l-7-7 7-7"/>'),
  right: svg('<path d="M5 12h14M12 5l7 7-7 7"/>'),
  copy: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'),
  trash: svg('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/>'),
  parent: svg('<path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>'),
  grip: svg('<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>'),
  edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  close: svg('<path d="M18 6L6 18M6 6l12 12"/>'),
  grid: svg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  single: svg('<rect x="6" y="3" width="12" height="18" rx="2"/>'),
  download: svg('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'),
  check: svg('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
  bold: svg('<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>'),
  italic: svg('<path d="M19 4h-9M14 20H5M15 4L9 20"/>'),
  alignLeft: svg('<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>'),
  alignCenter: svg('<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>'),
  alignRight: svg('<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>'),
  color: svg('<path d="M6 16L12 4l6 12M8.5 11h7"/><path d="M4 20h16" stroke-width="3"/>'),
  fill: svg('<path d="M19 11l-8-8-8.5 8.5a2 2 0 0 0 0 2.8l5.7 5.7a2 2 0 0 0 2.8 0z"/><path d="M5 2l5 5M2 13h15M22 20a2 2 0 0 1-4 0c0-1.6 2-4 2-4s2 2.4 2 4z"/>'),
  swap: svg('<path d="M4 7h13l-3-3M20 17H7l3 3"/>'),
  shape: svg('<circle cx="8" cy="8" r="5"/><rect x="11" y="11" width="10" height="10" rx="1.5"/>'),
  size: svg('<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>'),
  code: svg('<path d="M16 18l6-6-6-6M8 6l-6 6 6 6"/>'),
  upload: svg('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M20 16v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3"/>'),
  play: svg('<path d="M6 4l14 8-14 8z"/>'),
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h0"/>'),
  data: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10M15 10v10"/>'),
  chevron: svg('<path d="M6 9l6 6 6-6"/>'),
  more: svg('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
  warn: svg('<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h0"/>'),
  layers: svg('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>'),
  spacing: svg('<path d="M4 4h16M4 20h16M12 8v8M9 11l3-3 3 3M9 13l3 3 3-3"/>'),
  columns: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>'),
  file: svg('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  tick: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  done: svg('<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.8L16 9.6"/>'),
  circle: svg('<circle cx="12" cy="12" r="9"/>'),
  eye: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: svg('<path d="M3 3l18 18M10.6 5.2A9.9 9.9 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.3 6.3A16.6 16.6 0 0 0 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  focus: svg('<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/><rect x="9" y="8" width="6" height="8" rx="1"/>'),
  comment: svg('<path d="M20 4H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h3v3.5L11.5 17H20a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1z"/>'),
  heart: svg('<path d="M12 20.5S3.5 15.5 3.5 9.4A4.4 4.4 0 0 1 12 7.2a4.4 4.4 0 0 1 8.5 2.2c0 6.1-8.5 11.1-8.5 11.1z"/>'),
  spark: svg('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 2.1 2.1.7-2.1.7L19 20.6l-.7-2.1-2.1-.7 2.1-.7z"/>'),
  plan: svg('<path d="M5 4h14v12l-5 4H5z"/><path d="M14 20v-4h5M8.5 9h7M8.5 12.5h4"/>'),
};
export const icon = (name) => ICONS[name] || '';

/* Text styles: the "Text style" menu and the Text panel. `cls` is the class that makes the style;
   switching style swaps it and keeps any colour or alignment class. */
export const TEXT_STYLES = [
  { id: 'h2', label: 'Subsection title', tag: 'h2', cls: '', html: '<h2><span class="letter">A.</span> Subsection Title</h2>', hint: 'Starts with its outline letter so the contents page finds it' },
  { id: 'h3', label: 'Heading', tag: 'h3', cls: '', html: '<h3>Heading</h3>' },
  { id: 'p', label: 'Paragraph', tag: 'p', cls: '', html: '<p>Write a paragraph here. Double-click any text on the page to edit it.</p>' },
  { id: 'small', label: 'Small text', tag: 'p', cls: 'small', html: '<p class="small">Smaller supporting text for notes and details.</p>' },
  { id: 'caption', label: 'Caption', tag: 'p', cls: 'caption', html: '<p class="caption">Caption or source note</p>' },
  { id: 'eyebrow', label: 'Label', tag: 'span', cls: 'eyebrow', html: '<span class="eyebrow">Label</span>' },
  { id: 'quote', label: 'Pull quote', tag: 'p', cls: 'quote', html: '<p class="quote">“A sentence from the research worth remembering.”</p>' },
  { id: 'note', label: 'Handwritten note', tag: 'p', cls: 'note', html: '<p class="note">a handwritten note</p>' },
];
export const STYLE_CLASSES = TEXT_STYLES.map((s) => s.cls).filter(Boolean);

export const LIST_HTML = `<ul class="list">
  <li>First point</li>
  <li>Second point</li>
  <li>Third point</li>
</ul>`;

/* Elements panel */
export const ELEMENTS = [
  {
    group: 'Boxes',
    items: [
      { label: 'Card', html: '<div class="card">\n  <h3>Card title</h3>\n  <p>Short supporting text.</p>\n</div>' },
      { label: 'Paper card', html: '<div class="card bg-paper">\n  <h3>Card title</h3>\n  <p>Short supporting text.</p>\n</div>' },
      { label: 'Charcoal card', html: '<div class="card dark">\n  <h3>Card title</h3>\n  <p class="muted">Short supporting text.</p>\n</div>' },
      { label: 'Gold card', html: '<div class="card brand">\n  <h3>Card title</h3>\n  <p>Short supporting text.</p>\n</div>' },
      { label: 'Olive card', html: '<div class="card bg-olive">\n  <h3 class="tc-olive">Card title</h3>\n  <p>Short supporting text.</p>\n</div>' },
      { label: 'Clay card', html: '<div class="card bg-clay">\n  <h3 class="tc-clay">Card title</h3>\n  <p>Short supporting text.</p>\n</div>' },
      { label: 'Recommendation', html: '<div class="callout">\n  <span class="tag">Recommendation</span>\n  <p>What Blis Farms should do, and the finding it rests on.</p>\n</div>' },
      { label: 'Quote card', html: '<div class="card bg-paper">\n  <p class="quote">“A sentence a customer said that sums up the finding.”</p>\n  <p class="caption">Survey respondent, age 34</p>\n</div>' },
      { label: 'Key insight', html: '<div class="callout">\n  <span class="tag">Key insight</span>\n  <p>The one thing the reader should take from this page.</p>\n</div>' },
    ],
  },
  {
    group: 'Numbers',
    items: [
      { label: 'ROI summary', wide: true, html: '<div class="grid-3">\n  <div class="card">\n    <div class="stat">\n      <span class="value">$4,800</span>\n      <span class="label">Investment</span>\n    </div>\n  </div>\n  <div class="card">\n    <div class="stat">\n      <span class="value">$11,200</span>\n      <span class="label">Expected return in year one</span>\n    </div>\n  </div>\n  <div class="card brand">\n    <div class="stat">\n      <span class="value">133%</span>\n      <span class="label">Return on investment</span>\n    </div>\n  </div>\n</div>' },
      { label: 'Big number', html: '<div class="stat">\n  <span class="value">68%</span>\n  <span class="label">Describe what this number measures</span>\n</div>' },
      { label: 'Number card', html: '<div class="card">\n  <div class="stat">\n    <span class="value">68%</span>\n    <span class="label">Describe what this number measures</span>\n  </div>\n</div>' },
      { label: 'Three numbers', wide: true, html: '<div class="grid-3">\n  <div class="card">\n    <div class="stat">\n      <span class="value">68%</span>\n      <span class="label">First measure</span>\n    </div>\n  </div>\n  <div class="card">\n    <div class="stat">\n      <span class="value">3.4×</span>\n      <span class="label">Second measure</span>\n    </div>\n  </div>\n  <div class="card dark">\n    <div class="stat">\n      <span class="value">$12k</span>\n      <span class="label">Third measure</span>\n    </div>\n  </div>\n</div>' },
    ],
  },
  {
    group: 'Plans and timelines',
    items: [
      { label: 'Timeline', wide: true, html: '<div class="timeline">\n  <div class="tl-rail"></div>\n  <div class="tl-step">\n    <span class="tl-dot"></span>\n    <span class="tl-when">Month 1</span>\n    <h3>Plan</h3>\n    <p class="small">What happens first.</p>\n  </div>\n  <div class="tl-step">\n    <span class="tl-dot"></span>\n    <span class="tl-when">Month 2</span>\n    <h3>Launch</h3>\n    <p class="small">What happens next.</p>\n  </div>\n  <div class="tl-step">\n    <span class="tl-dot"></span>\n    <span class="tl-when">Month 4</span>\n    <h3>Review</h3>\n    <p class="small">What is checked.</p>\n  </div>\n  <div class="tl-step">\n    <span class="tl-dot"></span>\n    <span class="tl-when">Month 6</span>\n    <h3>Grow</h3>\n    <p class="small">What comes after.</p>\n  </div>\n</div>' },
      { label: 'Numbered steps', html: '<div class="steps">\n  <div class="step">\n    <span class="step-num">1</span>\n    <div class="step-body">\n      <h3>First step</h3>\n      <p class="small">What happens and who does it.</p>\n    </div>\n  </div>\n  <div class="step">\n    <span class="step-num">2</span>\n    <div class="step-body">\n      <h3>Second step</h3>\n      <p class="small">What happens and who does it.</p>\n    </div>\n  </div>\n  <div class="step">\n    <span class="step-num">3</span>\n    <div class="step-body">\n      <h3>Third step</h3>\n      <p class="small">What happens and who does it.</p>\n    </div>\n  </div>\n</div>' },
      { label: 'Gantt chart', wide: true, html: '<table class="data gantt">\n  <thead>\n    <tr><th>Activity</th><th>Jan</th><th>Feb</th><th>Mar</th><th>Apr</th><th>May</th><th>Jun</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>Plan the program</td><td class="on"></td><td class="on"></td><td></td><td></td><td></td><td></td></tr>\n    <tr><td>Launch</td><td></td><td></td><td class="key">★</td><td></td><td></td><td></td></tr>\n    <tr><td>Run and promote</td><td></td><td></td><td class="on"></td><td class="on"></td><td class="on"></td><td></td></tr>\n    <tr><td>Measure results</td><td></td><td></td><td></td><td></td><td class="on"></td><td class="key">★</td></tr>\n  </tbody>\n</table>' },
      { label: 'Objective card', html: '<div class="card">\n  <span class="eyebrow">Objective 1</span>\n  <h3>Raise repeat purchases by 15%</h3>\n  <p class="small">Measured by the share of customers who order again within 90 days.</p>\n</div>' },
    ],
  },
  {
    group: 'Research',
    items: [
      { label: 'Method card', html: '<div class="card">\n  <span class="eyebrow">Survey</span>\n  <h3>Customer survey</h3>\n  <p class="small">Who was asked, how many responded, and when it ran.</p>\n</div>' },
      { label: 'Persona', wide: true, html: '<div class="card">\n  <div class="row">\n    <img class="photo circle h-xs" src="assets/images/booklet-lady.jpg" alt="Customer persona">\n    <div class="col">\n      <span class="eyebrow">Persona</span>\n      <h3>The loyal home cook</h3>\n      <p class="small">Who they are, what they buy, and why they come back.</p>\n    </div>\n  </div>\n</div>' },
      { label: 'SWOT', wide: true, html: '<div class="grid-2">\n  <div class="card bg-sage">\n    <span class="eyebrow tc-sage">Strengths</span>\n    <p class="small">What Blis Farms does well.</p>\n  </div>\n  <div class="card bg-clay">\n    <span class="eyebrow tc-clay">Weaknesses</span>\n    <p class="small">Where it falls short.</p>\n  </div>\n  <div class="card bg-cream">\n    <span class="eyebrow tc-cream">Opportunities</span>\n    <p class="small">Openings in the market.</p>\n  </div>\n  <div class="card bg-wheat">\n    <span class="eyebrow tc-wheat">Threats</span>\n    <p class="small">What could get in the way.</p>\n  </div>\n</div>' },
      { label: 'Before and after', wide: true, html: '<div class="grid-2">\n  <div class="card">\n    <span class="eyebrow">Today</span>\n    <h3>How it works now</h3>\n    <p class="small">The current situation.</p>\n  </div>\n  <div class="card brand">\n    <span class="eyebrow tc-white">With the plan</span>\n    <h3>How it will work</h3>\n    <p class="small">The improved situation.</p>\n  </div>\n</div>' },
    ],
  },
  {
    group: 'Layouts',
    items: [
      { label: 'Two columns', wide: true, html: '<div class="grid-2">\n  <div class="col">\n    <h3>Left column</h3>\n    <p>Text for the left column.</p>\n  </div>\n  <div class="col">\n    <h3>Right column</h3>\n    <p>Text for the right column.</p>\n  </div>\n</div>' },
      { label: 'Three columns', wide: true, html: '<div class="grid-3">\n  <div class="col">\n    <h3>First</h3>\n    <p>Short text.</p>\n  </div>\n  <div class="col">\n    <h3>Second</h3>\n    <p>Short text.</p>\n  </div>\n  <div class="col">\n    <h3>Third</h3>\n    <p>Short text.</p>\n  </div>\n</div>' },
      { label: 'Photo and text', wide: true, html: '<div class="grid-2">\n  <img class="photo h-m" src="assets/images/about-olive-oil.jpg" alt="Blis Farms olive oil">\n  <div class="col">\n    <h3>Heading</h3>\n    <p>Text that sits beside the photo.</p>\n  </div>\n</div>' },
      { label: 'Text and photo', wide: true, html: '<div class="grid-2">\n  <div class="col">\n    <h3>Heading</h3>\n    <p>Text that sits beside the photo.</p>\n  </div>\n  <img class="photo h-m" src="assets/images/rocky-olive-trees.jpg" alt="Olive trees on a rocky hillside">\n</div>' },
      { label: 'Photo with caption', html: '<figure class="stack">\n  <img class="photo h-m" src="assets/images/closeup-hands-looking-at-olives.jpg" alt="Hands sorting olives">\n  <figcaption class="caption">Caption: what the photo shows</figcaption>\n</figure>' },
      { label: 'Two photos', wide: true, html: '<div class="grid-2">\n  <img class="photo h-s" src="assets/images/aerial-view-of-olive-grove.jpg" alt="Aerial view of an olive grove">\n  <img class="photo h-s" src="assets/images/about-lemons.jpg" alt="Lemons on the tree">\n</div>' },
      { label: 'Four cards', wide: true, html: '<div class="grid-4">\n  <div class="card">\n    <h3>One</h3>\n    <p class="small">Short text.</p>\n  </div>\n  <div class="card">\n    <h3>Two</h3>\n    <p class="small">Short text.</p>\n  </div>\n  <div class="card">\n    <h3>Three</h3>\n    <p class="small">Short text.</p>\n  </div>\n  <div class="card">\n    <h3>Four</h3>\n    <p class="small">Short text.</p>\n  </div>\n</div>' },
    ],
  },
  {
    group: 'Tables',
    items: [
      { label: 'Table', wide: true, html: '<table class="data">\n  <thead>\n    <tr><th>Item</th><th>Detail</th><th class="num">Value</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>First row</td><td>Description</td><td class="num">0</td></tr>\n    <tr><td>Second row</td><td>Description</td><td class="num">0</td></tr>\n    <tr><td>Third row</td><td>Description</td><td class="num">0</td></tr>\n  </tbody>\n</table>' },
      { label: 'Budget table', wide: true, html: '<table class="data">\n  <thead>\n    <tr><th>Item</th><th>What it pays for</th><th class="num">Cost</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>Item one</td><td>Description</td><td class="num">$0</td></tr>\n    <tr><td>Item two</td><td>Description</td><td class="num">$0</td></tr>\n    <tr class="total"><td>Total</td><td></td><td class="num">$0</td></tr>\n  </tbody>\n</table>' },
      { label: 'KPI table', wide: true, html: '<table class="data">\n  <thead>\n    <tr><th>KPI</th><th class="num">Baseline</th><th class="num">Target</th><th>How it is measured</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>Repeat purchase rate</td><td class="num">0%</td><td class="num">0%</td><td>Order history</td></tr>\n    <tr><td>Loyalty sign-ups</td><td class="num">0</td><td class="num">0</td><td>Program records</td></tr>\n    <tr><td>Customer satisfaction</td><td class="num">0</td><td class="num">0</td><td>Follow-up survey</td></tr>\n  </tbody>\n</table>' },
    ],
  },
  {
    group: 'Lists',
    items: [
      { label: 'Diamond list', html: '<div class="checks">\n  <div class="check">\n    <span class="mark"></span>\n    <p>First point</p>\n  </div>\n  <div class="check">\n    <span class="mark"></span>\n    <p>Second point</p>\n  </div>\n  <div class="check">\n    <span class="mark"></span>\n    <p>Third point</p>\n  </div>\n</div>' },
      { label: 'Bibliography', wide: true, html: '<div class="biblio">\n  <p>Author, A. (2026). <em>Title of the work</em>. Publisher. https://example.com</p>\n  <p>Organization Name. (2025, May 4). Title of the web page. <em>Site Name</em>. https://example.com</p>\n</div>' },
    ],
  },
  {
    group: 'Lines and placeholders',
    items: [
      { label: 'Gold rule', html: '<div class="dash"></div>' },
      { label: 'Divider', html: '<div class="divider"></div>' },
      { label: 'Placeholder', html: '<div class="todo">Placeholder: describe what goes here</div>' },
    ],
  },
];

/* Charts panel: one tile per chart type (data comes from docs/chart-samples, then you edit it) */
export const CHART_INFO = {
  bar: { label: 'Bar', art: '<rect x="6" y="26" width="8" height="16" rx="1.5"/><rect x="18" y="14" width="8" height="28" rx="1.5" class="hi"/><rect x="30" y="20" width="8" height="22" rx="1.5"/><rect x="42" y="30" width="8" height="12" rx="1.5"/>' },
  hbar: { label: 'Horizontal bar', art: '<rect x="6" y="8" width="44" height="6" rx="3" class="hi"/><rect x="6" y="18" width="36" height="6" rx="3"/><rect x="6" y="28" width="26" height="6" rx="3"/><rect x="6" y="38" width="18" height="6" rx="3"/>' },
  donut: { label: 'Donut', art: '<circle cx="28" cy="26" r="15" fill="none" stroke-width="8" class="ring"/><path d="M28 11a15 15 0 0 1 13 22" fill="none" stroke-width="8" class="arc"/>' },
  line: { label: 'Line', art: '<polyline points="6,38 16,32 26,34 36,22 46,16 54,10" fill="none" stroke-width="3" class="ln"/><circle cx="54" cy="10" r="3" class="hi"/>' },
  stacked: { label: '100% stacked', art: '<rect x="6" y="10" width="20" height="8" class="hi"/><rect x="26" y="10" width="16" height="8"/><rect x="42" y="10" width="10" height="8" class="lt"/><rect x="6" y="22" width="28" height="8" class="hi"/><rect x="34" y="22" width="12" height="8"/><rect x="46" y="22" width="6" height="8" class="lt"/><rect x="6" y="34" width="36" height="8" class="hi"/><rect x="42" y="34" width="7" height="8"/><rect x="49" y="34" width="3" height="8" class="lt"/>' },
};

/* Colour choices the toolbar offers. Each is a class from components.css and the token it shows. */
export const TEXT_COLORS = [
  { label: 'Default', cls: '', token: null },
  { label: 'Charcoal', cls: 'tc-ink', token: '--color-ink' },
  { label: 'Soft', cls: 'tc-soft', token: '--color-ink-soft' },
  { label: 'Muted', cls: 'tc-muted', token: '--color-muted' },
  { label: 'Gold', cls: 'tc-gold', token: '--color-gold-deep' },
  { label: 'Wheat', cls: 'tc-wheat', token: '--tone-wheat-deep' },
  { label: 'Olive', cls: 'tc-olive', token: '--tone-olive-deep' },
  { label: 'Clay', cls: 'tc-clay', token: '--tone-clay-deep' },
  { label: 'Sage', cls: 'tc-sage', token: '--tone-sage-deep' },
  { label: 'Slate', cls: 'tc-cream', token: '--tone-cream-deep' },
  { label: 'White', cls: 'tc-white', token: '--color-on-dark' },
];
export const FILLS = [
  { label: 'Default', cls: '', token: null },
  { label: 'White', cls: 'bg-white', token: '--color-surface' },
  { label: 'Paper', cls: 'bg-paper', token: '--color-paper' },
  { label: 'Linen', cls: 'bg-linen', token: '--color-surface-2' },
  { label: 'Sand', cls: 'bg-sand', token: '--color-sand' },
  { label: 'Gold wash', cls: 'bg-wash', token: '--color-gold-wash' },
  { label: 'Wheat', cls: 'bg-wheat', token: '--tone-wheat-paper' },
  { label: 'Olive', cls: 'bg-olive', token: '--tone-olive-paper' },
  { label: 'Clay', cls: 'bg-clay', token: '--tone-clay-paper' },
  { label: 'Sage', cls: 'bg-sage', token: '--tone-sage-paper' },
  { label: 'Mist', cls: 'bg-cream', token: '--tone-cream-paper' },
];
export const CARD_FILLS = [
  { label: 'Charcoal', cls: 'dark', token: '--color-ink' },
  { label: 'Gold', cls: 'brand', token: '--color-gold' },
];
export const PHOTO_SHAPES = [
  { label: 'Rounded', cls: '' },
  { label: 'Square corners', cls: 'square' },
  { label: 'Circle', cls: 'circle' },
  { label: 'Cut corners', cls: 'cut' },
];
export const PHOTO_SIZES = [
  { label: 'Auto', cls: '' },
  { label: 'Small (1.6 in)', cls: 'h-s' },
  { label: 'Medium (2.4 in)', cls: 'h-m' },
  { label: 'Large (3.4 in)', cls: 'h-l' },
  { label: 'Extra large (4.6 in)', cls: 'h-xl' },
];
export const SPACE_ABOVE = [
  { label: 'Normal', cls: '' },
  { label: 'A little more', cls: 'mt-s' },
  { label: 'More', cls: 'mt-m' },
  { label: 'Much more', cls: 'mt-l' },
  { label: 'Push to the bottom', cls: 'push-down' },
];
export const SPACE_INSIDE = [
  { label: 'Normal', cls: '' },
  { label: 'None', cls: 'gap-0' },
  { label: 'Tight', cls: 'gap-s' },
  { label: 'Loose', cls: 'gap-l' },
];
export const GRID_COUNTS = [
  { label: '2 columns', cls: 'grid-2' },
  { label: '3 columns', cls: 'grid-3' },
  { label: '4 columns', cls: 'grid-4' },
];
export const GRID_RATIOS = {
  'grid-2': [
    { label: 'Equal', cls: '' },
    { label: 'Wide left (2 : 1)', cls: 'cols-21' },
    { label: 'Wide right (1 : 2)', cls: 'cols-12' },
    { label: 'Slightly wide left (3 : 2)', cls: 'cols-32' },
    { label: 'Slightly wide right (2 : 3)', cls: 'cols-23' },
  ],
  'grid-3': [
    { label: 'Equal', cls: '' },
    { label: 'Wide first', cls: 'cols-211' },
    { label: 'Wide middle', cls: 'cols-121' },
    { label: 'Wide last', cls: 'cols-112' },
  ],
  'grid-4': [{ label: 'Equal', cls: '' }],
};
export const CHART_SIZES = [
  { label: 'Small', value: '1.6' },
  { label: 'Medium', value: '2.2' },
  { label: 'Large', value: '3' },
  { label: 'Extra large', value: '4' },
];

/** A friendly name for an element on the page. */
export function nameOf(el) {
  const c = el.classList, t = el.tagName.toLowerCase();
  if (t === 'img') return 'Photo';
  if (el.matches('figure.chart')) return 'Chart';
  if (el.matches('[data-toc-target]')) return 'Contents (automatic)';
  if (t === 'svg') return 'Icon';
  if (t === 'h1') return 'Section title';
  if (t === 'h2') return 'Subsection title';
  if (t === 'h3') return 'Heading';
  if (t === 'ul' || t === 'ol') return 'Bullet list';
  if (t === 'li') return 'List item';
  if (t === 'table') return 'Table';
  if (t === 'tr') return 'Table row';
  if (t === 'td' || t === 'th') return 'Table cell';
  if (t === 'thead' || t === 'tbody') return 'Table body';
  const named = [['footer-left', 'Footer'], ['section-head', 'Section header'], ['running-head', 'Running head'], ['kpis', 'Number row'], ['kpi', 'Number box'], ['lede', 'Opening line'], ['ruled', 'Part'], ['sub-head', 'Small heading'], ['panel', 'Panel'], ['fig', 'Photo with caption'], ['big', 'Big number'], ['by', 'Source line'], ['loyalty', 'Loyalty card'], ['card', 'Card'], ['callout', 'Key insight'], ['stat', 'Big number'],
    ['grid-2', 'Two columns'], ['grid-3', 'Three columns'], ['grid-4', 'Four columns'], ['col', 'Column'], ['row', 'Row'], ['half', 'Half page'], ['spread', 'Spread'],
    ['dash', 'Gold rule'], ['divider', 'Divider'], ['rule', 'Rule'], ['todo', 'Placeholder'], ['quote', 'Pull quote'], ['note', 'Handwritten note'],
    ['eyebrow', 'Label'], ['caption', 'Caption'], ['small', 'Small text'], ['value', 'Number'], ['label', 'Number label'], ['tag', 'Tag'], ['corner', 'Photo corner'],
    ['rh-section', 'Section name'], ['rh-sub', 'Continued note'], ['stack', 'Stack'],
    ['timeline', 'Timeline'], ['tl-step', 'Timeline step'], ['tl-rail', 'Timeline line'], ['tl-dot', 'Timeline dot'], ['tl-when', 'Date label'],
    ['steps', 'Numbered steps'], ['step', 'Step'], ['step-num', 'Step number'], ['step-body', 'Step text'], ['gantt', 'Gantt chart'],
    ['checks', 'Diamond list'], ['check', 'List point'], ['mark', 'Diamond'], ['biblio', 'Bibliography']];
  for (const [k, v] of named) if (c.contains(k)) return v;
  if (t === 'p') return 'Paragraph';
  if (t === 'figure') return 'Figure';
  if (t === 'figcaption') return 'Caption';
  if (t === 'span') return 'Text';
  return 'Group';
}
