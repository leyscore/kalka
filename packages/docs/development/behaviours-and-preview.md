---
title: Behaviours and Preview
description: How a component becomes a working control, how Preview runs it, and how to add a kind of control.
---

# Behaviours and Preview

A designer draws a switch as two pictures, one on and one off. A behaviour is what tells Kalka that they are a switch. Preview can then flip it, and exported code can use a real one. Nothing new is drawn for this: the behaviour only says which property of the component is the value, and which slot is the thumb.

The controls follow [Reka UI](https://reka-ui.com), the library that Preview and generated Vue code run them with. There are buttons, text and number fields, toggles, switches, checkboxes, radios, sliders, progress bars, tabs, collapsibles and accordions, and groups of the kinds that go in groups.

## What a behaviour holds

`packages/scene-graph/src/behaviours` is the model. `kinds.ts` has a contract for each control, made of the values it has and the parts it is built from.

A value is one of four types, and each finds its place in the design differently:

| Type      | Where it comes from                                                                       |
| --------- | ----------------------------------------------------------------------------------------- |
| On or off | A variant property, with the name of its value for each, or a true and false property     |
| Text      | A text property                                                                           |
| Number    | The behaviour itself, with a smallest, a largest and a step: Figma has no number property |
| Choice    | Which layer of a slot is the active one, such as a tab                                    |

A part is always a slot, never a layer found by its name, so renaming a layer breaks nothing. On top of these, one variant property can hold the looks at rest, under the pointer, pressed, focused and disabled.

The behaviour is saved with the component, as plugin data. It follows it into a library, and counts as a change to publish. `missingBindings` lists what keeps one from working, such as a property that was deleted.

## Ways to set one

| From                                            | Code                                                       |
| ----------------------------------------------- | ---------------------------------------------------------- |
| The Behaviour section of the properties panel   | `src/components/properties/component-properties/behaviour` |
| A script, with `kalka.setBehaviour`             | `packages/core/src/kalka-api`                              |
| An agent, with `set_behaviour`                  | `packages/core/src/tools/create`                           |
| Design JSX, with elements such as `Switch.Root` | `packages/design-jsx/src/behaviours`                       |

The panel picks properties from a list. The others name them, and `behaviourFromSpec` turns the names into ids, or fails with the names that the component does have.

## Preview

In Preview, each artboard that holds a control is covered by an island: the same artboard, but working. It sits exactly over the canvas, in a shadow root, so its styles and the app's do not mix.

What you do in an island goes round this circle:

1. **You act.** The control is a Reka UI component, so clicks, keys and focus are handled as on a real page. The island notes the new state: on, typed text, the open tab, whether the pointer is over it.
2. **The design answers.** `resolvePlayState` copies the artboard, and in the copy puts each instance in the variant and the properties of its state. The document itself never changes.
3. **The copy is drawn**, by the code that also exports HTML. What works in one works in the other.
4. **Layers get their jobs.** `controlRoles`, in `packages/dom-css`, says which layer is the root of a control, which is a part, and which holds the text. `parts.ts`, in `packages/vue/src/canvas/islands`, puts the matching Reka component around it, and the layer you drew stays the element on the page.

Switching variant gives the layers inside an instance new ids. Islands therefore know a layer by its path of names, which stays the same. Without that, a text field would lose the focus at the first letter.

## Exported code

`packages/dom-css/src/behaviours/states` turns the variants of a component into one piece of markup with rules. The variant at rest gives the base. Every other one gives only what differs, under the condition that brings it: the attributes that the control sets, such as `data-state`, or `:hover`, `:active` and `:focus-visible`. A layer that some variants lack is there and hidden. The rules come out as CSS or as Tailwind classes.

A site export, such as Astro, works on whole screens instead: `packages/core/src/io/formats/site/live.ts` draws each screen again with its controls in every state, with the same `resolvePlayState`, and `packages/dom-css/src/export/live` makes rules of what differs. No framework runs those controls, only a small script that the site takes along.

## Adding a control

1. Give it a contract in `kinds.ts`. From there the compiler points out most of what is missing.
2. Say how it runs, in `packages/vue/src/canvas/islands/parts.ts`.
3. Name its elements for JSX, in `REKA_PARTS`.
4. Say how each framework writes it, in `packages/dom-css/src/export/components/kinds.ts`.
5. Have it work in an exported site: its HTML in `packages/dom-css/src/export/live/wire.ts`, and what a click does in `script.ts`.
6. Name and describe it in `labels.ts`, and translate that.
7. Test the contract in the scene graph, the JSX in `packages/core/tests/design-jsx/behaviours.test.ts`, and the control itself in `tests/e2e/components/behaviours.spec.ts`.
