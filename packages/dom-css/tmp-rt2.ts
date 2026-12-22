import { writtenSource, WRITTEN_PAGE_CSS } from '@kalka/scene-graph'
import { chromium } from 'playwright'
import { build, transformSync } from 'esbuild'
import { createElement } from 'react'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { renderNodesToHTML } from '../core/src/io/formats/html'
import { compileTailwindCSS } from './src/import/tailwind'
import { utilityPageDocument } from './src/export/utilities/page'
import { SceneGraph } from '@kalka/scene-graph'
import { sceneNodesToTailwindJSX } from './src/export'
const toJSX = (html: string) => { const g = new SceneGraph(); const f = g.createNode('FRAME', g.getPages()[0].id, { name: 'P', written: { html } } as any); return sceneNodesToTailwindJSX(g, [f.id]) }
import { writeHTML } from './src/export/html'
import cases from '/tmp/cases.mjs'
import extra from '/tmp/extra.mjs'
const only = process.argv[2]
const all: Record<string, string> = { ...cases, ...extra }
const browser = await chromium.launch()
const IGNORE = /^(-webkit-(locale|tap-highlight|app-region)|tab-size|--|perspective-origin|transform-origin|block-size|inline-size|(min|max)-(block|inline)|inset-|margin-(block|inline)|padding-(block|inline)|border-(block|inline|start|end)|orphans|text-size-adjust|font-(feature|variation)|overflow-(block|inline)|transition|appearance|outline-color|unicode-bidi)/
const MODE = process.env.MODE ?? 'html'
const read = (skip: boolean) => {
  const out: Record<string, any> = {}
  const all = [...document.body.querySelectorAll('*')].filter((el) => !/^(style|script|link|meta|title|template)$/.test(el.localName))
  if (skip) all.shift()
  let n = 0
  for (const el of all) {
    const id = String(n++)
    const box = el.getBoundingClientRect()
    const styles: Record<string, any> = {}
    for (const p of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, p)
      if (p && cs.content === 'none') continue
      const all: Record<string, string> = {}
      for (const n of cs) all[n] = cs.getPropertyValue(n)
      styles[p ?? ''] = all
    }
    out[id] = { tag: el.localName, box: [box.x, box.y, box.width, box.height].map((v) => Math.round(v * 10) / 10), styles }
  }
  return out
}
const norm = (n: string, v: string) => n === 'box-shadow' ? v.replaceAll(/rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(, )?/g, '').replace(/, $/, '') || 'none' : /^background-/.test(n) && n !== 'background-image' && !v.includes('(') ? [...new Set(v.split(', '))].join() : v
let bad = 0
const work = Object.entries(all).filter(([n]) => !only || n === only)
async function one([name, html]: [string, string]) {
  const lines: string[] = []
  try {
    const source = writtenSource({ html })!
    const doc = utilityPageDocument(source, { layerOf: String })
    toJSX(html)
    const g = new SceneGraph(); const f = g.createNode('FRAME', g.getPages()[0].id, { name: 'P', width: 1000, height: 800, written: { html } } as any)
    let mine = ''
    if (MODE === 'html') mine = (await renderNodesToHTML(g, [f.id], { html: 'standalone', style: 'tailwind', assets: 'inline', fonts: 'none' } as any)).html
    else {
      const jsx = sceneNodesToTailwindJSX(g, [f.id])
      const js = transformSync(`module.exports = () => <>${jsx}</>`, { loader: 'jsx', jsx: 'transform' }).code
      const m: any = { exports: null }; new Function('module', 'React', js)(m, React)
      const warn: string[] = []; const old = console.error; console.error = (...a) => warn.push(a.map(String).join(' ').slice(0, 200))
      const body = renderToStaticMarkup(createElement(m.exports)); console.error = old
      if (warn.length) lines.push('  WARN ' + [...new Set(warn)].join(' || '))
      const classes = [...new Set([...jsx.matchAll(/className="([^"]*)"|className=\{"((?:[^"\\]|\\.)*)"\}/g)].flatMap((x) => (x[1] ?? JSON.parse(`"${x[2]}"`)).split(/\s+/)))]
      mine = `<!doctype html><style>${await compileTailwindCSS(classes)}</style><body>${body.replace(/^((?:<style>[\s\S]*?<\/style>)*)<div/, '$1<div data-root')}</body>`
    }
    if (process.env.SHOW) console.log(mine)
    const mark = (n: any): any => n.type === 'text' ? n : { ...n, attrs: n.sourceSceneNodeId ? { ...n.attrs, 'data-e': n.sourceSceneNodeId } : n.attrs, children: n.children.map(mark) }
    const out = writeHTML({ ...doc, children: doc.children.map(mark) }, {})
    const css = await compileTailwindCSS(out.classes)
    
    const page = await browser.newPage()
    await page.route(/^https?:/, (r) => r.abort())
    const oracle = `<style>${WRITTEN_PAGE_CSS}</style>` + html
    const get = async (doc: string, width: number, hover?: string) => {
      await page.setViewportSize({ width, height: 900 })
      await page.setContent(doc.startsWith('<!doctype') ? doc : '<!doctype html>' + doc)
      await page.evaluate(() => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = 100 } })
      if (hover) { await page.mouse.move(0, 899); const el = page.locator('body *:not(style,script,link,meta,title,template)').nth(+hover + (doc === mine ? 1 : 0)); if (await el.isVisible().catch(() => false)) await el.hover({ timeout: 800, force: true }).catch(() => {}); await page.evaluate(() => { for (const a of document.getAnimations()) a.finish?.() }).catch(()=>{}) }
      return page.evaluate(read, doc === mine)
    }
    const hovers = new Set<string>()
    for (const n of source.elements(source.outline()[0].id)) if (n.name) for (const s of source.states(n.id)) for (const st of s.states) if (st.name === 'hover') { const list = [...source.elements(source.outline().find((o: any) => o.kind === 'body')?.id ?? source.outline()[0].id)].filter((o: any) => o.name && !/^(style|script|link|meta|title|template|html|head|body)$/.test(o.name)).map((o: any) => o.id); const at = list.indexOf(st.element); if (at >= 0) hovers.add(String(at)) }
    const runs: [number, string?][] = [[1000], [400], ...[...hovers].slice(0, 5).map((h): [number, string] => [1000, h])]
    for (const [width, hover] of runs) {
      const a = await get(oracle, width, hover), b = await get(mine, width, hover)
      if (Object.keys(a).length !== Object.keys(b).length) lines.push(`  count ${Object.keys(a).length} => ${Object.keys(b).length}`)
      for (const id of Object.keys(b)) {
        const x = a[id], y = b[id]
        if (!x || x.tag === 'body') continue
        const diff: string[] = []
        if (x.box.some((v: number, i: number) => Math.abs(v - y.box[i]) > 0.6)) diff.push(`box ${x.box} => ${y.box}`)
        for (const p of ['', '::before', '::after']) {
          const s = x.styles[p], t = y.styles[p]
          if (!s && !t) continue
          if (!s || !t) { diff.push(`${p} ${s ? 'gone' : 'new'}`); continue }
          for (const n of Object.keys(s)) if (!IGNORE.test(n) && norm(n, s[n]) !== norm(n, t[n]) && !/^oklab/.test(t[n]) && !(n.endsWith('-style') && s[n.replace('style', 'width')] === '0px' && t[n.replace('style', 'width')] === '0px')  && !(n==='box-sizing')&& !(/^(vertical-align)$/.test(n) && s.display!=='inline') && !(/^(width|height)$/.test(n))) diff.push(`${p}${n}: ${s[n].slice(0, 60)} => ${t[n].slice(0, 60)}`)
        }
        if (diff.length) lines.push(`  ${width}${hover ? ' hover ' + hover : ''} <${x.tag}#${id}> ${diff.slice(0, 6).join(' | ')}`)
      }
    }
    await page.close()
  } catch (e) { lines.push('  ERROR ' + String(e).slice(0, 300)) }
  if (lines.length) { bad++; console.log(`${name}:\n${lines.slice(0, only ? 40 : 6).join('\n')}`) }
}
const queue = [...work]
await Promise.all(Array.from({ length: 4 }, async () => { for (let w; (w = queue.shift()); ) await one(w) }))
console.log(`${work.length - bad}/${work.length} alike`)
await browser.close()
