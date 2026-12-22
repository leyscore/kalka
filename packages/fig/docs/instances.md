# Instances

An instance has no layers in the file. It has the GUID of its component and a list of what it
changes. Showing it means reading the component's records again, changed on the way.

## Two kinds of change

**Choices** decide which layers there are: a swap to another component, or values for a
component's properties. They have to be known before the layers are read, so they travel down with
the read, one step of their path at a time (`choices.ts`, `component-choice.ts`).

**Claims** are values for layers that are there: a color, a text, a padding. They are put on once
all the layers of an instance are read (`occurrence/claims.ts`).

The order settles every conflict:

1. the component's own values;
2. what the instances around the layer change, from the nearest to the outermost;
3. within one instance, property values, then claims;
4. the sizes and outlines Figma saved for the instance.

A later step wins, one field at a time. Say a card holds a badge. The card's component sets the
badge's text to "New" and its opacity to 40%, and an instance of the card gives the badge's text
property the value "Sale". The badge says "Sale" and is still at 40%.

Claims are applied by the instance that makes them, before the instances around it scale them.
That is what puts a length in the units of its author, see [scale](#scale).

## Paths

A change names its layer by the GUIDs that lead to it. Each step is searched in one component:
frames and groups on the way are not named, a nested instance always is.

```text
Card ─ row ─ Badge (instance) ─ label       [Badge, label]
```

`[label]` alone finds nothing here: a step never looks inside a nested instance. A step may also
be the layer's `overrideKey`, which it keeps when it is copied or published. Files mix both.

A name or a position never stands in for a GUID. When a swap has put an icon where a label was,
the text claimed for the label has nowhere to go, even when the new component has a text too.

## Paths that lead nowhere

Figma does not clean up after a deletion, so files hold changes for layers that are gone:

| What is found                                      | What happens                     |
| -------------------------------------------------- | -------------------------------- |
| the layer existed in the component a swap replaced | dropped, it is only out of date  |
| no such layer                                      | reported                         |
| the component of an instance is gone               | reported, the instance is empty  |
| the frame that filled a slot is gone               | reported, the slot shows its own |
| two layers answer to the step                      | error                            |

To report means to call the matching function of `InterpretInstanceOptions`. Without one the read
throws, which suits tools and tests. The app passes `readerSessionOptions`, and lists what was
left out in `readerDiagnostics(graph)`. Two matches always throw: the path was read wrong, and
guessing would put the change on the wrong layer.

A component may also end up showing itself, through a swap. `trail.ts` finds the loop, and the
instance that closes it is left out.

## Names

Every record has a name, so a name alone does not say that someone chose it. An instance was
renamed when it claims its own name; otherwise it follows its component, or the component set for
a variant (`saved-name-provenance.test.ts`).

## Scale

An instance can be scaled as a whole (`uniformScaleFactor`), and instances in it multiply. Three
rules keep lengths right:

- An instance's own `size` is what it measures, scale included. A `size` it claims for a layer is
  in its component's units.
- A variable keeps its own unit. What a layer multiplies it by is noted per field in
  `variableBindingScales`, and never worked out from the current size.
- A binding is in the units of whoever made it.

Take a token of 20 bound to a padding in a component, shown at 0.5 in a card itself at 0.5: the
padding is 20 × 0.5 × 0.5 = 5. Bind the same padding from the card's instance to a token of 12,
and only the card's scale counts: 12 × 0.5 = 6. Opacity is a percentage and rotation an angle, so
neither scales.

A binding may be a formula. Those that multiply one variable by constants are read, in the
units of the record that has them; so are the two that only convert the variable, to text or to
visibility. Any other is refused by `linearVariableExpression` rather than read as something near
it.

## In the graph

An instance keeps, for each of its layers, the component layer it follows, and its claims in
`instanceOverrides`. Two instances around one layer each have their own answer, as each follows
another component. That is what later edits of a component go by: a field is taken over unless an
instance on the way claims it.

Which record field sets which layer field is in one table, `fields.ts`, for reading and saving
alike. A field missing there is neither read as a claim nor written as one.
