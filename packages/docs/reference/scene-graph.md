---
title: Scene Graph
description: How Kalka holds a document in memory, and how to read it, change it and hear of its changes.
---

# Scene Graph

A document in memory is a `SceneGraph`, from `@kalka/scene-graph`. The editor, the command line, the file formats and the tools of agents all work on it. It knows nothing of the screen: what is selected, where the view is and what the pointer is over belong to the editor.

```ts
import { SceneGraph } from '@kalka/scene-graph'

const graph = new SceneGraph()
const [page] = graph.getPages()

const card = graph.createNode('FRAME', page.id, { name: 'Card', width: 320, height: 200 })
graph.createNode('TEXT', card.id, { text: 'Hello' })

graph.updateNode(card.id, { cornerRadius: 16 })
graph.getChildren(card.id).map((layer) => layer.text) // ['Hello']
```

## Layers

Everything in the tree is a `SceneNode`: the root, the pages under it, and the layers in each page. All of them sit in one map by id, and point at each other with `parentId` and `childIds`, first child at the back. Every layer has every field, whatever its type; those a type has no use for keep their default.

An id is two numbers, such as `0:12`: one for the session that made it, one that counts. It holds within one document, and copies of a layer get new ones.

| Type                             | What it is                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `CANVAS`                         | A page                                                                                                |
| `SECTION`                        | A titled area that groups artboards on a page                                                         |
| `FRAME`                          | A box that holds layers. Directly on a page, it is an artboard, and is drawn as a web page of its own |
| `GROUP`                          | Layers that move together, as large as what they hold                                                 |
| `COMPONENT`                      | A main component                                                                                      |
| `COMPONENT_SET`                  | The variants of one component                                                                         |
| `INSTANCE`                       | A copy that follows its component                                                                     |
| `TEXT`                           | A text, with styles of its own on any run of characters                                               |
| `RECTANGLE`, `ROUNDED_RECTANGLE` | A rectangle. Files may use either, and both have corner radii                                         |
| `ELLIPSE`                        | An ellipse, a ring or a slice of one                                                                  |
| `POLYGON`, `STAR`                | A shape by its number of points                                                                       |
| `LINE`                           | A line, with or without arrowheads                                                                    |
| `VECTOR`                         | Free paths, as points joined by segments                                                              |
| `BOOLEAN_OPERATION`              | Shapes united, subtracted, intersected or excluded, and still editable                                |
| `CONNECTOR`, `SHAPE_WITH_TEXT`   | FigJam's, read from files. No tool draws them                                                         |

What a text and an artboard look like comes from fields and CSS that stand for each other: see [Layers and CSS](./dom-css-mapping).

## Reading

| To get                  | Call                                                                      |
| ----------------------- | ------------------------------------------------------------------------- |
| One layer               | `getNode(id)`, or `hasNode(id)` to know whether it is there               |
| The layers in another   | `getChildren(id)`, or `flattenTree(id)` for all the way down, with depths |
| The pages               | `getPages()`, or `getPages(true)` with those Figma hides                  |
| Layers of a type        | `nodesOfType('TEXT', 'INSTANCE')`                                         |
| Layers that use a field | `nodesSetting('shader')`                                                  |
| A layer around this one | `closest(id, match)`, and `isDescendant(id, ancestorId)`                  |
| Where it is on the page | `getAbsolutePosition(id)` and `getAbsoluteBounds(id)`                     |

The layers you get are for reading. Prefer `nodesOfType` and `nodesSetting` to a filter over every layer: a large document keeps layers that nobody touches packed in memory, and these two answer without unpacking them.

## Changing

Never assign to a layer. Ask the graph, which keeps the CSS of the layer in step, forgets what it had worked out from the old values, and tells whoever listens. In the tests, a layer changed any other way throws.

| To                                            | Call                                                  |
| --------------------------------------------- | ----------------------------------------------------- |
| Add a layer or a page                         | `createNode(type, parentId, fields)`, `addPage(name)` |
| Change fields                                 | `updateNode(id, fields)`                              |
| Move it to another parent, drawn where it was | `reparentNode(id, parentId)`                          |
| Put it at a place among others                | `reorderChild(id, parentId, index)`                   |
| Copy it with all it holds                     | `cloneTree(id, parentId, fields)`                     |
| Delete it with all it holds                   | `deleteNode(id)`                                      |
| Show a change while a gesture lasts           | `updateNodePreview(id, fields)`                       |

Give new lists and objects rather than changing the ones a layer has: `updateNode(id, { fills: [...layer.fills, fill] })`.

The graph has no undo. In the editor, each action records how to go back in an `UndoManager`, from `@kalka/scene-graph/undo`. Changes made in one batch are one step.

## Listening

`onNodeEvents` takes a function by event and returns the one that stops listening.

```ts
const stop = graph.onNodeEvents({
  updated: (id, changes) => console.log(id, Object.keys(changes)),
  deleted: (id) => console.log('gone', id)
})
```

| Event                     | When                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------- |
| `created`, `deleted`      | A layer comes or goes. Deleting a frame says so for each layer in it               |
| `loaded`                  | Many layers came in at once from a file. Without this one, `created` hears of each |
| `updated`                 | Fields changed, with the new and the previous values                               |
| `previewUpdated`          | The same, while a gesture lasts                                                    |
| `reparented`, `reordered` | A layer changed parent, or place                                                   |
| `styleGaveWay`            | CSS that was kept as written was replaced by fields set after it                   |
| `fontsChanged`            | The document gained or lost a font of its own                                      |

Events come at once, during the change. Inside `withBufferedEvents(action)` they wait until `action` succeeds, and none comes if it throws.

## What else a document holds

- `images`: pictures by the hash of their bytes, which image fills point at.
- `fonts`: font files the document carries with it.
- `variables` and `variableCollections`: made with `createCollection`, `createMode` and `createVariable`. A layer follows a variable by `boundVariables`, and picks the mode of a collection by `variableModes`, for itself and what it holds.
- `enabledLibraries`: the component libraries in use, each at the version chosen.
- The root layer also holds the document's CSS classes, comments, reviews and what its agents should know.

## Instances

An instance has layers of its own, copies of its component's, and each remembers which one it copies in `componentId`. What someone changed on the instance is recorded as an override, by layer and by field. When the component changes, the fields without an override follow. `@kalka/scene-graph/instances` has the functions for this; the editor calls them after every edit of a component.
