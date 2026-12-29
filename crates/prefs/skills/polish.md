# Polish

The design is decided; now make it exact. Change nothing in its idea, its content or its order. If something deeper is wrong, say it and leave it.

## Go through it once, in this order

Start with a large `get_screenshot`, then the values with `get_html`.

1. **Lines up.** Left edges share a few verticals. Icons are centered on the text beside them by eye, not only by number. Figures in columns end on the same line and have equal widths (`font-variant-numeric: tabular-nums`).
2. **Gaps.** Bring every gap to the scale in use. The space inside a group is smaller than the space around it, everywhere.
3. **Letters.** Large titles a little tighter in spacing and line height. No word alone on a last line (`text-wrap: balance` for titles, `pretty` for text). Real quotes and apostrophes, and the right spaces for the language.
4. **Corners.** A shape inside another has a smaller corner: the outer one less the gap.
5. **Color.** Near twins merged. Lines just strong enough to be seen. Contrast measured on soft text, on buttons and on pictures.
6. **Depth.** One light, from above. A higher thing has a wider and softer shadow, never a darker one.
7. **Icons.** One family, one stroke width, one size per role.
8. **States.** Hover, focus, pressed and off exist and belong to the same family. The focus can be seen without a mouse.
9. **Content.** Try a very long name, a zero, an empty list. Replace leftover sample text.

## Fix

Put the changes together in as few `batch_update` calls as possible. When one value is wrong in many places, correct the class or the variable, not each layer.

Then compare the new picture with the first at the same size. If a change can't be seen or explained, take it back. Report in a short list, the most visible first.
