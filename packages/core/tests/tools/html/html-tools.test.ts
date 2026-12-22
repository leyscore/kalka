import { describe, expect, it } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { paintOf, pictureOf } from '#core-tests/helpers/sketch'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { findCSSClass, SceneGraph } from '@kalka/scene-graph'
import { computeImageHash } from '@kalka/scene-graph/images'

import { resolveHTMLImageReferences, type HTMLImageReference } from '#core/tools/html/images'

interface HTMLWithImages {
  html: string
  images: HTMLImageReference[]
}

function setup() {
  const graph = new SceneGraph()
  return { graph, figma: new FigmaAPI(graph) }
}

function tool(name: string) {
  return expectDefined(
    ALL_TOOLS.find((candidate) => candidate.name === name),
    `tool ${name}`
  )
}

describe('HTML tools', () => {
  it('write_html adds the HTML as layers into a frame, auto layout from flex', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    const frame = graph.createNode('FRAME', page, { name: 'Desktop', width: 1440, height: 900 })
    const result = (await tool('write_html').execute(figma, {
      parent_id: frame.id,
      html: '<section style="display:flex;gap:16px;padding:24px"><h1 style="font-size:40px">Ship faster</h1><a style="padding:8px 16px;background:#2F5BEA;color:white">Start</a></section><script>steal()</script>'
    })) as { layers: { id: string; type: string }[] }
    expect(result.layers).toHaveLength(1)
    const section = expectDefined(graph.getNode(result.layers[0].id), 'section')
    expect(section.parentId).toBe(frame.id)
    expect(section.layoutMode).toBe('HORIZONTAL')
    expect(section.itemSpacing).toBe(16)
    const texts = [...graph.getAllNodes()]
      .filter((node) => node.type === 'TEXT')
      .map((node) => node.text)
    expect(texts).toContain('Ship faster')
    expect(texts.join(' ')).not.toContain('steal')
  })

  it('write_html puts several elements written onto a page in one frame laid out like a body', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    const result = (await tool('write_html').execute(figma, {
      x: 40,
      y: 60,
      html: '<style>body{background:#eeeeee}.hero{padding:40px}</style><nav>Halden</nav><section class="hero"><h1>Slow coffee</h1></section><section class="hero"><h2>Visit</h2></section>'
    })) as { layers: { id: string; name: string }[] }
    expect(result.layers).toHaveLength(1)
    const frame = expectDefined(graph.getNode(result.layers[0].id), 'page frame')
    expect(frame).toMatchObject({ name: 'Page', parentId: page, x: 40, y: 60 })
    expect(frame.childIds).toHaveLength(3)
    expect(frame.fills[0]).toMatchObject({ type: 'SOLID' })
  })

  it('write_html keeps a class name two pages use apart, and each page beside the last', async () => {
    const { graph, figma } = setup()
    const named = (name: string) =>
      expectDefined(
        [...graph.getAllNodes()].find((node) => node.name === name),
        name
      )
    const write = async (html: string, replaced?: string) => {
      const replace_id = replaced && named(replaced).id
      const result = (await tool('write_html').execute(figma, { html, replace_id })) as {
        layers: { id: string }[]
      }
      return expectDefined(graph.getNode(result.layers[0].id), 'written layer')
    }
    await write(
      '<style>.track{width:800px;height:20px;padding:30px;background:#f00}</style><div style="width:900px;height:100px"><div class="track"></div></div>'
    )
    const second = await write(
      '<div style="width:300px;height:200px"><div id="First" style="height:100px"></div><div id="Second" style="height:100px"></div></div>'
    )
    await write(
      '<style>.track, .row{height:40px}</style><div><div id="A" class="track"></div></div>',
      'First'
    )
    await write('<div><div id="B" class="track"></div></div>', 'Second')
    expect(second).toMatchObject({ x: 1000, y: 0 })
    for (const name of ['A', 'B'])
      expect(named(name)).toMatchObject({ height: 40, paddingLeft: 0, fills: [] })
  })

  it('write_html names layers with data-kalka-name', async () => {
    const { graph, figma } = setup()
    const result = (await tool('write_html').execute(figma, {
      html: '<div data-kalka-name="Player" class="bar"><p data-kalka-name="Track title">Glass Tide</p><svg data-kalka-name="Play icon" viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg><div class="meter"></div></div>'
    })) as { layers: { id: string; name: string }[] }
    expect(result.layers[0].name).toBe('Player')
    expect(graph.getChildren(result.layers[0].id).map((layer) => layer.name)).toEqual([
      'Track title',
      'Play icon',
      'meter'
    ])
  })

  it('write_html fills an empty placeholder by name, and never a layer that holds something', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    const earlier = graph.createNode('FRAME', page, { name: 'Hero' })
    graph.createNode('TEXT', earlier.id, { text: 'Kept' })
    const written = (await tool('write_html').execute(figma, {
      html: '<div data-kalka-name="Home"><div data-kalka-name="Hero" style="height:300px"></div><div data-kalka-name="Footer" style="height:80px"></div></div>'
    })) as { layers: { id: string }[] }
    await tool('write_html').execute(figma, {
      replace_id: 'Hero',
      html: '<section data-kalka-name="Hero"><h1>Signal</h1></section>'
    })
    const [home] = written.layers
    const [hero, footer] = graph.getChildren(home.id)
    expect(hero).toMatchObject({ name: 'Hero', htmlTag: 'section' })
    expect(footer.name).toBe('Footer')
    expect(graph.getNode(earlier.id)?.childIds).toHaveLength(1)
    // Both layers named Hero hold something now: only an id may replace them.
    expect(
      tool('write_html').execute(figma, { replace_id: 'Hero', html: '<p>Again</p>' })
    ).rejects.toThrow('no empty layer has that name')
  })

  it('write_html says once what CSS its classes do not hold, naming only the properties', async () => {
    const { figma } = setup()
    const result = await tool('write_html').execute(figma, {
      html: '<style>.card { width: 120px; position: relative; padding: 8px }</style><div class="card">A</div>'
    })
    expect(result).toMatchObject({
      class_css_not_kept: { properties: { card: ['width', 'position'] } }
    })
  })

  it('get_screenshot comes with the lint and the layers, so a fix needs no other read', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    const frame = graph.createNode('FRAME', page, { name: 'Home', width: 400, height: 300 })
    const label = graph.createNode('TEXT', frame.id, {
      name: 'Label',
      text: 'Hi',
      fontSize: 6,
      width: 20,
      height: 10
    })
    figma.exportImage = async () => new Uint8Array([1])
    const shot = (await tool('get_screenshot').execute(figma, { id: frame.id })) as {
      base64: string
      issues: string[]
      layers: string[]
    }
    expect(shot.base64).toBe('AQ==')
    expect(shot.layers).toEqual([`${frame.id} Home 400x300`, ` ${label.id} Label 20x10`])
    expect(shot.issues.some((issue) => issue.startsWith(`${label.id} Label: `))).toBe(true)
  })

  it('write_html keeps several elements written into a frame as its children', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    const parent = graph.createNode('FRAME', page, { name: 'Desktop', width: 1440, height: 900 })
    const result = (await tool('write_html').execute(figma, {
      parent_id: parent.id,
      html: '<header>Top</header><footer>Bottom</footer>'
    })) as { layers: { id: string }[] }
    expect(result.layers).toHaveLength(2)
    expect(graph.getNode(parent.id)?.childIds).toEqual(result.layers.map((layer) => layer.id))
  })

  it('write_html keeps the inline CSS no field holds', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    const result = (await tool('write_html').execute(figma, {
      parent_id: page,
      html: '<div style="display:flex;gap:12px;padding:1.5rem;transition:opacity 200ms;cursor:pointer"><span>One</span></div>'
    })) as { layers: { id: string }[] }
    const row = expectDefined(graph.getNode(result.layers[0].id), 'row')
    expect(row.layoutMode).toBe('HORIZONTAL')
    expect(row.itemSpacing).toBe(12)
    expect(row.style).toMatchObject({
      padding: '1.5rem',
      transition: 'opacity 200ms',
      cursor: 'pointer'
    })
    expect(row.style.display).toBeUndefined()
    expect(row.style.gap).toBeUndefined()
  })

  it('update_styles changes only the given properties', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    const card = graph.createNode('FRAME', page, {
      width: 200,
      height: 100,
      opacity: 0.5,
      fills: [paintOf({ r: 1, g: 1, b: 1, a: 1 })]
    })
    const result = (await tool('update_styles').execute(figma, {
      id: card.id,
      styles: { 'border-radius': '16px', padding: '24px' }
    })) as { changed: string[] }
    const updated = expectDefined(graph.getNode(card.id), 'card')
    expect(updated.cornerRadius).toBe(16)
    expect(updated.paddingLeft).toBe(24)
    expect(updated.opacity).toBe(0.5)
    expect(updated.fills).toHaveLength(1)
    expect(result.changed).toContain('cornerRadius')
  })

  it('update_styles keeps the CSS no field holds, and get_html gives it back', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    const card = graph.createNode('FRAME', page, {
      name: 'Card',
      width: 200,
      height: 100,
      layoutMode: 'VERTICAL'
    })
    await tool('update_styles').execute(figma, {
      id: card.id,
      styles: {
        width: '50%',
        padding: '1.5rem',
        transition: 'opacity 200ms',
        cursor: 'pointer',
        opacity: '0.8'
      }
    })
    const updated = expectDefined(graph.getNode(card.id), 'card')
    expect(updated.opacity).toBe(0.8)
    expect(updated.paddingTop).toBe(24)
    expect(updated.style).toEqual({
      width: '50%',
      padding: '1.5rem',
      transition: 'opacity 200ms',
      cursor: 'pointer'
    })
    const { html } = (await tool('get_html').execute(figma, { id: card.id })) as { html: string }
    for (const declaration of ['width: 50%', 'padding: 1.5rem', 'transition: opacity 200ms'])
      expect(html).toContain(declaration)

    // A later declaration for the same family replaces the one written as is.
    await tool('update_styles').execute(figma, { id: card.id, styles: { padding: '8px' } })
    expect(updated.paddingTop).toBe(8)
    expect(updated.style.padding).toBeUndefined()
    expect(updated.style.cursor).toBe('pointer')
  })

  it('get_html returns the layer as HTML with CSS', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    const card = graph.createNode('FRAME', page, { name: 'Card', width: 200, height: 100 })
    graph.createNode('TEXT', card.id, { text: 'Hello Kalka' })
    const result = (await tool('get_html').execute(figma, { id: card.id })) as { html: string }
    expect(result.html).toContain('Hello Kalka')
    expect(result.html).toContain('<')
  })

  it('get_html names images instead of embedding them, and write_html takes the names back', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    // A PNG header of 3 × 2 pixels, which is all the export reads.
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0,
      3, 0, 0, 0, 2
    ])
    const hash = computeImageHash(png)
    graph.images.set(hash, png)
    const photo = graph.createNode('RECTANGLE', page, {
      name: 'Photo',
      width: 30,
      height: 20,
      fills: [pictureOf(hash)]
    })

    const result = (await tool('get_html').execute(figma, { id: photo.id })) as HTMLWithImages
    expect(result.html).not.toContain('data:image/')
    expect(result.html).toContain(`src="kalka-image:${hash}"`)
    expect(result.images).toEqual([
      { src: `kalka-image:${hash}`, mimeType: 'image/png', width: 3, height: 2, byteLength: 24 }
    ])

    const written = (await tool('write_html').execute(figma, {
      parent_id: page,
      html: result.html
    })) as { layers: { id: string }[] }
    const copy = expectDefined(graph.getNode(written.layers[0].id), 'copy')
    expect(copy.fills[0]).toMatchObject({ type: 'IMAGE', imageHash: hash })
  })

  it('get_html names the picture inside a faded background, and the name reads back', async () => {
    const { graph, figma } = setup()
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0xfb])
    const hash = computeImageHash(png)
    graph.images.set(hash, png)
    const card = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 30,
      height: 20,
      fills: [
        { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true },
        { ...pictureOf(hash), opacity: 0.5 }
      ]
    })

    const result = (await tool('get_html').execute(figma, { id: card.id })) as HTMLWithImages
    expect(result.html).toContain(`kalka-image%3A${hash}`)
    expect(result.html).not.toContain('base64')
    expect(result.images).toMatchObject([{ src: `kalka-image:${hash}`, byteLength: 7 }])
    const whole = resolveHTMLImageReferences(graph, result.html)
    expect(whole).toContain('data%3Aimage%2Fpng%3Bbase64%2C')
    expect(whole).not.toContain('kalka-image')
  })

  it('write_html keeps every class of its stylesheet, and later HTML naming one is styled by it', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    await tool('write_html').execute(figma, {
      parent_id: page,
      html: '<style>.card { background-color: #F4EFE6; padding: 16px; } .title { font-size: 40px; color: #3F2D10; }</style><div id="shell"></div>'
    })
    expect(findCSSClass(graph, 'card')?.kind).toBe('box')
    expect(findCSSClass(graph, 'title')?.kind).toBe('text')

    const result = (await tool('write_html').execute(figma, {
      parent_id: page,
      html: '<div class="card"><h2 class="title">Later</h2></div>'
    })) as { layers: { id: string }[] }
    const card = expectDefined(graph.getNode(result.layers[0].id), 'card')
    expect(card.paddingTop).toBe(16)
    const heading = expectDefined(
      [...graph.getAllNodes()].find((node) => node.type === 'TEXT' && node.text === 'Later'),
      'heading'
    )
    expect(heading.fontSize).toBe(40)
  })

  it('write_html decodes HTML whose tags all arrived escaped, and says so', async () => {
    const { graph, figma } = setup()
    const result = (await tool('write_html').execute(figma, {
      parent_id: graph.getPages()[0].id,
      html: '&lt;div style="padding: 8px"&gt;&lt;p&gt;Fish &amp;amp; chips&lt;/p&gt;&lt;/div&gt;'
    })) as { layers: { id: string }[]; note?: string }
    expect(result.note).toBeDefined()
    const texts = [...graph.getAllNodes()].filter((node) => node.type === 'TEXT')
    expect(texts.map((node) => node.text)).toEqual(['Fish & chips'])
  })

  it('edit_html changes one exact match in a layer and refuses an ambiguous one', async () => {
    const { graph, figma } = setup()
    const written = (await tool('write_html').execute(figma, {
      parent_id: graph.getPages()[0].id,
      html: '<div style="display: flex; gap: 8px"><p>Buy now</p><p>Learn more</p><p>Learn more</p></div>'
    })) as { layers: { id: string }[] }
    const id = written.layers[0].id

    expect(
      await tool('edit_html').execute(figma, { id, find: 'Learn more', replace: 'Read' })
    ).toMatchObject({
      error: expect.stringContaining('2 times')
    })
    expect(
      await tool('edit_html').execute(figma, { id, find: 'Sold out', replace: 'x' })
    ).toMatchObject({
      error: expect.stringContaining('get_html')
    })

    const edited = (await tool('edit_html').execute(figma, {
      id,
      find: 'Buy now',
      replace: 'Order today'
    })) as { layers: { id: string }[] }
    const row = expectDefined(graph.getNode(edited.layers[0].id), 'row')
    expect(row.layoutMode).toBe('HORIZONTAL')
    // The page's own code is edited, so the layer is still the one it was.
    expect(row.id).toBe(id)
    const texts = [...graph.getAllNodes()]
      .filter((node) => node.type === 'TEXT')
      .map((node) => node.text)
    expect(texts).toEqual(['Order today', 'Learn more', 'Learn more'])
  })

  it('write_html composes with components: a kalka-instance tag is an instance of the component', async () => {
    const { graph, figma } = setup()
    const page = graph.getPages()[0].id
    const button = (await tool('write_html').execute(figma, {
      parent_id: page,
      html: '<a style="display: flex; padding: 12px 24px; background: #F0B429">Get started</a>'
    })) as { layers: { id: string }[] }
    const component = (await tool('create_component').execute(figma, {
      id: button.layers[0].id
    })) as { id: string }
    graph.updateNode(component.id, { name: 'Button' })

    const section = (await tool('write_html').execute(figma, {
      parent_id: page,
      html: '<section style="display: flex; gap: 16px"><h2>Hero</h2><kalka-instance component="button"></kalka-instance><kalka-instance component="Missing"/></section>'
    })) as { layers: { id: string }[]; missing_components?: string[] }
    const children = graph.getChildren(section.layers[0].id)
    expect(children.map((child) => child.type)).toEqual(['TEXT', 'INSTANCE'])
    expect(children[1].componentId).toBe(component.id)
    expect(section.missing_components).toEqual(['Missing'])

    const placed = (await tool('create_instance').execute(figma, {
      component_id: component.id,
      parent_id: section.layers[0].id,
      insert_index: 0
    })) as { id: string }
    expect(graph.getChildren(section.layers[0].id)[0].id).toBe(placed.id)
  })
})
