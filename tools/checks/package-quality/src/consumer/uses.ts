/** What each package is for, in the few lines a new user would write first. */
const PROJECTS = [
  `import { guidToString } from '@kalka/kiwi/fig/guid'
   assert.equal(guidToString({ sessionID: 1, localID: 2 }), '1:2')`,

  `import { buildFigKiwi, parseFigKiwiChunks } from '@kalka/kiwi/fig/container'
   const file = buildFigKiwi(Uint8Array.of(1), Uint8Array.of(2))
   assert.equal(parseFigKiwiChunks(file)?.length, 2)`,

  `import * as fig from '@kalka/fig'
   assert.equal(fig.FIG_PACKAGE_STATUS, 'document-reader')
   for (const name of ['effectiveFigmaRawNodeFields', 'parseFigBuffer', 'writeFigArchive'])
     assert.equal(typeof fig[name], 'function', name)
   const file = { schemaDeflated: Uint8Array.of(1), dataRaw: Uint8Array.of(2) }
   assert.equal(fig.readFigContainer(fig.writeFigContainer(file)).dataRaw[0], 2)`,

  `import { convertLineHeight, sceneNodeToKiwi } from '@kalka/fig/node-change'
   assert.equal(convertLineHeight({ value: 120, units: 'PERCENT' }, 20), 24)
   assert.equal(typeof sceneNodeToKiwi, 'function')`,

  `import { interpretInstance, materializeInstance } from '@kalka/fig/instance-overrides'
   assert.equal(typeof interpretInstance, 'function')
   assert.equal(typeof materializeInstance, 'function')`,

  `import { SceneGraph } from '@kalka/scene-graph'
   assert.equal(new SceneGraph().getPages().length, 1)`,

  `import { parsePenFile } from '@kalka/pen'
   const frame = { id: 'frame', type: 'frame', width: 100, height: 50 }
   const graph = parsePenFile(JSON.stringify({ version: '1', children: [frame] }))
   assert.equal(graph.getPages()[0].childIds.length, 1)`,

  `import { jsx } from '@kalka/emit'
   const card = jsx.element('Card', [jsx.attribute('wide', null)], [], 0)
   assert.equal(jsx.printJSX(card), '<Card wide />')`,

  `import { Frame, JSX_REFERENCE, Text } from '@kalka/design-jsx'
   const card = Frame({ w: 100, children: [Text({ children: 'Kalka' })] })
   assert.equal(card.type, 'frame')
   assert.equal(card.children.length, 1)
   assert.match(JSX_REFERENCE, /Frame/)`,

  `import { Frame, Text } from '@kalka/design-jsx'
   import { jsx } from '@kalka/design-jsx/jsx-runtime'
   const card = jsx(Frame, { w: 100, children: jsx(Text, { children: 'Kalka' }) })
   assert.equal(card.type, 'frame')
   assert.equal(card.children[0]?.type, 'text')`,

  `import { htmlToSceneGraph } from '@kalka/dom-css'
   const cssText = '.card { width: 320px; }'
   const graph = await htmlToSceneGraph('<div class=card>Kalka</div>', { cssText })
   assert.equal(graph.getPages()[0].width, 320)`,

  `import * as browser from '@kalka/dom-css/browser'
   for (const name of [
     'browserHTMLToDesignDocument',
     'browserHTMLToSceneGraph',
     'browserTailwindJSXToSceneGraph'
   ]) assert.equal(typeof browser[name], 'function', name)`,

  `import { jsx, jsxToDesignDocument } from '@kalka/dom-css/jsx-runtime'
   const section = { class: 'card', style: { width: '120px' }, children: 'Kalka' }
   const [node] = (await jsxToDesignDocument(jsx('section', section))).children
   assert.equal(node?.type, 'element')
   assert.equal(node.inlineStyle?.width, '120px')`,

  `import { SceneGraph } from '@kalka/scene-graph'
   import { FigmaAPI } from '@kalka/core/figma-api'
   import { matchByXPath, queryByXPath } from '@kalka/core/xpath'
   const graph = new SceneGraph()
   new FigmaAPI(graph).createRectangle()
   const found = await queryByXPath(graph, '//RECTANGLE')
   assert.equal(found.length, 1)
   assert.ok(await matchByXPath(graph, '@width > 0', found[0]))`
]

/** Modules that use the installed packages, and throw when one does not do its job. */
export const USES = PROJECTS.map((code) => `import assert from 'node:assert/strict'\n${code}`)
