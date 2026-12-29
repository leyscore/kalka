# Kalka Engine: library guide

Programs in `examples/`: `hello.rs` (the simplest), `page.rs` (one page), `tiles.rs` and `edits.rs` (editing), `read.rs` (styles and letters), `svg.rs` (text export), `element.rs` (a single element).

```rust
// In a thread with a large stack: std::thread::Builder::new().stack_size(kalka_engine::STACK)
let e = kalka_engine::Engine::new(|url| documents.get(url).cloned()); // Option<Vec<u8>>
let mut p = kalka_engine::Page::open(&e, html, "app://frame/12", 390.0, 844.0);
p.paint(x, y, 512, 512, zoom, &mut rgba); // x, y in pixels of the zoomed image; premultiplied RGBA, transparent outside the drawing
```

## Engine and page

- `Engine`: one per thread, with its pages. System font files and decoded web fonts are shared between all threads.
  - `kalka_engine::builtin(bytes)` adds a font shipped with your app, before the first page opens.
  - `e.provide(url, bytes)`: a resource that arrived later. `e.sweep()`: forgets unused images and fonts.
- Reading: `root`, `children`, `parent`, `name`, `attr`, `text`, `query`, `query_all`, `html`, `missing` (addresses that got no answer), `content_size`.
- `set_ground(rgba)`: the colour under the page, needed by backdrop filters and blend modes. `resize(w, h)`.

## Photos

- A photo is only decoded at the size where it is seen. Pixels are shared by every `Engine` of the program and limited to 256 MB: beyond that, the oldest large ones go first, then the small levels. `kalka_engine::set_photo_budget(bytes)` changes the limit, `kalka_engine::photo_bytes()` tells how much is in use.
- `Engine::with(|url| -> Option<kalka_engine::Data>)` replaces `Engine::new` when contents are not `Vec<u8>`: `Data::file(path)` leaves the photo on disk and reads it again when decoding (the lightest), `Data::from(Arc<[u8]>)` shares bytes without a copy, `Data::new(x)` takes any `AsRef<[u8]> + Send + Sync`. `provide` accepts all of these too.
- `Data::lazy(name, length, |n| …)`: a photo stored in an archive, read at each decoding. `name` must identify the archive, its version and the entry (two contents with the same name and length are taken as identical). The function returns the first `n` bytes or more, all of them for `usize::MAX`, and can be called from any thread.
- When all the open photos would go over half the limit, a JPEG seen small is decoded straight to a half, a quarter or an eighth, without going through the full image.
- If a file given through `Data::file` changes, call `provide` again with a new `Data::file`.
- The same photo received by several engines is kept and decoded once, even if each brings its own copy.

## Editing

- `keep(true)` on the page being edited prepares fast changes (it uses more memory; turn it off with `keep(false)`).
- `set_attr`, `remove_attr`, `set_style(node, "property", "value")`, `set_text`, `insert_html(parent, before, html)`, `remove`, `move_to(node, parent, before)`. Nothing is computed again before `update`.
- `update()` applies everything at once and returns the areas of the page to repaint. Always call it before `paint` or a query.
- Node numbers do not change when other nodes are added or removed.

## Places

- `boxes()`: every `Piece`, in painting order; `node`, `kind` (`Element`, `Pseudo`, `Text`), `rect` before transforms, `matrix` to the page (3 × 3, by rows), `clip`. An element on several lines or columns gives several pieces, a text gives one piece per line (`node` is the text node). `visibility: hidden` is not listed.
- `rects(node)`: the rectangles of an element in the page, transforms included.
- `bounds(node)`: the rectangle around an element, like `getBoundingClientRect` (columns, table captions and blocks inside an inline box included). Use this one for a selection frame.
- `ink()`: the painted extent, shadows included, without the page background.
- `hit(x, y)`, `hit_all(x, y)`: from topmost to bottommost, `pointer-events: none` respected.
- `lines(node) -> Vec<TextLine>`: where each letter of an element or text node is. One `TextLine` per line, per text node and per writing direction.
  - `node`, `from`, `to`: the text node and the characters covered (counted in `char`).
  - `rect`, `matrix`: the place before transforms, then the matrix to the page.
  - `xs`: `to - from + 1` caret positions, from the start of the rectangle; they decrease when `rtl`. `vertical`: they follow the height.
  - An empty line gives a piece without characters; an element without text gives the place of the caret.

## Styles

- `style(node, "property") -> Option<String>`: the computed value, like `getComputedStyle` (`None`: unknown property or element without a box). `styles(node, &["…", "…"])`: several at once.
- `box_styles(i, &["…"])`: the same values for piece number `i` of `boxes()`, pseudo-elements included (`::before`, `::after`, `::marker`).
- Intended differences: `auto` margins and positions stay `auto`, grid tracks stay as written.

## Export

- `text_runs() -> Vec<TextRun>`: all the text, in painting order, one entry per piece of line with the same style.
  - `node`, `text` (after `text-transform` and white space collapsing), `rect`, `baseline`, `matrix`, `clip`, `family` (the one really used), `size`, `weight`, `italic`, `color`, `letter_spacing`, `underline`, `overline`, `strike` (the colour of the line if there is one), `shape`.
  - `after`: this run comes after the first `after` boxes of `boxes()`.
  - `letters`, a list of `Letter`: `font` (a small number), `glyph`, `x`, `y`, `advance`, `axes` (2 × 2 matrix of the letter), `text` it stands for.
- `svg_text_runs() -> Vec<TextRun>`: the same for the `<text>` elements of the document's SVGs, by node and by style. The `x`, `y` and `axes` of each letter follow the path, `matrix` leads to the page, `after` places the text with its SVG. `color` is the fill if it is plain, transparent otherwise (gradient, pattern). Texts repeated by `<use>` are not listed.
- For an SVG `<text>`, `lines` gives one `TextLine` per letter: `rect` = `[0, top, advance, height]` in the letter's own space, `matrix` from that space to the page (viewBox, transforms, rotation along the path), `xs` = 0 and the advance (shared if the letter covers several characters, reversed if `rtl`). A letter outside the path is absent. An empty text gives an empty `TextLine` where its first letter would be, with the element to fill as `node` (`text`, `tspan` or `textPath`). Example: `examples/svg_text.rs`.
- `letter(font, glyph) -> Option<Shape>`: `Contour { path, bold }`, or `Image { png, rect }` for colour emoji, in 1/1000 of the font size, y pointing down. Synthetic slant is part of the outline; `bold` is the width of a stroke to add around it (0 most of the time).
- `font_family(font)`. Font numbers are only valid for this page.
- `ink_of(node) -> [x, y, width, height]`: the extent of a single element with its content. The width is zero if it draws nothing.
- `paint_node(node, x, y, w, h, zoom, &mut rgba)`: paints a single element, at its place in the page, with the same measures as `paint`. It leaves out the rest of the page, and the clips, opacity, filters and masks of its parents. Their transforms stay.
- `paint_box(i, x, y, w, h, zoom, &mut rgba)`: paints piece `i` of `boxes()` alone (shadows, background, border, outline, image or SVG), without its text or children, and without opacity, filter, clip or mask. Transforms included.

## Layer masks

`-kalka-mask: alpha | luminance | outline` turns an element into a mask: it keeps its place but is no longer painted, and its following siblings (in the same parent, up to the next mask) are only seen through it. `none` by default, not inherited.

- `alpha`: its opacity. `luminance`: its brightness multiplied by its opacity. `outline`: its shapes, filled, ignoring opacity and half-transparent colours; an empty element counts by its rounded outline.
- The mask and the masked elements can be rotated, rounded, text or SVG. A mask with `display: none` or `visibility: hidden` masks nothing. Text placed directly in the parent, without an element, is not masked.
- `update()` returns the right areas when the mask moves, changes or disappears. `boxes()` and `hit` always show the mask and the masked elements in full.
- `paint_node` on a masked element or a mask shows it unmasked; on a parent, with its masks. `paint_box`: never any mask.

## Holes for what is drawn behind the page

`-kalka-hole: open` on an element erases everything painted before it inside its border box (rounded corners and clips of its parents included) instead of painting its background. Its shadows, border and children are painted normally. `none` by default, not inherited.

- `holes() -> &[Hole]`: the holes that are really open, in document order. `node`; `rect` before transforms, snapped to CSS pixels like the background; `matrix` to the page; `radii` (horizontal, vertical, clockwise from the top left corner); `clip`, the area of the page where it stays visible; `round`, the `Rounded` parent that also clips it (`rect`, `radii`, `matrix`), if there is one. `seen()` gives the rectangle of the page to cover.
- An element that asks for a hole but is absent from `holes()` paints its usual background. This happens if it or a parent has an opacity, a filter, a blend mode, a mask, a `clip-path` or a backdrop filter, if two rounded parents or a rotated parent clip it, if its corners have a shape other than `round` or `square`, or if it is `inline`, split between columns, a table part (cells included), `html` or `body`.
- `paint_under(node, x, y, w, h, zoom, &mut rgba)`: like `paint`, stopped just before this element. Holes painted before it stay holes.
- `update()` returns the right areas when a hole opens, moves or closes. `paint_node` and `paint_box` paint the usual background, without a hole.
- The colour given to `set_ground` is erased too, unless the page has blend modes (`mix-blend-mode`).

## Known limits

- An element inside an SVG cannot be painted alone: take the `<svg>`.
- Text hidden by an ellipsis: its letters are placed at the edge of the visible text.
- The content of an input field has no text node: `text_runs` gives the field itself.
- `ink` and `ink_of` can miss a few pixels of far-offset underlines, emphasis marks and SVGs that overflow: add a small margin.
- Painted alone, an element with a `backdrop-filter` has nothing to blur behind it.
