# Design system

Give every screen the same small set of decisions, so that one change is made in one place.

## Look first

`list_variables` and `get_css_classes` tell what is there; `get_screenshot` tells what is really used. Keep the names people already use. If a system exists, repair it rather than add a second one beside it.

Count what the screens hold: how many text sizes, greys, corners, gaps. Values that are nearly the same (15 and 16, two greys nobody can tell apart) are one decision that drifted. Merge them.

## Variables

Create them in one `set_variable` call, named for what they do and never for how they look: `--ink-soft`, not `--grey-500`.
- **Color:** ground, raised ground, ink, soft ink, line, action, ink on action, then good, warning and danger. Check that text reads on its ground: 4.5 to 1, or 3 to 1 from 24 px.
- **Letters:** five or six sizes, each with its line height. If two sizes are hard to tell apart, remove one.
- **Space:** one progression, such as 4, 8, 12, 16, 24, 40, 64.
- **Corners and shadows:** two of each are usually enough.

If the product has a dark look, give each color its dark value now. Dark is not inverted: raised surfaces get lighter, bright colors lose some strength.

## Classes

Make a class for what comes back at least three times: button, field, card, row, label. Write it with `update_css_class`, using the variables only. A class holds what it looks like, not where it sits; its place belongs to the layout around it.

Give what can be pressed or typed in all its states: rest, hover, focus, pressed, off, and wrong for a field.

## Prove it

Draw one frame with every piece in use inside a small real screen, in both looks if there are two. Then move the old layers to the variables and classes with `batch_update`, a screen at a time, and compare before and after. Nothing should have moved unless you meant it.

End with what was merged, what was left alone and why.
