# Vue SDK

What an editor made with Vue needs, without a look: the canvas, components, composables, commands and translations. The app is one user of it, and its themes are in `src/theme`. Stories follow `src/AGENTS.md` (Storybook).

## Anatomy of a primitive

- A root and its parts share state through one `createContext(name)` (`packages/vue/src/internal/create-context.ts`): a reader that throws outside the root, a provider, and an optional reader. Do not declare an `InjectionKey` in a primitive.
- States reach a theme as empty `data-*` attributes built with `presenceAttrs()`, and a part that may be a button takes its element attributes from `buttonElement()` (`packages/vue/src/internal/part-attrs.ts`).
- A renderless root over a composable hands its slot `slotModel(controls, stateNames, actionNames)` (`packages/vue/src/internal/slot-model.ts`), which names what is public.
- Interaction with a beginning and an end (an edit, a drag, a selection) is a plain function next to the root, tested without mounting it (`packages/vue/tests/primitives/BindableValue/session.test.ts`, `packages/vue/tests/primitives/NumberField/change.test.ts`).

## Property primitives

- A field that a variable can drive is a `BindableValue` (`packages/vue/src/primitives/BindableValue/`) over a `BindingProvider` (`packages/vue/src/controls/binding-provider/`). The provider finds the variable, changes it, and groups the undo; `NumberField` does typing, dragging and arrow keys, and knows of no variable.
- A primitive gets values and emits events. It never calls `useEditor()`: `PropertyList`, for one, works on any list, and `useEditorPropertyList()` ties it to the selection and to undo.
- Build a row of the panel from `PanelGrid`, `PanelFieldGroup`, `PanelItemRow` and `PropertyItemRow`, and a paint from `FillRoot` and `FillSwatch`.
- Clicking into a bound field, or opening its menu, changes nothing. The variable is let go, or edited, at the first new value.
- Give a component models, props and events. Actions in a slot are for the ones that draw nothing themselves. Reach elements and focus through VueUse.
- Some behavior is easy to lose in a rewrite, so try it by hand: resizing a panel, dragging in a number field while the pointer leaves it, dragging a section, scrolling inside a panel only, and no arrows in number fields.

## Retained panels

To come back fast to a selection, the app keeps the last panel of properties alive behind the current one, in `RetainedPanel`, never more than one. Vue does not stop the effects of components kept that way, so `createRetainedScopePlugin()` pauses them one by one and starts them again; it needs Vue's Options API. Parts below ask whether they are in use through `provideRetainedActivity()`. When a panel is put aside: drop what was being typed before the element leaves the page, or its blur would save it; close menus with `useRetainedPopup()`; and ignore answers that come back late. Closing the document frees the panel.

## Held updates

A panel that is costly to update and answers the same change as the canvas calls `useUpdatesAfterPaint(source)`: everything below it updates once the frame after the change is painted, so the canvas answers first. The app installs `createHeldScopePlugin()`, which pauses each component scope below, and `PropertiesPanel` holds on a new selection. Never hold while a field is being typed in, since its value is committed to the layer the panel shows (`packages/vue/tests/lifecycle/hold.test.ts`).

## Preview islands

- In preview a control is the real component, not a drawing that imitates it. `packages/vue/src/canvas/islands/` takes each top-level layer that contains an instance with a behaviour, writes it as DOM with `@kalka/dom-css` in a shadow root above the canvas, and mounts the Reka UI parts of each behaviour on its layers. The browser and Reka take care of focus, typing and keys.
- An island decides which Reka component goes on a layer, and nothing else. Whether the layer is the control, a part, an item, a trigger, a panel or an input is the answer of `behaviourControls` and `controlRoles` in `@kalka/dom-css`, the same ones code export asks. Vue never works a role out for itself (`packages/dom-css/tests/behaviours/controls.test.ts`).
- `packages/docs/development/behaviours-and-preview.md` explains how a state becomes a page, and how to add a kind of control.
- A control in another state shows its other variant, which Core's `resolvePlayState` draws in a copy of the document. A control keeps its element through the change, and a field its focus, because it is known by the path of its layer (`packages/core/tests/editor/play/states.test.ts`, `tests/e2e/components/behaviours.spec.ts`).

## DOM canvas

- `DomSceneProjector` alone moves artboards between tiers (`packages/vue/src/canvas/dom-scene/tiers.ts`): only those on screen or near it have a live iframe; pictured, far and dormant ones draw a snapshot or the small thumbnail every artboard keeps, a placeholder only until it has one. At most 16 are live at once (`LIVE_IFRAMES` in `slots.ts`). Never assume an artboard has a live document: wake one through `retain`, `whenLive` or `withLiveArtboard`, and leave layout of sleeping artboards to the offscreen engine (`tests/e2e/canvas/artboard-tiers.spec.ts`).
- A far or dormant artboard's stand-in is `display: none`, its pixels kept, and an artboard's fonts are `FontFace`s built from a shared blob URL, never from bytes: every element left in the page is a layer the browser sorts on each frame, and a face built from bytes is copied and decoded per iframe (`ArtboardSlot.applyReach`, `addArtboardFont` in `frame.ts`, `tests/e2e/canvas/artboard-tiers.spec.ts`).
- An artboard with a display list (`ThumbnailCache.lists`, a `DisplayListSource`) draws every picture of itself from it, off the page's thread, at any zoom up to `LIST_PICTURE_MAX_PIXELS`, and is drawn again from it during a zoom instead of waking; one whose list names something unsupported, or cannot be drawn, keeps the page's snapshots, which stand in on screen only where they are as sharp as it. The canvas asks for a list once per content (`slot.listed`), before snapshots and kept thumbnails (`packages/vue/tests/canvas/dom-scene/picture-jobs.test.ts`).

## Commands, menus, i18n

- A command, its shortcut and its place in the menus are declared in `packages/vue/src/editor/commands/registry.ts`. Write a shortcut as `MOD+D`: it is turned into the signs of the system when shown, and never appears in a translation.
- What the menu of the canvas holds is in `packages/vue/src/editor/menu-model/canvas.ts`, and the app's `CanvasMenu.vue` shows it.
- Listen to the editor with `useEditorEvent(event, handler)` (`packages/vue/src/editor/events/use.ts`), which stops with the component.
- Messages are in one file per subject under `packages/vue/src/i18n/messages/`, and the languages have the same files. Put a message with its subject, not in a file for buttons, and read it with the composable of that subject. `bun run check:i18n` compares the languages, the placeholders, and the translations known to be missing; when you add one of those, take it off the list.
- No middle dot (`·`) in a label or a message: a comma joins two facts, a colon gives a value to a name.

## Documentation

The reference of the SDK is built from the sources: what a prop, an event or a slot does is the comment next to it (`packages/docs/AGENTS.md`). An example used by a story and by the documentation is a component in `packages/vue/src/primitives/<Primitive>/examples/`, and both import it. The documentation cannot show the story itself: Storybook needs a browser when it loads, and the site is drawn without one.
