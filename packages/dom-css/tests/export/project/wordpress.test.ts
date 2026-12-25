import { describe, expect, test } from 'bun:test'

import { wordpressTheme, type SiteProject } from '#dom-css/export'
import { editorPositions } from '#dom-css/export/project/wordpress/positions'

import { siteOf } from './rebuilt'

type Files = Record<string, string>

function themeOf(site: SiteProject): Files {
  return Object.fromEntries(
    wordpressTheme(site).map(({ path, content }) => [path, String(content)])
  )
}

/** What a file of blocks draws: its patterns and parts put in, without the classes of blocks. */
function drawn(files: Files, path: string): string {
  return files[path]
    .replace(/^<\?php\n\/\*\*[\s\S]*?\*\/\n\?>\n/, '')
    .replaceAll(/<!-- wp:pattern \{"slug":"test\/([\w-]+)"\} \/-->/g, (_, name: string) =>
      drawn(files, `patterns/${name}.php`)
    )
    .replaceAll(/<!-- wp:template-part \{"slug":"([\w-]+)"[^>]*\/-->/g, (_, name: string) =>
      drawn(files, `parts/${name}.html`)
    )
    .replaceAll(/<!-- \/?wp:.*?-->/g, '')
    .replaceAll(/wp-block-[a-z]+ ?/g, '')
    .replaceAll(' class=""', '')
    .trim()
}

/** The names of the blocks in a file, in the order they start. */
const blocksOf = (markup: string) =>
  [...markup.matchAll(/<!-- wp:([\w/-]+)/g)].map(([, name]) => name)

const nav = (here: string) =>
  `<header class="top"><b>Nimbus</b> ${['/', '/plans'].map((to) => `<a href="${to}"${to === here ? ' class="here"' : ''}>${to}</a>`).join(' ')}</header>`
const HOME = `<main class="page"><h1>Weather</h1><p id="lead">For <b>all</b></p><ul><li>One</li><li>Two</li></ul></main>`
const PLANS = '<main class="page"><p>Pick one.</p></main>'

const site = () =>
  siteOf({ index: nav('/') + HOME, plans: nav('/plans') + PLANS }, { css: '.page{color:red}' })

describe('a WordPress theme', () => {
  test('draws a page as it was, from blocks that WordPress has', async () => {
    const files = themeOf(await site())
    expect(drawn(files, 'patterns/page-home.php')).toBe(HOME)
    expect(blocksOf(files['patterns/page-home.php'])).toEqual([
      'group',
      'heading',
      'paragraph',
      'list',
      'list-item',
      'list-item'
    ])
  })

  test('has the header that pages share as a part, around the content of each', async () => {
    const files = themeOf(await site())
    expect(blocksOf(files['templates/page.html'])).toEqual(['template-part', 'post-content'])
    expect(JSON.parse(files['theme.json']).templateParts).toEqual([
      { name: 'header', title: 'Header', area: 'header' }
    ])
    expect(files['patterns/header.php']).toContain(`href="<?php kalka_url( 'plans' ); ?>"`)
  })

  test('says which link leads to the page shown', async () => {
    const files = themeOf(await site())
    const { looks, pages } = JSON.parse(files['site.json'])
    expect(looks).toEqual([
      { class: { home: 'here', plans: null } },
      { class: { home: null, plans: 'here' } }
    ])
    expect(pages.plans).toMatchObject({ slug: 'plans', pattern: 'test/page-plans' })
  })

  test('keeps for the design the classes that WordPress would give its body', async () => {
    const files = themeOf(await site())
    expect(JSON.parse(files['site.json']).classes).toEqual(['page'])
  })
})

/** The blocks of a page with this body, and what they draw. */
async function pageOf(body: string) {
  const files = themeOf(await siteOf({ index: body }))
  const markup = files['patterns/page-home.php']
  return { markup, blocks: blocksOf(markup), html: drawn(files, 'patterns/page-home.php') }
}

describe('the blocks of a page', () => {
  test('are those of the theme for what has a link or styles of its own', async () => {
    const body =
      '<div style="gap: 4px"><a href="#" class="buy">Buy</a><img src="a.png" alt="A cat"></div>'
    const { blocks, html } = await pageOf(body)
    expect(blocks).toEqual(['kalka/box', 'kalka/text', 'kalka/image'])
    expect(html).toBe(body)
  })

  test('leave drawings and fields as HTML, and the words beside them to be written', async () => {
    const body =
      '<button><svg viewBox="0 0 1 1"><path d="M0 0"></path></svg> Send</button><input name="mail">'
    const { blocks, html } = await pageOf(body)
    expect(blocks).toEqual(['kalka/box', 'html', 'kalka/words', 'html'])
    expect(html).toBe(body)
  })

  test('keep a dot drawn beside words, which a field of text would drop', async () => {
    const { blocks } = await pageOf('<p><span class="dot"></span>Online</p>')
    expect(blocks).toEqual(['kalka/box', 'kalka/box', 'kalka/words'])
  })

  test('hold their words without the line breaks of the code, unless those show', async () => {
    const texts = (css: string) =>
      siteOf({ index: '<div class="a" title="A">\n  One\n  <b>two</b>\n</div>' }, { css })
    const plain = themeOf(await texts('.a{color:red}'))['patterns/page-home.php']
    expect(plain).toContain('<div class="a" title="A">One <b>two</b></div>')
    const kept = themeOf(await texts('.a{white-space:pre}'))['patterns/page-home.php']
    expect(kept).toContain('\n  One\n  <b>two</b>\n</div>')
  })

  test('keep what the controls of a page go by, and the theme loads what runs them', async () => {
    const tabs =
      '<div data-control="tabs"><button role="tab" popovertarget="m">One</button><p hidden data-part="content">Two</p></div>'
    const plain = await siteOf({ index: tabs })
    const files = themeOf({ ...plain, script: 'run()' })
    expect(blocksOf(files['patterns/page-home.php'])).toEqual([
      'kalka/box',
      'kalka/text',
      'kalka/text'
    ])
    expect(drawn(files, 'patterns/page-home.php')).toContain('<p hidden data-part="content">')
    expect(files['assets/js/controls.js']).toBe('run()\n')
    expect(themeOf(plain)).not.toHaveProperty(['assets/js/controls.js'])
  })

  test('never let what a design says run or end a block', async () => {
    const { markup } = await pageOf(
      '<a title="--> &quot;<?php">&lt;?php phpinfo(); ?&gt;</a><script>"<?x"</script>'
    )
    expect(markup).toContain(String.raw`"title":"\u002d\u002d\u003e \u0022\u003c?php"`)
    expect(markup).toContain(`"<?php echo '<?'; ?>x"`)
    expect(markup).toContain('&lt;?php phpinfo(); ?&gt;')
  })
})

test('the editor has the positions of a design again, stronger than its own', () => {
  const css = `
    html { position: relative }
    .a, .b::before { color: red; position: absolute }
    .c:hover { color: red }
    @media (width < 40em) { .a > li { position: static; top: 0 } }
    @keyframes k { from { position: fixed } }`
  expect(editorPositions(css).split('\n')).toEqual([
    '.a:not(#kalka){position:absolute}',
    '@media (width<40em){.a>li:not(#kalka){position:static}}'
  ])
})
