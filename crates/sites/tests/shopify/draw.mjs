// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Draws the pages of a theme as Shopify does, near enough to see where each word of a page comes from: with `liquidjs`
// for the language, and here what Shopify adds to it. It is not Shopify: a filter it does not know gives what it got.
import { createRequire } from 'node:module'
const { Liquid, Tokenizer, evalToken } = createRequire(process.env.LIQUID_AT ?? import.meta.url)('liquidjs')

const words = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
// Shopify reads the notes left in a list, and a comma after its last line.
const data = t => JSON.parse(t.replace(/"(?:\\.|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/.*|,(?=\s*[}\]])/g, x => (x[0] === '"' ? x : '')))
const schema = t => { const m = /\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/.exec(t ?? ''); return m ? data(m[1]) : {} }

/// `files` are those of the theme by name, as they are now; `at` is where the site is; `find(kind, handle)` gives a content.
export function drawer({ files, at, find, everything }) {
  const engine = new Liquid({ strictFilters: false, strictVariables: false, jsTruthy: false, relativeReference: false, templates: new Proxy({}, { get: (_, n) => files[`snippets/${String(n).replace(/\.liquid$/, '')}.liquid`], has: (_, n) => `snippets/${String(n).replace(/\.liquid$/, '')}.liquid` in files }), extname: '' })
  const parsed = new Map()
  // The schema of a file may hold the marks of the language, which are not to be read as such.
  const bare = text => text.replace(/(\{%-?\s*schema\s*-?%\})[\s\S]*?(\{%-?\s*endschema\s*-?%\})/g, '$1$2')
  const template = text => { if (!parsed.has(text)) parsed.set(text, engine.parse(bare(text).replace(/closest\.(\w+):/g, 'closest_$1:'))); return parsed.get(text) }
  // A snippet knows all the page does, but for what the file that calls it named itself.
  const render = (t, ctx) => engine.renderSync(t, ctx, { globals: ctx })
  // What Shopify keeps out of the page, or puts elsewhere.
  for (const name of ['schema', 'doc', 'stylesheet', 'javascript']) {
    engine.registerTag(name, { parse(_, rest) { while (rest.length) if (rest.shift().name === `end${name}`) return }, render: () => '' })
  }
  const around = (name, before, after) => engine.registerTag(name, {
    parse(token, rest) { this.inner = []; this.args = token.args; const s = this.liquid.parser.parseStream(rest).on(`tag:end${name}`, () => s.stop()).on('template', t => this.inner.push(t)).on('end', () => { throw new Error(`${name} not closed`) }); s.start() },
    * render(ctx, out) { out.write(before(this.args)); yield this.liquid.renderer.renderTemplates(this.inner, ctx, out); out.write(after) },
  })
  around('style', () => '<style>', '</style>')
  around('form', a => `<form method="post" class="${/class: '([^']*)'/.exec(a)?.[1] ?? ''}">`, '</form>')
  engine.registerTag('paginate', { parse(t, rest) { this.inner = []; const s = this.liquid.parser.parseStream(rest).on('tag:endpaginate', () => s.stop()).on('template', x => this.inner.push(x)); s.start() }, * render(ctx, out) { ctx.push({ paginate: { pages: 1 } }); yield this.liquid.renderer.renderTemplates(this.inner, ctx, out); ctx.pop() } })
  engine.registerTag('sections', { parse(t) { this.name = /['"](.*?)['"]/.exec(t.args)[1] }, render(ctx, out) { out.write(group(this.name, whole)) } })
  engine.registerTag('section', { parse(t) { this.name = /['"](.*?)['"]/.exec(t.args)[1] }, render(ctx, out) { const all = current().sections ?? {}; out.write(section(this.name, all[this.name] ?? { type: this.name }, this.name, '', whole)) } })
  engine.registerTag('content_for', {
    parse(t) {
      const k = new Tokenizer(t.args, this.liquid.options.operators)
      this.what = k.readValue()
      this.with = {}
      for (const h of k.readHashes()) this.with[h.name.content] = h.value
    },
    * render(ctx, out) {
      const what = yield evalToken(this.what, ctx)
      const own = {}
      const closest = { ...ctx.getSync(['closest']) }
      for (const [k, v] of Object.entries(this.with)) {
        const to = v ? yield evalToken(v, ctx) : null
        if (k.startsWith('closest_')) closest[k.slice(8)] = to
        else own[k] = to
      }
      own.closest = closest
      const of = ctx.getSync(['block']) ?? ctx.getSync(['section'])
      const more = { ...whole, ...ctx.getAll(), ...own }
      if (what === 'blocks') for (const b of of.blocks) out.write(block(made(of.all[b.key], b.key, of.key ?? of.id, more, of.rules), more))
      else {
        const b = of.all?.[own.id] ?? { type: own.type, settings: {} }
        out.write(block(made(b, own.id, of.key, more), more))
      }
    },
  })
  const url = v => (v?.image ?? v?.src ?? v?.url ?? v)
  const filters = {
    t: (k, ...a) => { const v = String(k).split('.').reduce((o, p) => o?.[p], locale()); const t = typeof v === 'object' ? v?.other : v; return a.reduce((t, x) => (Array.isArray(x) ? t.replaceAll(`{{ ${x[0]} }}`, x[1]) : t), t ?? String(k)) },
    image_url: (v, ...a) => { const u = url(v); const w = a.find(x => x[0] === 'width'); return u ? `${typeof u === 'object' ? u.src : u}${w ? `&width=${w[1]}` : ''}` : '' },
    image_tag: (u, ...a) => { const o = Object.fromEntries(a.filter(Array.isArray)); return u ? `<img src="${words(u)}" alt="${words(o.alt)}" srcset="${words(u)} 800w" class="${words(o.class)}">` : '' },
    asset_url: n => `${at}/cdn/shop/t/1/assets/${n}`, stylesheet_tag: () => '', inline_asset_content: () => '<svg></svg>', placeholder_svg_tag: () => '<svg></svg>',
    money: v => `€${(Number(v ?? 0) / 100).toFixed(2)}`, money_with_currency: v => `€${(Number(v ?? 0) / 100).toFixed(2)} EUR`, money_without_currency: v => (Number(v ?? 0) / 100).toFixed(2),
    json: v => JSON.stringify(v, (k, x) => (typeof x === 'function' ? undefined : x)) ?? 'null', structured_data: () => '{}', font_face: () => '', font_modify: v => v, color_brightness: () => 100, color_modify: v => v,
    media_tag: v => `<img src="${words(url(v))}">`, metafield_tag: v => v?.value ?? v, payment_button: () => '', payment_terms: () => '', time_tag: v => v, link_to: (t, u) => `<a href="${u}">${t}</a>`, handleize: v => String(v).toLowerCase().replace(/\W+/g, '-'), item_count_for_variant: () => 0,
  }
  for (const [n, f] of Object.entries(filters)) engine.registerFilter(n, f)

  const locale = () => { const n = Object.keys(files).find(f => /^locales\/[\w-]+\.default\.json$/.test(f)); return n ? data(files[n]) : {} }
  // What a theme says before anyone writes, in its first language.
  const called = v => (/^t:[\w.-]+$/.test(v) ? v.slice(2).split('.').reduce((o, p) => o?.[p], names()) ?? v : v)
  const names = () => { const n = Object.keys(files).find(f => f.endsWith('.default.schema.json')); return (told.names ??= n ? data(files[n]) : {}) }
  const current = () => { const d = data(files['config/settings_data.json']); return typeof d.current === 'string' ? d.presets[d.current] : d.current }
  // What a setting is to the code: a picture, a content, or words, some of them found as the page is drawn.
  const valued = (rules, set = {}, ctx) => {
    const out = {}
    for (const r of rules ?? []) {
      if (!r.id) continue
      let v = set[r.id] ?? called(r.default) ?? null
      if (typeof v === 'string' && v.includes('{{')) v = render(template(v), ctx)
      if (r.type === 'image_picker') { const n = v?.replace?.('shopify://shop_images/', ''); v = n ? { src: `${at}/cdn/shop/files/${n}?v=1`, alt: '', width: 800, height: 600, aspect_ratio: 1.3, presentation: { focal_point: '50% 50%' } } : null }
      if (['product', 'collection', 'page', 'blog'].includes(r.type)) v = v ? find(r.type, v) ?? v : null
      if (['product_list', 'collection_list'].includes(r.type)) v = (v ?? []).map(h => find(r.type.replace('_list', ''), h)).filter(Boolean)
      if (r.type === 'url' && v) v = v.replace(/^shopify:\/\//, '/')
      if (r.type === 'color' && v) v = Object.assign(new String(v), { rgb: '1 2 3', red: 1, green: 2, blue: 3, alpha: 1 })
      if (r.type === 'font_picker') v = { family: 'Sans', fallback_families: 'sans-serif', style: 'normal', weight: 400 }
      out[r.id] = v
    }
    return out
  }
  let whole = {}
  const kinds = new Map()
  const told = name => { const t = files[name]; if (!kinds.has(t)) kinds.set(t, schema(t)); return kinds.get(t) }
  const made = (b, key, up, ctx, section) => {
    const own = section?.blocks?.find(x => x.type === b.type && x.settings)
    const rules = own?.settings ?? told(`blocks/${b.type}.liquid`).settings
    const all = b.blocks ?? {}
    // The code Shopify puts before the name of a block changes from a section to another.
    const id = `A${[...up].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)}__${key}`
    const inner = (b.block_order ?? Object.keys(all)).filter(k => all[k] && !all[k].disabled && !all[k].static).map(k => made(all[k], k, id, ctx, section))
    const settings = valued(rules, b.settings, ctx)
    return { id, key, type: b.type, settings, shopify_attributes: '', blocks: inner, all, rules: section }
  }
  // The content chosen in a section or a block is the closest one to all that is in it.
  const near = (rules, settings, ctx) => ({ ...ctx.closest, ...Object.fromEntries((rules ?? []).filter(r => ['product', 'collection', 'article', 'blog', 'page'].includes(r.type) && settings[r.id]).map(r => [r.type, settings[r.id]])) })
  const block = (b, ctx) => {
    const t = files[`blocks/${b.type}.liquid`]
    if (!t) return ''
    const rules = told(`blocks/${b.type}.liquid`)
    const inner = render(template(t), { ...ctx, block: b, closest: near(rules.settings, b.settings, ctx) })
    // A theme may ask for no element around its block.
    return rules.tag === null ? inner : `<${rules.tag ?? 'div'} id="shopify-block-${b.id}" class="shopify-block${rules.class ? ` ${rules.class}` : ''}">${inner}</${rules.tag ?? 'div'}>`
  }
  const section = (key, v, id, group, ctx, index = 1) => {
    if (v.disabled) return ''
    const text = files[`sections/${v.type}.liquid`]
    if (!text) throw new Error(`no section ${v.type}`)
    const rules = told(`sections/${v.type}.liquid`)
    const all = v.blocks ?? {}
    const blocks = (v.block_order ?? Object.keys(all)).filter(k => all[k] && !all[k].disabled && !all[k].static).map(k => made(all[k], k, id, ctx, rules))
    const settings = valued(rules.settings, v.settings, ctx)
    const me = { id, key: id, rules, index, index0: index - 1, settings, blocks, all, type: v.type }
    const css = (v.custom_css ?? []).map(c => c.replace(/^(@[^{]*\{)?\s*/, (_, q) => `${q ?? ''}#shopify-section-${id} `)).join('\n')
    const html = render(template(text), { ...ctx, section: me, closest: near(rules.settings, settings, ctx) })
    return `<${rules.tag ?? 'div'} id="shopify-section-${id}" class="shopify-section ${group}${rules.class ? ` ${rules.class}` : ''}">${css ? `<style data-shopify>${css}</style>` : ''}${html}</${rules.tag ?? 'div'}>`
  }
  const sections = (f, id, group, ctx) => f.order.map((k, i) => section(k, f.sections[k], `${id}__${k}`, group, ctx, i + 1)).join('\n')
  const group = (name, ctx) => (files[`sections/${name}.json`] ? sections(data(files[`sections/${name}.json`]), 'sections--77', `shopify-section-group-${name}`, ctx) : '')

  return (name, more = {}) => {
    const d = current()
    const rules = data(`{"a":${files['config/settings_schema.json']}}`).a.flatMap(g => g.settings ?? [])
    const settings = valued(rules, d)
    const scheme = rules.find(r => r.type === 'color_scheme_group')
    if (scheme) settings[scheme.id] = Object.entries(d[scheme.id] ?? {}).map(([id, s]) => ({ id, settings: valued(scheme.definition, s.settings) }))
    const ctx = { settings, collections: everything('collection'), all_products: everything('product'), pages: everything('page'), linklists: {}, cart: { items: [], item_count: 0 }, routes: { root_url: '/', cart_url: '/cart', all_products_collection_url: '/collections/all', search_url: '/search' }, request: { locale: { iso_code: 'en' }, design_mode: false, page_type: name.split('.')[0], origin: at }, localization: { language: { iso_code: 'en' }, country: { iso_code: 'FR', currency: { iso_code: 'EUR' } }, available_countries: [], available_languages: [] }, template: { name: name.split('.')[0] }, shop: { name: 'Shoes', currency: 'EUR', money_format: '€{{amount}}' }, closest: Object.fromEntries(['product', 'collection', 'page', 'article', 'blog'].filter(k => more[k]).map(k => [k, more[k]])), ...more }
    whole = ctx
    const main = sections(data(files[`templates/${name}.json`]), 'template--55', '', ctx)
    return render(template(files['layout/theme.liquid']), { ...ctx, content_for_layout: main, content_for_header: '' })
  }
}
