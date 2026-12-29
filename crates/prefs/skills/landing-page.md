# Landing page

One page, one reader, one thing they should do at the end of it.

## Before drawing

Answer in a line each, from what the person said and never from imagination: what is it, for whom, what does it replace in their day, why believe it, what is the one action? Ask for what is missing if it changes the page. Do not make up customers, figures, quotes or prizes: leave a clearly marked place such as "[customer quote]" and say so.

## The first screen

Someone who leaves after it should still know what the product does.
- A headline that only this product could use. Swap the name for a rival's: if it still works, write another.
- One or two sentences that say how.
- One main button that says what happens next. A second one only if it is quieter.
- The product itself, large and legible, doing the thing the headline claims. Draw its real interface rather than an abstract picture.

## The rest

Order the sections by the questions a doubtful reader asks, and give each section one answer. Often: how does it work, what does it look like in my case, who else uses it, what does it cost, what if I change my mind. Drop the questions nobody asks. Four strong sections beat nine thin ones.

Vary the shape with the content: a sequence is drawn as a sequence, a comparison as a table, one strong fact alone in a wide space. If three sections in a row have the same skeleton, two of them are in the wrong form.

End by repeating the action, once, with what holds people back answered next to it (price, time, card needed or not). Then a small footer.

## Drawing

Announce a long page with `plan_sections`, then write it with `write_html` section by section, in the order it is read. Use sizes that flow (`max-width`, `clamp`, grid) so that it holds on a phone. Look at the whole page once with `get_screenshot`: squint, and the action should still stand out on every screenful.
