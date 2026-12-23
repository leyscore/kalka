export {}

// The published files load on their own and hold a document.
const { SceneGraph } = await import('../dist/index.js')
const document = new SceneGraph()
const [page] = document.getPages()
const { id } = document.createNode('ELLIPSE', page.id, { name: 'Dot' })
const [layer] = document.getChildren(page.id)
if (layer?.id !== id || layer.name !== 'Dot') throw new Error('The built package lost a layer')
