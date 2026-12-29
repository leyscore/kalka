# Responsive

Bring a screen to a tablet and a phone without losing what it is for. A phone is not a narrow desktop: people hold it in one hand, often in a hurry.

## Decide

Look at the original with `get_screenshot`, then sort its content into what people come for, what helps, and what can wait. That order is the phone's order. Nothing disappears without a way to reach it.

## Make

1. Copy the screen with `clone_node`, once per size, and name the copies after the original: "Pricing, tablet", "Pricing, phone". Usual widths are 834 and 390. Leave the original as it is.
2. Set the width of the frame and let its height follow its content.
3. Rework each one with `edit_html` or `batch_update`. Keep the same classes and variables, so that a later change reaches all three.

## What changes

- **Columns** stack in the order of reading, not always the order of the code. A tablet often keeps two.
- **Navigation:** up to five places fit in a bar at the bottom of a phone; beyond that, a menu.
- **Tables** become a list where each row shows its two or three useful values, or slide sideways with the first column held.
- **Side panels** become a page or a sheet that comes from below.
- **Hover** does not exist: what it revealed has to be visible or one touch away.
- **Letters:** large titles shrink a lot, running text does not. Keep 16 px at least in fields.
- **Edges:** 16 to 20 px on a phone, 24 to 32 on a tablet. Gaps between sections shrink by about a third.
- **Targets** are at least 44 px high, with 8 px between them. The main action sits where a thumb can reach.
- **Pictures** are cropped again around their subject rather than shrunk.

## Check

See both frames at real size. Look for text cut or wrapped to one word per line, anything wider than the screen, and two actions of equal weight side by side. Try the longest name and the longest price. Then say what was moved or folded away, and where it went.
