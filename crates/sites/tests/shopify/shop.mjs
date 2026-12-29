// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// A shop of this computer that answers as Shopify's Admin API does: every question is held to Shopify's own
// description of that API, and what one writes is there afterwards. It is not Shopify: how a value is cleaned or
// refused is what its documentation says, as far as we know it. Its pages are drawn from a theme by `draw.mjs`: that of
// `theme/`, or another in a folder THEME names.
//
//   node shop.mjs <schema.json> <port>     needs the `graphql` package beside it or in NODE_PATH
//
// The keys it takes: `full`, `read`, `texts` (pages and articles only), `noted` (everything but writing in the theme),
// `asked` (what the app asks for), `gone`. The trials change what happens next
// at /control, as someone else at work on the shop, or as a line that is cut.
import { createServer } from 'node:http'
import { readFileSync, readdirSync, existsSync, appendFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { drawer } from './draw.mjs'
const { buildClientSchema, parse, validate, execute, getOperationAST, GraphQLError, NoDeprecatedCustomRule, specifiedRules } = createRequire(process.env.GRAPHQL_AT ?? import.meta.url)('graphql')

const [, , file, port] = process.argv
const told = JSON.parse(readFileSync(file, 'utf8'))
const schema = buildClientSchema(told.data ?? told, { assumeValid: true })
const at = `http://127.0.0.1:${port}`

let time = Date.parse('2026-12-01T00:00:00Z')
const tick = () => new Date((time += 1000)).toISOString().replace('.000', '')
let last = 1000
const gid = kind => `gid://shopify/${kind}/${++last}`
const EVERY = ['products', 'inventory', 'content', 'online_store_pages', 'files', 'metaobjects', 'metaobject_definitions', 'publications', 'locations', 'locales', 'translations', 'markets', 'themes']
const KEYS = {
  full: EVERY.flatMap(s => [`read_${s}`, `write_${s}`]),
  read: EVERY.map(s => `read_${s}`),
  noted: EVERY.flatMap(s => [`read_${s}`, `write_${s}`]).filter(s => s !== 'write_themes'),
  texts: ['read_content', 'write_content'],
  // What Kalka asks of a shop: `RIGHTS`, in the app.
  asked: ['read_products', 'read_inventory', 'read_content', 'write_online_store_pages', 'read_files', 'write_files', 'read_metaobject_definitions', 'read_metaobjects', 'read_locales', 'read_markets', 'read_translations', 'read_themes'],
}
const db = { products: [], collections: [], pages: [], blogs: [], articles: [], files: [], made: [], kinds: [], defs: {}, said: {}, theme: {} }
const THEME = process.env.THEME || fileURLToPath(new URL('./theme', import.meta.url))
for (const d of ['config', 'sections', 'blocks', 'templates', 'layout', 'locales', 'snippets']) if (existsSync(`${THEME}/${d}`)) for (const f of readdirSync(`${THEME}/${d}`)) if (/\.(json|liquid)$/.test(f)) db.theme[`${d}/${f}`] = readFileSync(`${THEME}/${d}/${f}`, 'utf8')
const ONLINE = 'gid://shopify/Publication/1'
const WHERE = 'gid://shopify/Location/1'
let uploads = {}, asked = [], next = {}, budget = Infinity

// ---- what is in it
const picture = (name, alt = '') => {
  const f = { __typename: 'MediaImage', id: gid('MediaImage'), alt, mediaContentType: 'IMAGE', url: `${at}/cdn/shop/files/${name}?v=${last}`, polls: 0, on: [] }
  db.files.push(f)
  return f
}
const added = (o, space, key, type, value) => (o.added ??= []).push({ namespace: space, key, type, value })
const variant = (p, options, more = {}) => {
  const v = { __typename: 'ProductVariant', id: gid('ProductVariant'), product: p, price: '80.00', compareAtPrice: null, sku: '', barcodes: [{ type: 'EAN', value: '4006381333931' }, { type: null, value: 'BOX-7' }], stock: 5, tracked: true, item: gid('InventoryItem'), options, media: null, updatedAt: tick(), places: 1, ...more }
  p.variants.push(v)
  return v
}
// In their order, and one of those that only differ by their capitals.
const tags = all => [...new Map(all.toReversed().map(t => [t.toLowerCase(), t])).entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(e => e[1])
const codes = v => (v.barcodes ?? []).map(({ type = null, value }) => ({ type, value }))
const product = (title, more = {}) => {
  const p = { __typename: 'Product', id: gid('Product'), title, descriptionHtml: `<p>${title}, made to last.</p>`, vendor: 'Shoes', productType: 'Shoe', tags: ['new'], handle: title.toLowerCase().replace(/\W+/g, '-'), status: 'ACTIVE', seo: { title: null, description: null }, media: [], variants: [], options: [], online: true, updatedAt: tick(), ...more }
  db.products.push(p)
  return p
}
function fill(many) {
  const text = (space, key, name, type, more = {}) => ({ namespace: space, key, name, type: { name: type }, access: { admin: 'PUBLIC_READ_WRITE' }, validations: [], constraints: null, ...more })
  db.defs = {
    PRODUCT: [
      text('custom', 'material', 'Material', 'single_line_text_field', { validations: [{ name: 'max', value: '20' }] }),
      text('custom', 'care', 'Care', 'rich_text_field'),
      text('custom', 'season', 'Season', 'single_line_text_field', { validations: [{ name: 'choices', value: '["Winter","Summer"]' }] }),
      text('custom', 'goes_with', 'Goes with', 'list.product_reference'),
      text('custom', 'sketch', 'Sketch', 'file_reference', { validations: [{ name: 'file_type_options', value: '["Image"]' }] }),
      text('custom', 'weight', 'Weight', 'number_decimal', { validations: [{ name: 'min', value: '0' }] }),
      text('app--9--x', 'score', 'Score', 'number_integer', { access: { admin: 'MERCHANT_READ' } }),
      text('shopify', 'fabric', 'Fabric', 'list.metaobject_reference', { constraints: { key: 'category' } }),
    ],
    PRODUCTVARIANT: [text('custom', 'lining', 'Lining', 'boolean')],
    COLLECTION: [], PAGE: [text('custom', 'since', 'Since', 'date')], ARTICLE: [],
  }
  const runner = product('Runner')
  runner.media = [picture('side.png', 'From the side'), { __typename: 'Video', id: gid('Video'), alt: '', mediaContentType: 'VIDEO' }, picture('top.png'), picture('box.png')]
  runner.options = [{ name: 'Size', values: ['41', '42', '43'] }, { name: 'Color', values: ['Red', 'Blue'] }]
  for (const s of ['41', '42', '43']) for (const c of ['Red', 'Blue']) variant(runner, [['Size', s], ['Color', c]], { sku: `R-${s}-${c}` })
  runner.variants[0].media = runner.media[2]
  runner.variants[1].places = 2
  added(runner, 'custom', 'material', 'single_line_text_field', 'Wool')
  added(runner, 'custom', 'care', 'rich_text_field', '{"type":"root","children":[{"type":"paragraph","children":[{"type":"text","value":"Wash "},{"type":"text","value":"cold","bold":true}]}]}')
  added(runner, 'reviews', 'raw', 'json', '{"stars":5}')
  const cap = product('Cap')
  variant(cap, [['Title', 'Default Title']], { sku: 'CAP', price: '19.90', compareAtPrice: '25.00', stock: 12 })
  added(runner, 'custom', 'goes_with', 'list.product_reference', JSON.stringify([cap.id, 'gid://shopify/Product/404']))
  for (let i = 0; i < many; i++) variant(product(`Sock ${i}`), [['Title', 'Default Title']], { price: `${5 + (i % 9)}.00` })
  db.collections.push({ __typename: 'Collection', id: gid('Collection'), title: 'Winter', descriptionHtml: '<p>Warm.</p>', handle: 'winter', sortOrder: 'MANUAL', seo: { title: 'Winter shoes', description: null }, image: { url: `${at}/cdn/shop/collections/winter.png?v=1`, altText: 'Snow' }, online: true, products: [runner, cap], updatedAt: tick() })
  const about = { __typename: 'Page', id: gid('Page'), title: 'About', body: '<h2>Us</h2><p>Since 1998.</p>', handle: 'about', isPublished: true, updatedAt: tick() }
  db.pages.push(about)
  added(about, 'global', 'title_tag', 'string', 'About us')
  const news = { __typename: 'Blog', id: gid('Blog'), title: 'News', handle: 'news' }
  db.blogs.push(news)
  db.articles.push({ __typename: 'Article', id: gid('Article'), title: 'Snow', body: '<p>It snows.</p>', summary: null, tags: ['winter'], handle: 'snow', isPublished: true, author: { name: 'Sam' }, image: { url: `${at}/cdn/shop/articles/snow.png?v=1`, altText: null }, blog: news, updatedAt: tick() })
  const put = (id, key, value, was) => (db.said[`${id} fr ${key}`] = { value, of: digest(was) })
  put(runner.id, 'title', 'Coureur', 'Runner')
  put(runner.id, 'product_type', 'Chaussure', 'Boot')
  put(option(runner, runner.options[1], 'Red'), 'name', 'Rouge', 'Red')
  const field = (key, name, type, required = false) => ({ key, name, required, type: { name: type }, validations: [] })
  db.kinds.push({ type: 'shop_place', name: 'Places', displayNameKey: 'name', access: { admin: 'PUBLIC_READ_WRITE' }, on: true, fields: [field('name', 'Name', 'single_line_text_field', true), field('since', 'Since', 'number_integer'), field('best', 'Best seller', 'product_reference')] })
  db.kinds.push({ type: 'size_guide', name: 'Size guides', displayNameKey: 'label', access: { admin: 'PUBLIC_READ_WRITE' }, on: false, fields: [field('label', 'Label', 'single_line_text_field')] })
  db.made.push({ __typename: 'Metaobject', id: gid('Metaobject'), type: 'shop_place', handle: 'paris', status: 'ACTIVE', values: { name: 'Paris', since: '2001', best: cap.id }, updatedAt: tick() })
}

// ---- how it says it
const all = () => [...db.products, ...db.products.flatMap(p => p.variants), ...db.collections, ...db.pages, ...db.articles, ...db.made, ...db.files, ...db.blogs]
const find = id => all().find(o => o.id === id)
const pages = (list, { first, after }) => {
  if (!first || first > 250) throw new GraphQLError('first must be from 1 to 250')
  const from = after ? Number(after) : 0
  const nodes = list.slice(from, from + first)
  return { nodes, pageInfo: { hasNextPage: from + first < list.length, hasPreviousPage: from > 0, endCursor: String(from + first), startCursor: String(from) } }
}
const digest = v => `d${[...v].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)}`
const number = o => o.id.split('/').pop()
const own = (o, m) => `gid://shopify/Metafield/${number(o)}-${m.namespace}-${m.key}`
const fields = o => a => pages((o.added ?? []).map(m => ({ ...m, id: own(o, m), compareDigest: digest(m.value) })), a)
const option = (p, o, x) => `gid://shopify/ProductOption${x ? 'Value' : ''}/${number(p)}-${o.name}${x ? `-${x}` : ''}`
// What Shopify translates of a thing, by its key.
const speaks = id => {
  const o = find(id)
  const seo = o && { meta_title: o.seo?.title ?? null, meta_description: o.seo?.description ?? null }
  if (o) return { Product: () => ({ title: o.title, body_html: o.descriptionHtml, handle: o.handle, product_type: o.productType, ...seo }), Collection: () => ({ title: o.title, body_html: o.descriptionHtml, handle: o.handle, ...seo }), Page: () => ({ title: o.title, body_html: o.body, handle: o.handle, ...seo }), Article: () => ({ title: o.title, body_html: o.body, summary_html: o.summary, handle: o.handle, ...seo }), MediaImage: () => ({ alt: o.alt }), Metaobject: () => (o.type === 'shop_place' ? { name: o.values.name } : null) }[o.__typename]?.() ?? null
  for (const o of all()) for (const m of o.added ?? []) if (own(o, m) === id) return /text/.test(m.type) ? { value: m.value } : null
  for (const p of db.products) for (const x of p.options) { if (option(p, x) === id) return { name: x.name }; for (const y of x.values) if (option(p, x, y) === id) return { name: y } }
  return null
}
const resource = id => {
  const all = speaks(id)
  return all && { resourceId: id, translatableContent: Object.entries(all).map(([key, value]) => ({ key, value, digest: value ? digest(value) : null, locale: 'en', type: 'STRING' })), translations: ({ locale }) => Object.keys(all).filter(k => db.said[`${id} ${locale} ${k}`]).map(k => { const t = db.said[`${id} ${locale} ${k}`]; return { key: k, value: t.value, locale, market: null, outdated: t.of !== digest(all[k] ?? '') } }) }
}
const TONGUES = [{ locale: 'en', name: 'English', primary: true, published: true }, { locale: 'fr', name: 'French', primary: false, published: true }, { locale: 'de', name: 'German', primary: false, published: false }]
const image = url => ({ __typename: 'Image', url })
const media = f => f.__typename === 'MediaImage' ? { ...f, image: () => (f.polls++ > 1 || !f.fresh ? image(f.url) : null), fileStatus: () => (f.polls > 1 || !f.fresh ? 'READY' : 'PROCESSING'), preview: { image: image(f.url) } } : { ...f, preview: null }
const money = amount => ({ amount, currencyCode: 'EUR' })
// Of a draft, `publishedOnPublication` says no: where it will show is said here.
const online = o => ({ onlyPublished }) => { const shows = (o.status ?? 'ACTIVE') === 'ACTIVE'; return { nodes: [{ isPublished: true, publishDate: '2026-12-01T00:00:00Z', publication: { id: 'gid://shopify/Publication/9' } }, ...(o.online && (shows || !onlyPublished) ? [{ isPublished: shows && !o.later, publishDate: o.later ?? (shows ? '2026-12-01T00:00:00Z' : null), publication: { id: ONLINE } }] : [])] } }
const say = {
  Product: p => ({ ...p, onlineStoreUrl: p.status === 'ACTIVE' && p.online ? `${at}/products/${p.handle}` : null, onlineStorePreviewUrl: `${at}/products_preview?key=${p.handle}`, hasOnlyDefaultVariant: !p.options.length, options: p.options.map(o => ({ id: option(p, o), name: o.name, optionValues: o.values.map(name => ({ id: option(p, o, name), name })) })), resourcePublicationsV2: online(p), media: a => pages(p.media.map(media), a), variants: a => pages(p.variants.map(say.ProductVariant), a), metafields: fields(p), featuredMedia: p.media[0] ? media(p.media[0]) : null, priceRangeV2: { minVariantPrice: money(String(Math.min(...p.variants.map(v => Number(v.price))))) } }),
  ProductVariant: v => ({ ...v, product: () => say.Product(v.product), displayName: `${v.product.title} - ${v.options.map(o => o[1]).join(' / ')}`, availableForSale: !v.tracked || v.stock > 0, inventoryQuantity: v.stock * 1, selectedOptions: v.options.map(([name, value]) => ({ name, value })), media: a => pages(v.media ? [media(v.media)] : [], a), barcodes: a => pages(v.barcodes, a), inventoryItem: { id: v.item, tracked: v.tracked }, metafields: fields(v) }),
  Collection: c => ({ ...c, resourcePublicationsV2: online(c), productsCount: { count: c.products.length }, products: a => pages(c.products.map(p => say.Product(p)), a), metafields: fields(c) }),
  Page: p => ({ ...p, metafields: fields(p) }),
  Article: p => ({ ...p, metafields: fields(p) }),
  Blog: b => ({ ...b, articlesCount: { count: db.articles.filter(a => a.blog === b).length } }),
  Metaobject: m => {
    const k = db.kinds.find(k => k.type === m.type)
    return { ...m, displayName: m.values[k.displayNameKey] ?? m.handle, capabilities: { publishable: k.on ? { status: m.status } : null }, fields: k.fields.map(f => ({ key: f.key, type: f.type.name, value: m.values[f.key] ?? null })) }
  },
  MediaImage: media, Video: media, GenericFile: f => f,
}
const said = o => (o ? say[o.__typename](o) : null)
const kind = k => ({ ...k, metaobjectsCount: db.made.filter(m => m.type === k.type).length, capabilities: { publishable: { enabled: k.on } }, fieldDefinitions: k.fields })
// A question as `title:be* title:warm*`, `be*`, `blog_id:3`.
const match = q => o => (q ?? '').split(' ').filter(Boolean).every(w => {
  const [name, value] = w.includes(':') ? w.split(':') : ['', w]
  if (name === 'status') return o.status.toLowerCase() === value
  if (name === 'published_status') return o.isPublished ?? o.online
  if (name === 'handle') return o.handle === value.replaceAll('"', '')
  if (name === 'blog_id') return o.blog.id.endsWith(`/${value}`)
  const words = (name === 'display_name' ? said(o).displayName : o.title).toLowerCase().split(/\W+/)
  return value.endsWith('*') ? words.some(x => x.startsWith(value.slice(0, -1).toLowerCase())) : words.includes(value.toLowerCase())
})

// ---- who may
const denied = (what, scope) => { throw new GraphQLError(`Access denied for ${what} field. Required access: \`${scope}\` access scope.`, { extensions: { code: 'ACCESS_DENIED' } }) }
const needs = (...scopes) => run => (args, me) => scopes.some(s => me.scopes.includes(s)) ? run(args, me) : denied(run.name, scopes[0])
const reads = { product: needs('read_products'), text: needs('read_content', 'read_online_store_pages'), made: needs('read_metaobjects'), sales: needs('read_publications') }
const writes = { product: needs('write_products'), page: needs('write_content', 'write_online_store_pages'), article: needs('write_content'), made: needs('write_metaobjects'), file: needs('write_files'), stock: needs('write_inventory'), sales: needs('write_publications') }
const wrong = (message, code) => ({ userErrors: [{ message, code, field: null }] })
const touch = o => { o.updatedAt = tick(); return o }
const price = p => (p === null ? null : Number(p).toFixed(2))
const clean = html => html.replace(/<script[\s\S]*?<\/script>/g, '')
const handle = (o, v, list) => { if (v.handle && list.some(x => x !== o && x.handle === v.handle)) return wrong('Handle has already been taken', 'TAKEN') }
const imageOf = (o, v, name) => { if ('image' in v) o.image = v.image && (v.image.url ?? v.image.src) ? { url: `${at}/cdn/shop/${name}/${(v.image.url ?? v.image.src).split('/').pop().split('?')[0]}?v=${++last}`, altText: v.image.altText || null } : null }

// ---- the theme
const DAWN = 'gid://shopify/OnlineStoreTheme/1'
const like = names => f => !names?.length || names.some(n => new RegExp(`^${n.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`).test(f))
const theme = () => ({ id: DAWN, name: 'Trial', role: 'MAIN', files: ({ filenames, first, after }) => pages(Object.keys(db.theme).sort().filter(like(filenames)).map(filename => ({ filename, body: { __typename: 'OnlineStoreThemeFileBodyText', content: db.theme[filename] } })), { first: Math.min(first, 100), after }) })
// Shopify looks at a file of data before it takes it: what it names has to be there, and to fit.
const unfit = (name, text) => {
  if (!name.endsWith('.json') || name.startsWith('locales')) return null
  const v = JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\//, ''))
  if (name.startsWith('config')) return null
  for (const [k, s] of Object.entries(v.sections)) {
    const t = db.theme[`sections/${s.type}.liquid`]
    if (!t) return `Section type '${s.type}' does not refer to an existing section file`
    const rules = JSON.parse(/schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema/.exec(t)[1])
    for (const r of rules.settings ?? []) {
      const x = s.settings?.[r.id]
      if (x === undefined) continue
      if (r.type === 'range' && (x < r.min || x > r.max || (x - r.min) % r.step)) return `Setting '${r.id}' must be a step in the range`
      if (r.type === 'richtext' && x && !/^<(p|ul|ol|h[1-6])[ >]/.test(x)) return `Setting '${r.id}' must be wrapped in a block tag`
    }
    if (s.custom_css && s.custom_css.join('\n').length > 500) return 'custom_css is too long'
    if (!v.order.includes(k)) return `Section '${k}' is not in the order`
  }
  return v.order.every(k => v.sections[k]) ? null : 'order names a section that is not there'
}

// A file of data is written again by Shopify: what the section does not know goes, `disabled: false` too, and the
// settings are in the order of the section.
const tidied = (name, text) => {
  if (!/^(templates|sections)\/.*\.json$/.test(name)) return text
  const [, head, body] = /^(\s*\/\*[\s\S]*?\*\/\s*)?([\s\S]*)$/.exec(text)
  const v = JSON.parse(body)
  for (const s of Object.values(v.sections)) {
    if (s.disabled === false) delete s.disabled
    const rules = JSON.parse(/schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema/.exec(db.theme[`sections/${s.type}.liquid`] ?? '')?.[1] ?? 'null')?.settings
    if (rules && s.settings) s.settings = Object.fromEntries(rules.filter(r => r.id in s.settings).map(r => [r.id, s.settings[r.id]]))
  }
  return `${head ?? ''}${JSON.stringify(v, null, 2)}\n`
}

for (const [n, t] of Object.entries(db.theme)) db.theme[n] = tidied(n, t)

const root = {
  theme: needs('read_themes')(({ id }) => (id === DAWN ? theme() : null)), themes: needs('read_themes')(a => pages([theme()], a)),
  themeFilesUpsert: needs('write_themes')(({ files }) => {
    for (const f of files) {
      const why = unfit(f.filename, f.body.value)
      if (why) return { ...wrong(why, 'FILE_VALIDATION_ERROR'), job: null }
      db.theme[f.filename] = tidied(f.filename, f.body.value)
    }
    return { userErrors: [], job: { id: gid('Job'), done: true } }
  }),
  themeFilesDelete: needs('write_themes')(({ files }) => { for (const f of files) delete db.theme[f]; return { userErrors: [] } }),
  productByIdentifier: reads.product(({ identifier }) => said(db.products.find(p => p.handle === identifier.handle))), collectionByIdentifier: reads.product(({ identifier }) => said(db.collections.find(p => p.handle === identifier.handle))),
  shop: () => ({ name: 'Shoes', currencyCode: 'EUR', myshopifyDomain: 'shoes.myshopify.com', primaryDomain: { url: at } }),
  currentAppInstallation: (_, me) => ({ accessScopes: me.scopes.map(handle => ({ handle })) }),
  publications: reads.sales(a => pages([{ id: 'gid://shopify/Publication/9', channels: { nodes: [{ handle: 'pos' }] } }, { id: ONLINE, channels: { nodes: [{ handle: 'online_store' }] } }], a)),
  productsCount: reads.product(() => ({ count: db.products.length })), collectionsCount: reads.product(() => ({ count: db.collections.length })),
  pagesCount: reads.text(() => ({ count: db.pages.length })), blogs: reads.text(a => pages(db.blogs.map(said), a)),
  products: reads.product(a => pages(db.products.filter(match(a.query)).map(said), a)), collections: reads.product(a => pages(db.collections.filter(match(a.query)).map(said), a)),
  pages: reads.text(a => pages(db.pages.filter(match(a.query)).map(said), a)), articles: reads.text(a => pages(db.articles.filter(match(a.query)).map(said), a)),
  metaobjects: reads.made(a => pages(db.made.filter(m => m.type === a.type).filter(match(a.query)).map(said), a)),
  metaobjectDefinitions: reads.made(a => pages(db.kinds.map(kind), a)), metaobjectDefinitionByType: reads.made(({ type }) => kind(db.kinds.find(k => k.type === type))),
  shopLocales: needs('read_locales')(() => TONGUES.map(t => ({ ...t, marketWebPresences: [{ rootUrls: [{ locale: 'en', url: `${at}/` }, { locale: 'fr', url: `${at}/fr/` }] }] }))),
  translatableResource: needs('read_translations')(({ resourceId }) => resource(resourceId)),
  translatableResourcesByIds: needs('read_translations')(a => pages(a.resourceIds.map(resource).filter(Boolean), a)),
  translationsRegister: needs('write_translations')(({ resourceId, translations }) => {
    const all = speaks(resourceId)
    if (!all) return wrong('Resource is not translatable', 'RESOURCE_NOT_TRANSLATABLE')
    for (const t of translations) {
      if (!TONGUES.some(l => !l.primary && l.locale === t.locale)) return wrong('Locale is invalid', 'INVALID_LOCALE_FOR_SHOP')
      if (!(t.key in all)) return wrong('Key is invalid', 'INVALID_KEY_FOR_MODEL')
      if (!t.value) return wrong("Value can't be blank", 'BLANK')
      if (!all[t.key] || t.translatableContentDigest !== digest(all[t.key])) return wrong('Translatable content hash is invalid', 'INVALID_TRANSLATABLE_CONTENT')
    }
    for (const t of translations) db.said[`${resourceId} ${t.locale} ${t.key}`] = { value: t.value, of: t.translatableContentDigest }
    return { userErrors: [] }
  }),
  translationsRemove: needs('write_translations')(({ resourceId, translationKeys, locales }) => { for (const l of locales) for (const k of translationKeys) delete db.said[`${resourceId} ${l} ${k}`]; return { userErrors: [] } }),
  metafieldDefinitions: a => pages(db.defs[a.ownerType] ?? [], a),
  product: reads.product(({ id }) => { const p = db.products.find(p => p.id === id); if (p?.settles && !--p.settles) touch(p); return said(p) }), productVariant: reads.product(({ id }) => said(find(id))), collection: reads.product(({ id }) => said(find(id))),
  page: reads.text(({ id }) => said(find(id))), article: reads.text(({ id }) => said(find(id))), metaobject: reads.made(({ id }) => said(find(id))),
  node: ({ id }) => said(find(id)),
  nodes: ({ ids }, me) => ids.map(i => (i.includes('/Product') && !me.scopes.includes('read_products') ? denied('nodes', 'read_products') : said(find(i)))),
  inventoryItem: needs('read_inventory')(({ id }) => { const v = all().find(o => o.item === id); return { inventoryLevels: a => pages(Array.from({ length: v.places }, (_, i) => ({ location: { id: `gid://shopify/Location/${i + 1}` } })), a) } }),
  job: ({ id }) => ({ id, done: ++next.polls > 1 }),

  productCreate: writes.product(({ product: v }) => { const p = product(v.title, { status: v.status, online: false, descriptionHtml: '', tags: [], vendor: 'Shoes', productType: '' }); variant(p, [['Title', 'Default Title']], { price: '0.00', tracked: false, stock: 0, barcodes: [] }); /* its date moves by itself a little later */ p.settles = 3; return { product: said(p), userErrors: [] } }),
  productUpdate: writes.product(({ product: v }) => {
    const p = db.products.find(p => p.id === v.id)
    if ('title' in v && !v.title) return wrong("Title can't be blank")
    const no = handle(p, v, db.products)
    if (no) return no
    for (const k of ['title', 'vendor', 'productType', 'tags', 'handle', 'status']) if (k in v) p[k] = v[k]
    if (v.tags) p.tags = tags(v.tags)
    if ('descriptionHtml' in v) p.descriptionHtml = clean(v.descriptionHtml)
    if (v.seo) p.seo = { title: v.seo.title || null, description: v.seo.description || null }
    touch(p)
    return { product: said(p), userErrors: [] }
  }),
  productDelete: writes.product(({ input }) => { db.products = db.products.filter(p => p.id !== input.id); return { deletedProductId: input.id, userErrors: [] } }),
  collectionCreate: writes.product(({ collection: v }) => { const c = { __typename: 'Collection', id: gid('Collection'), title: v.title, descriptionHtml: '', handle: v.title.toLowerCase(), sortOrder: 'BEST_SELLING', seo: { title: null, description: null }, image: null, online: false, products: [], updatedAt: tick() }; db.collections.push(c); return { collection: said(c), userErrors: [] } }),
  collectionUpdate: writes.product(({ collection: v }) => {
    const c = find(v.id)
    const no = handle(c, v, db.collections)
    if (no) return no
    for (const k of ['title', 'handle', 'sortOrder', 'descriptionHtml']) if (k in v) c[k] = v[k]
    if (v.seo) c.seo = { title: v.seo.title || null, description: v.seo.description || null }
    imageOf(c, v, 'collections')
    touch(c)
    return { collection: said(c), userErrors: [] }
  }),
  collectionDelete: writes.product(({ input }) => { db.collections = db.collections.filter(p => p.id !== input.id); return { userErrors: [] } }),
  publishablePublish: writes.sales(({ id, input }) => { if (input[0].publicationId === ONLINE) touch(find(id)).online = true; return { userErrors: [] } }),
  publishableUnpublish: writes.sales(({ id, input }) => { if (input[0].publicationId === ONLINE) touch(find(id)).online = false; return { userErrors: [] } }),
  productVariantsBulkUpdate: writes.product(({ productId, variants }) => {
    const p = find(productId)
    const mine = variants.map(v => [p.variants.find(o => o.id === v.id), v])
    if (mine.some(([o]) => !o)) return wrong('Product variant does not exist', 'PRODUCT_VARIANT_DOES_NOT_EXIST')
    if (mine.some(([, v]) => v.mediaId && !p.media.some(m => m.id === v.mediaId))) return wrong('Media does not exist on the product', 'MEDIA_DOES_NOT_EXIST_ON_PRODUCT')
    for (const [o, v] of mine) {
      if ('price' in v) o.price = price(v.price)
      if ('compareAtPrice' in v) o.compareAtPrice = price(v.compareAtPrice)
      if ('barcodes' in v) o.barcodes = codes(v)
      if (v.inventoryItem && 'sku' in v.inventoryItem) o.sku = v.inventoryItem.sku
      if (v.mediaId) o.media = p.media.find(m => m.id === v.mediaId)
      touch(o)
    }
    touch(p)
    return { productVariants: mine.map(([o]) => said(o)), userErrors: [] }
  }),
  productVariantsBulkCreate: writes.product(({ productId, variants }) => {
    const p = find(productId)
    const made = []
    for (const v of variants) {
      const options = v.optionValues.map(o => [o.optionName, o.name])
      if (p.variants.some(o => o.options.every(([n, x]) => options.some(([m, y]) => n === m && x === y)))) return wrong(`The variant '${options.map(o => o[1]).join(' / ')}' already exists.`, 'VARIANT_ALREADY_EXISTS_CHANGE_OPTION_VALUE')
      for (const [n, x] of options) { const o = p.options.find(o => o.name === n); if (!o.values.includes(x)) o.values.push(x) }
      made.push(variant(p, options, { price: price(v.price), compareAtPrice: price(v.compareAtPrice ?? null), sku: v.inventoryItem?.sku ?? '', barcodes: codes(v), tracked: v.inventoryItem?.tracked ?? false, stock: 0 }))
    }
    touch(p)
    return { productVariants: made.map(said), userErrors: [] }
  }),
  productVariantsBulkDelete: writes.product(({ productId, variantsIds }) => {
    const p = find(productId)
    p.variants = p.variants.filter(v => !variantsIds.includes(v.id))
    for (const o of p.options) o.values = o.values.filter(x => p.variants.some(v => v.options.some(([n, y]) => n === o.name && x === y)))
    touch(p)
    return { userErrors: [] }
  }),
  productVariantDetachMedia: writes.product(({ variantMedia }) => { for (const v of variantMedia) find(v.variantId).media = null; return { userErrors: [] } }),
  productReorderMedia: writes.product(({ id, moves }) => {
    const p = find(id)
    for (const m of moves) { const i = p.media.findIndex(x => x.id === m.id); p.media.splice(Number(m.newPosition), 0, ...p.media.splice(i, 1)) }
    next.polls = 0
    return { job: { id: gid('Job'), done: false }, mediaUserErrors: [] }
  }),
  inventorySetQuantities: writes.stock(({ input }) => {
    for (const q of input.quantities) {
      const v = all().find(o => o.item === q.inventoryItemId)
      if (!('changeFromQuantity' in q)) return wrong('changeFromQuantity is required', 'INVALID')
      if (q.changeFromQuantity !== null && q.changeFromQuantity !== v.stock) return wrong('The quantity changed', 'CHANGE_FROM_QUANTITY_STALE')
      if (q.locationId !== WHERE) return wrong('No such place', 'INVALID_LOCATION')
      v.stock = q.quantity
    }
    return { userErrors: [] }
  }),
  pageCreate: writes.page(({ page: v }) => { const p = { __typename: 'Page', id: gid('Page'), title: v.title, body: '', handle: v.title.toLowerCase(), isPublished: v.isPublished ?? true, updatedAt: tick() }; db.pages.push(p); return { page: said(p), userErrors: [] } }),
  pageUpdate: writes.page(({ id, page: v }) => { const p = find(id); const no = handle(p, v, db.pages); if (no) return no; for (const k of ['title', 'handle', 'isPublished']) if (k in v) p[k] = v[k]; if ('body' in v) p.body = clean(v.body); touch(p); return { page: said(p), userErrors: [] } }),
  pageDelete: writes.page(({ id }) => { db.pages = db.pages.filter(p => p.id !== id); return { userErrors: [] } }),
  articleCreate: writes.article(({ article: v }) => { const p = { __typename: 'Article', id: gid('Article'), title: v.title, body: '', summary: null, tags: [], handle: v.title.toLowerCase(), isPublished: v.isPublished ?? true, author: v.author, image: null, blog: find(v.blogId), updatedAt: tick() }; db.articles.push(p); return { article: said(p), userErrors: [] } }),
  articleUpdate: writes.article(({ id, article: v }) => { const p = find(id); for (const k of ['title', 'handle', 'isPublished', 'body', 'summary', 'tags']) if (k in v) p[k] = v[k]; if (v.tags) p.tags = tags(v.tags); if (v.author) p.author = { name: v.author.name }; imageOf(p, v, 'articles'); touch(p); return { article: said(p), userErrors: [] } }),
  articleDelete: writes.article(({ id }) => { db.articles = db.articles.filter(p => p.id !== id); return { userErrors: [] } }),
  metaobjectCreate: writes.made(({ metaobject: v }) => { const m = { __typename: 'Metaobject', id: gid('Metaobject'), type: v.type, handle: `${v.type}-${last}`, status: v.capabilities?.publishable?.status ?? 'ACTIVE', values: Object.fromEntries((v.fields ?? []).map(f => [f.key, f.value])), updatedAt: tick() }; db.made.push(m); return { metaobject: said(m), userErrors: [] } }),
  metaobjectUpdate: writes.made(({ id, metaobject: v }) => { const m = find(id); for (const f of v.fields ?? []) m.values[f.key] = f.value || null; if (v.capabilities) m.status = v.capabilities.publishable.status; touch(m); return { metaobject: said(m), userErrors: [] } }),
  metaobjectDelete: writes.made(({ id }) => { db.made = db.made.filter(p => p.id !== id); return { userErrors: [] } }),
  metafieldsSet: ({ metafields }, me) => {
    if (metafields.length > 25) return wrong('Too many', 'INVALID')
    for (const m of metafields) {
      const o = find(m.ownerId)
      if (!me.scopes.includes({ Page: 'write_content', Article: 'write_content' }[o.__typename] ?? 'write_products')) denied('metafieldsSet', 'write_products')
      const old = (o.added ?? []).find(x => x.namespace === m.namespace && x.key === m.key)
      if ('compareDigest' in m && (m.compareDigest ?? null) !== (old ? digest(old.value) : null)) return wrong('The resource has been updated since it was loaded.', 'STALE_OBJECT')
      if (!m.value) return wrong("Value can't be blank", 'BLANK')
      if (m.type.endsWith('product_reference')) for (const id of m.type.startsWith('list') ? JSON.parse(m.value) : [m.value]) if (!find(id)) return wrong('Value require that you select a product.', 'INVALID_VALUE')
    }
    for (const m of metafields) { const o = touch(find(m.ownerId)); o.added = (o.added ?? []).filter(x => !(x.namespace === m.namespace && x.key === m.key)); added(o, m.namespace, m.key, m.type, m.value) }
    return { userErrors: [] }
  },
  metafieldsDelete: ({ metafields }) => { for (const m of metafields) { const o = touch(find(m.ownerId)); o.added = (o.added ?? []).filter(x => !(x.namespace === m.namespace && x.key === m.key)) } return { userErrors: [] } },
  stagedUploadsCreate: writes.file(({ input }) => ({ stagedTargets: input.map(i => ({ url: `${at}/staged`, resourceUrl: `${at}/staged/tmp/${i.filename}`, parameters: [{ name: 'key', value: `tmp/${i.filename}` }, { name: 'Content-Type', value: i.mimeType }] })), userErrors: [] })),
  fileCreate: writes.file(({ files }) => {
    const v = files[0]
    if (v.originalSource.includes('/staged/') && !uploads[v.originalSource.split('/staged/')[1]]) return wrong('No such upload', 'INVALID')
    const f = picture(v.originalSource.split('/').pop().split('?')[0], v.alt ?? '')
    f.fresh = true
    return { files: [said(f)], userErrors: [] }
  }),
  fileUpdate: writes.file(({ files }) => {
    for (const v of files) {
      const f = find(v.id)
      if (!f) return wrong('File id does not exist', 'FILE_DOES_NOT_EXIST')
      if ('alt' in v) f.alt = v.alt
      for (const id of v.referencesToAdd ?? []) if (!find(id).media.includes(f)) touch(find(id)).media.push(f)
      for (const id of v.referencesToRemove ?? []) { const p = touch(find(id)); p.media = p.media.filter(m => m !== f); for (const o of p.variants) if (o.media === f) o.media = null }
    }
    return { files: files.map(f => said(find(f.id))), userErrors: [] }
  }),
}

// ---- its pages
const cents = p => Math.round(Number(p) * 100)
const shot = m => ({ src: m.url, alt: m.alt, width: 800, height: 600, media_type: 'image', preview_image: { src: m.url } })
const seen = {
  product: p => p && { id: 1, title: p.title, handle: p.handle, url: `/products/${p.handle}`, description: p.descriptionHtml, content: p.descriptionHtml, vendor: p.vendor, type: p.productType, tags: p.tags, available: true, price: Math.min(...p.variants.map(v => cents(v.price))), price_min: Math.min(...p.variants.map(v => cents(v.price))), price_max: Math.max(...p.variants.map(v => cents(v.price))), compare_at_price: cents(p.variants[0].compareAtPrice ?? 0), images: p.media.filter(m => m.url).map(shot), media: p.media.filter(m => m.url).map(shot), featured_image: p.media[0]?.url ? shot(p.media[0]) : null, featured_media: p.media[0]?.url ? shot(p.media[0]) : null, variants: [], options: [], options_with_values: [], metafields: (p.added ?? []).reduce((o, m) => ({ ...o, [m.namespace]: { ...o[m.namespace], [m.key]: { value: m.value } } }), {}), selected_or_first_available_variant: { id: 1, price: cents(p.variants[0].price), compare_at_price: cents(p.variants[0].compareAtPrice ?? 0), available: true } },
  collection: c => c && { title: c.title, handle: c.handle, url: `/collections/${c.handle}`, description: c.descriptionHtml, products: c.products.map(seen_product => seen.product(seen_product)), products_count: c.products.length, all_products_count: c.products.length, image: c.image && { src: c.image.url } },
  page: p => p && { title: p.title, handle: p.handle, content: p.body, url: `/pages/${p.handle}` },
}
const LISTS = { product: () => db.products, collection: () => db.collections, page: () => db.pages }
const draw = drawer({ files: db.theme, at, find: (k, h) => seen[k]?.(LISTS[k]().find(o => o.handle === h)), everything: k => Object.fromEntries(LISTS[k]().map(o => [o.handle, seen[k](o)])) })
function visit(url) {
  const u = new URL(url, at)
  if (u.pathname === '/') return draw('index')
  const [, list, name] = u.pathname.split('/')
  const kind = { products: 'product', products_preview: 'product', collections: 'collection', pages: 'page' }[list]
  const o = kind && LISTS[kind]().find(o => o.handle === (name ?? u.searchParams.get('key')))
  const view = [u.searchParams.get('view') ?? o?.templateSuffix].filter(Boolean)
  return o && db.theme[`templates/${[kind, ...view].join('.')}.json`] ? draw([kind, ...view].join('.'), { [kind]: seen[kind](o), page_title: o.title }) : null
}

// ---- the line
fill(Number(process.env.MANY ?? 0))
const body = r => new Promise(done => { const all = []; r.on('data', b => all.push(b)); r.on('end', () => done(Buffer.concat(all))) })
createServer(async (r, a) => {
  const b = await body(r)
  const say = (status, v, more = {}) => { a.writeHead(status, { 'content-type': 'application/json', ...more }); a.end(JSON.stringify(v)) }
  if (r.url === '/control') {
    // `set` changes a content as someone else would; `cut` closes the line once that mutation is done, `slow` answers
    // that one asks too much, `over` takes the token of an app back.
    const c = JSON.parse(b)
    if (c.write) { for (const [n, t] of Object.entries(c.write)) if (t === null) delete db.theme[n]; else db.theme[n] = t }
    if ('closed' in c) next.closed = c.closed
    if (c.set) { const o = find(c.set) ?? all().find(o => o.title === c.set || o.sku === c.set); if (c.gone) { db.products = db.products.filter(p => p !== o); db.pages = db.pages.filter(p => p !== o) } else touch(Object.assign(o, c.with)) }
    for (const k of ['cut', 'slow', 'over', 'before']) if (k in c) next[k] = c[k]
    if (c.forget) asked = []
    return say(200, { asked, shop: JSON.parse(JSON.stringify(db, (k, v) => (['product', 'blog', 'polls', 'fresh', 'updatedAt', 'settles'].includes(k) ? undefined : v))) })
  }
  if (r.url === '/staged') {
    const words = b.toString('latin1')
    const name = /name="key"\r\n\r\n(.*)\r\n/.exec(words)?.[1]
    uploads[name] = words.includes('name="file"') && words.lastIndexOf('name="file"') > words.lastIndexOf('name="Content-Type"')
    a.writeHead(uploads[name] ? 201 : 400)
    return a.end()
  }
  if (r.url === '/admin/oauth/access_token') {
    const f = new URLSearchParams(b.toString())
    const good = f.get('grant_type') === 'client_credentials' && f.get('client_id') === 'app' && f.get('client_secret') === 's&cret'
    return good ? say(200, { access_token: 'full', scope: '', expires_in: 86399 }) : say(400, { error: 'invalid_client' })
  }
  if (r.url !== '/admin/api/2026-10/graphql.json') {
    if (next.closed && r.url !== '/password') { a.writeHead(302, { location: '/password' }); return a.end() }
    let html
    try { html = r.method === 'GET' && visit(r.url) } catch (e) { console.error(r.url, e); a.writeHead(500); return a.end() }
    a.writeHead(html ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' })
    return a.end(`${html || ''}<script>var Shopify = {}; Shopify.shop = "shoes.myshopify.com";</script>`)
  }
  const scopes = KEYS[r.headers['x-shopify-access-token']]
  if (!scopes || next.over) { next.over = false; return say(401, { errors: '[API] Invalid API key or access token' }) }
  if (next.slow) { next.slow--; return say(200, { errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }], extensions: { cost: { requestedQueryCost: 100, throttleStatus: { currentlyAvailable: 90, restoreRate: 50 } } } }) }
  const { query, variables } = JSON.parse(b)
  const doc = parse(query)
  // What Shopify is about to take away is no longer asked for.
  const bad = validate(schema, doc, [...specifiedRules, NoDeprecatedCustomRule])
  if (process.env.HEARD) appendFileSync(process.env.HEARD, `${JSON.stringify({ query, variables })}\n`)
  const op = getOperationAST(doc)
  const name = op.selectionSet.selections[0].name.value
  asked.push(name)
  if (/Quantities/.test(name) && !/@idempotent/.test(query)) bad.push(new GraphQLError('The @idempotent directive is required'))
  if (bad.length) { console.error(query, bad.map(String)); return say(200, { errors: bad.map(e => ({ message: e.message })) }) }
  if (next.before === name) { next.before = null; return r.socket.destroy() }
  const v = await execute({ schema, document: doc, rootValue: root, contextValue: { scopes }, variableValues: variables })
  if (v.errors?.some(e => !e.extensions?.code)) console.error(query, JSON.stringify(variables), v.errors.map(String))
  if (next.cut === name) { next.cut = null; return r.socket.destroy() }
  say(200, v)
}).listen(Number(port), '127.0.0.1', () => console.log(at))
