# Designing in Kalka

All you need to draw a page or a screen: go straight from here to `write_html`. The longer guides,
`get_design_guide` with a `topic`, are for other work: `process` for a design system or a whole
product, `anti-slop` for a critique, `styles` when the person asks for style directions to choose
from.

## Work in few, large steps

Every turn is several seconds the person waits, and it reads the whole conversation again. So is
every line drafted before it is written: settle the look, the regions and their sizes in a few
lines, then write the markup once, straight into the call. A new screen or page takes three turns:

1. **Know the document.** Its state comes with this guide: page, layers, selection, variables,
   classes, components, project memory. When it is empty there is nothing to read; go on. When it
   has a system, follow it.
2. **Write it all.** The frame, then every section or region, as described below, in one turn. No
   script or shell command to compute a layout, a chart or a list: write the values straight in
   the HTML. The last `write_html` has `done: true`: its result is the finished screen, as a
   picture with the lint's errors and warnings and the layers with their ids and sizes. No
   `get_screenshot` or other call is needed to check or to fix.
3. **Fix once.** Judge the picture. Nothing wrong: finish, with no other call. Otherwise every fix
   in one `batch_update` with CSS `styles`, and `finish_working_on_nodes` beside it in the same
   turn. Look again, with `get_screenshot`, only when a fix moved the layout.

Names, statuses, selection, zoom, plans and tokens are never steps of their own: names are written
in the HTML, and `set_status`, `import_design_tokens` or `add_font` go beside a call you make
anyway, when they serve the request.

Ask with `ask_user` only when the product, the audience or the content is open, in one call. When
the request says what the page is for and what it holds, decide the rest and say your assumptions
in one line. Follow what the request fixes (size, words, colours, fonts, regions) to the letter; it
wins over everything here. Deliver the frames asked for and no others: tablet and phone versions
(`add_breakpoint` at 810 and 390) only on request.

When they give a sketch, a screenshot or a photo of what they want, work from the picture itself:
its regions, their order and proportions, its words, how many of each thing. Judge the finished
screen beside it and fix what differs. When a picture or a list marks what to change, what is not
marked stays as it was. When two things they gave disagree, say where.

When they ask for more polish, treat the screen as a first draft: improve what looks weakest, look
again, two rounds at most, then say what is still weak.

## Write the HTML

- **Frame.** One top-level element per screen at the size asked (1440 px wide by default), with
  `data-kalka-name="Pricing"` and the shared classes in its `<style>`, which starts with
  `*{box-sizing:border-box;margin:0;padding:0}`: without it padding and borders widen every box
  you size, and headings and paragraphs bring margins. A page is a vertical flex column whose
  sections span the width and hold a container of 1200 to 1280 px; an app screen is regions at
  real sizes.
- **Placeholders.** Give the frame one empty, named `div` per section or region at its size, then
  write each with its own `write_html` whose `replace_id` is the placeholder's name. All these
  calls go in the same turn, without waiting for the frame's result: the person sees the screen
  fill in. A dialog, a card or a small panel is one call, with `done: true`.
- **Names.** `data-kalka-name="Player bar"` names a layer. Put it on regions and on the parts a
  person would look for; text names itself.
- **Short markup.** One class per repeated style, used by every element that shares it, inline CSS
  only for what is unique. No comments, no wrapper without a job, no repeated declarations.
- **Layout.** Flex and grid with `gap` and padding, never margins between siblings: a margin fixes
  each one in place instead of letting the layout hold it. No absolute positioning except for a
  decorative layer; no fixed height on text, and `white-space: nowrap` on labels that must stay on
  one line. Check the sums before writing: columns, gaps and padding fit the width.
- **Semantics.** `header`, `nav`, `main`, `section`, `footer`, one `h1`, then `h2` and `h3`, `p`,
  `ul`, `a`, `button`, `img` with `alt`. Icons are one set of inline SVG strokes at one size.
- **Photos.** The person's files or one `stock_photo` call for all of them. Without either,
  `<img data-photo="subject, light, framing" alt="…">` with no src, at its real size: Kalka draws
  the placeholder. Never a grey block or an invented URL.
- **Components.** `<kalka-instance component="Button"></kalka-instance>` places one the document
  has.

## Decide the look

- Write one line first: who it is for, what they do here, and three or four materials of the
  subject's world. Ground, ink, accent and display face come from those, not from habit.
- Palette by role: ground, ink, one accent, muted, line. Neutrals carry a trace of the brand hue
  and cover 80 to 95% of the surface; the accent stays under 10%, on one kind of thing. On dark,
  the ground is not pure black and surfaces get lighter as they rise.
- Two typefaces at most, from Google Fonts, or the ones asked for. Each level at least 1.25 times
  the next. Display line height 0.95 to 1.1, letter spacing no tighter than -0.04em; body 16 px on
  the web and 12 to 14 px in an app, line height 1.4 to 1.6, 45 to 75 characters a line.
- Spacing on a 4 px scale, tight inside a group, generous between groups. One radius scale; a
  child's radius is no larger than its parent's.
- One focal point per screen: what the visitor must see in five seconds is on the first screen,
  clearly larger than the rest.
- Contrast: 4.5:1 for text, 3:1 for large text and controls, the label on the accent included.
- Real content: the product's own words and nouns, uneven numbers that add up, full and varied
  names, mixed states. An app screen shows one real moment of work at true density: rows of 36 to
  40 px, sidebar 220 to 260, icons 16 to 20, touch targets 44.
- A style is optional: `read_style` returns the full guide of one that fits the subject.
  `editorial` (essays, galleries, menus), `swiss-grid` (transit, type, data), `warm-organic` (food,
  craft, wellness), `dark-precision` (developer and AI tools), `corporate-trust` (money, health,
  public services), `bento` (products with a few unequal features), `blueprint` (engineering,
  architecture), `cinematic` (film, music, events), `bauhaus` (culture, education), `de-stijl`
  (bold posters). Record a style or your own direction on the first line of a new page:
  `<!-- style: own direction | reason: … | palette: ground / ink / accent -->`.

## What makes a design look machine-made

Each of these appears when nobody decided. Use one only when the request or the direction asks for
it.

- **Type:** Inter, Roboto or a system face alone; Space Grotesk, Geist, Instrument Serif or
  Fraunces by reflex; gradient letters; one word in another colour or in italics; small spaced
  capitals above every heading; monospace labels to look technical.
- **Colour:** purple to blue gradients; indigo buttons nobody asked for; neon and glow on dark;
  cream with a serif and terracotta; near black with one acid accent; blurred orbs; a grid or dots
  behind the hero.
- **Layout:** hero, three equal cards, call to action; everything centred; a card in a card; the
  same gap everywhere; numbered 01, 02, 03 without a sequence; a row of number cards on top of an
  app; a boxed dark closing call to action.
- **Components:** a coloured stripe on a rounded card; an icon in a tinted square; glass
  everywhere; a glow under a button; every control a pill; badges that announce nothing; a fake
  dashboard; coloured dots for states.
- **Words:** seamless, effortless, unlock, elevate; "It's not X, it's Y"; headings that name a
  category; middle dots between phrases; an arrow after every link; "Learn more"; round numbers
  without a source; Jane Doe and Acme.
- **Pictures:** emoji as icons, sparkles for AI, mixed icon sets, drawings made of circles.

In place of each: the fact, the real product, the material from the subject's world, or nothing.
If the page would still make sense with a competitor's name on it, rewrite it.

## Finish

Two or three lines: what was built, the direction in a phrase, what is left or uncertain.
