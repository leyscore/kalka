import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { classifySampleText, type SampleKind } from './classify'
import { repeatedItems, signature, withNumber, writeDate } from './fill'

/** Rows of someone's own data, read from CSV or JSON, each a value by column. */
export interface DataTable {
  columns: string[]
  rows: Record<string, string>[]
}

/** The most rows a fill adds items for: past it, the list keeps the rows that fit. */
export const MAX_DATA_ROWS = 200

const NUMBER = /^-?\d+(\.\d+)?$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/

function cellText(value: unknown): string | null {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A record with nested objects spelled out as "author.name", lists of words joined. */
function flatten(value: Record<string, unknown>, prefix = '', into: Record<string, string> = {}) {
  for (const [key, entry] of Object.entries(value)) {
    const column = prefix ? `${prefix}.${key}` : key
    const text = cellText(entry)
    if (text !== null) into[column] = text
    else if (Array.isArray(entry)) {
      const words = entry.map(cellText)
      if (words.every((word) => word !== null)) into[column] = words.join(', ')
    } else if (isRecord(entry)) flatten(entry, column, into)
  }
  return into
}

/** The list of records in an API's answer: the answer itself, or its first list of objects. */
function recordsIn(value: unknown, depth = 0): Record<string, unknown>[] | null {
  if (Array.isArray(value)) return value.some(isRecord) ? value.filter(isRecord) : null
  if (!isRecord(value) || depth > 2) return null
  for (const entry of Object.values(value)) {
    const found = recordsIn(entry, depth + 1)
    if (found) return found
  }
  return depth === 0 ? [value] : null
}

function tableOf(rows: Record<string, string>[]): DataTable | null {
  const columns: string[] = []
  for (const row of rows)
    for (const column of Object.keys(row)) if (!columns.includes(column)) columns.push(column)
  return columns.length > 0 && rows.length > 0 ? { columns, rows } : null
}

function parseJSON(source: string): DataTable | null {
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), v.unknown()), source)
  if (!parsed.success) return null
  const records = recordsIn(parsed.output)
  return records ? tableOf(records.map((record) => flatten(record))) : null
}

/** The separator a CSV uses: the one its first line has most of. */
function delimiterOf(line: string): string {
  const counts = [',', ';', '\t', '|'].map(
    (delimiter) => [delimiter, line.split(delimiter).length] as const
  )
  return counts.toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? ','
}

/** Splits CSV into cells, with quoted cells that hold separators, quotes and line breaks. */
function csvCells(source: string, delimiter: string): string[][] {
  const lines: string[][] = []
  let line: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"' && cell === '') quoted = true
    else if (char === delimiter) {
      line.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++
      line.push(cell)
      lines.push(line)
      line = []
      cell = ''
    } else cell += char
  }
  if (cell !== '' || line.length > 0) lines.push([...line, cell])
  return lines.filter((cells) => cells.some((value) => value.trim() !== ''))
}

function parseCSV(source: string): DataTable | null {
  const firstLine = source.split(/\r?\n/, 1)[0] ?? ''
  const lines = csvCells(source, delimiterOf(firstLine))
  const header = lines.at(0)
  const body = lines.slice(1)
  if (!header || body.length === 0) return null
  const columns = header.map((name, index) => name.trim() || `Column ${index + 1}`)
  return {
    columns,
    rows: body.map((cells) =>
      Object.fromEntries(columns.map((column, index) => [column, cells[index]?.trim() ?? '']))
    )
  }
}

/** Reads pasted or downloaded data: JSON, from an API or a file, or CSV with a header row. */
export function parseDataTable(source: string): DataTable | null {
  const text = source.trim().replace(/^﻿/, '')
  if (!text) return null
  if (text.startsWith('[') || text.startsWith('{')) return parseJSON(text)
  return parseCSV(text)
}

/** One text the data can fill: the same place in every item of the list. */
export interface DataField {
  /** The text layer in the first item, which names the field. */
  nodeId: string
  name: string
  /** What it shows now, so someone can tell fields apart. */
  text: string
  kind: SampleKind | null
}

/** Where data goes: the list's items, in order, and the texts in each. */
export interface DataTarget {
  /** The items that each take a row; one when the selection is a single card or screen. */
  items: string[]
  /** The layer new items are added to, or null when items cannot be added. */
  parentId: string | null
  fields: DataField[]
}

function visibleTexts(graph: SceneGraph, node: SceneNode): SceneNode[] {
  if (!node.visible) return []
  if (node.type === 'TEXT') return [node]
  return graph.getChildren(node.id).flatMap((child) => visibleTexts(graph, child))
}

/** The list with the most items in the selection, searched from the outside in. */
function largestList(graph: SceneGraph, roots: readonly SceneNode[]) {
  let best: { parent: SceneNode; items: SceneNode[] } | null = null
  const visit = (node: SceneNode) => {
    if (!node.visible || node.type === 'TEXT') return
    for (const items of repeatedItems(graph, node))
      if (!best || items.length > best.items.length) best = { parent: node, items }
    for (const child of graph.getChildren(node.id)) visit(child)
  }
  roots.forEach(visit)
  return best as { parent: SceneNode; items: SceneNode[] } | null
}

/** Several selected layers alike, such as cards picked one by one, are the items themselves. */
function selectedItems(graph: SceneGraph, roots: readonly SceneNode[]): SceneNode[] | null {
  if (roots.length < 2) return null
  const shape = signature(graph, roots[0])
  return roots.every((node) => signature(graph, node) === shape) ? [...roots] : null
}

/** What filling the selection with data rows would fill, or null when it holds no text. */
export function dataTarget(graph: SceneGraph, rootIds: readonly string[]): DataTarget | null {
  const roots = rootIds.flatMap((id) => graph.getNode(id) ?? [])
  if (roots.length === 0) return null
  const chosen = selectedItems(graph, roots)
  const list = chosen ? null : largestList(graph, roots)
  const items = chosen ?? list?.items ?? roots.slice(0, 1)
  const first = items.at(0)
  if (!first) return null
  const texts = visibleTexts(graph, first)
  if (texts.length === 0) return null
  const sameParent = items.every((item) => item.parentId === first.parentId)
  return {
    items: items.map((item) => item.id),
    parentId: items.length > 1 && sameParent ? first.parentId : null,
    fields: texts.map((node) => ({
      nodeId: node.id,
      name: node.name,
      text: node.text.trim(),
      kind: classifySampleText(node)
    }))
  }
}

/** Column names that say what a kind of text holds, in English and French. */
const COLUMN_HINTS: Partial<Record<SampleKind, RegExp>> = {
  person:
    /^(name|full_?name|author|user(_?name)?|customer|client|owner|member|nom|auteur|first_?name)$/,
  email: /e-?mail|courriel/,
  url: /url|link|lien|website|site|href/,
  username: /handle|username|login|pseudo/,
  phone: /phone|tel|mobile/,
  code: /^(id|code|ref|reference|number|order|sku)$/,
  price: /price|prix|amount|montant|cost|co[uû]t|total|tarif/,
  percent: /percent|pourcent|rate|ratio|change|taux/,
  rating: /rating|score|stars?|note|[ée]toiles?/,
  stars: /rating|stars?|note|[ée]toiles?/,
  date: /date|created|updated|published|_at$|^at$|day|jour/,
  relative: /date|created|updated|published|_at$|ago/,
  time: /time|heure|hour/,
  count: /count|quantity|qty|stock|likes|views|followers|comments|reviews|nombre|qt[ée]/,
  company: /company|entreprise|soci[ée]t[ée]|organi[sz]ation|brand|marque|vendor/,
  job: /role|job|position|poste|fonction|occupation/,
  city: /city|ville|location|lieu|address|adresse|country|pays/,
  status: /status|statut|state|[ée]tat|stage|tag/,
  title: /title|titre|name|nom|product|produit|label|heading|subject|sujet/,
  description: /desc|summary|r[ée]sum[ée]|excerpt|body|content|contenu|text|about|bio|details/,
  review: /review|avis|comment|commentaire|feedback|quote|testimonial|body|text/
}

const NUMERIC = new Set<SampleKind>(['price', 'count', 'rating', 'percent'])

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')

/** How well the layer's own name fits a column: "Seller" for "seller". */
function nameScore(field: DataField, name: string, path: string): number {
  const layer = normalize(field.name)
  if (!layer || layer === normalize(field.text)) return 0
  if (layer === name || layer === path) return 6
  return name.length > 2 && layer.includes(name) ? 2 : 0
}

/** How well what the text holds fits the column's name: "price" for "$29.00". */
function kindScore(field: DataField, name: string, path: string): number {
  const hint = field.kind ? COLUMN_HINTS[field.kind] : undefined
  if (hint?.test(name)) return 4
  if (hint?.test(path)) return 2
  return field.text && normalize(field.text) === name ? 3 : 0
}

/** How well the column's values look like the text: a number for a price, a date for a date. */
function valueScore(field: DataField, sample: string): number {
  if (!field.kind || !sample) return 0
  const shape = classifySampleText({ text: sample, name: '' })
  const dated = field.kind === 'date' && ISO_DATE.test(sample) ? 2 : 0
  if (shape === field.kind) return 2 + dated
  if (!NUMERIC.has(field.kind)) return dated
  if (shape && NUMERIC.has(shape)) return 1
  return NUMBER.test(sample.replace(/[^\d.-]/g, '') || 'x') ? 0 : -2
}

/** How well a column fits a field, from 0 for not at all. */
function columnScore(field: DataField, column: string, sample: string): number {
  const name = normalize(column.split('.').at(-1) ?? column)
  const path = normalize(column)
  return nameScore(field, name, path) + kindScore(field, name, path) + valueScore(field, sample)
}

/**
 * The column each field shows, found by the layer's name, what its text holds and what the
 * column's values look like: "author" fills the text that reads "John Doe". Each column fills one
 * field at most; a field nothing fits, such as a button's label, keeps its text.
 */
export function matchDataColumns(target: DataTarget, table: DataTable): Map<string, string | null> {
  const sample = (column: string) => table.rows.find((row) => row[column])?.[column] ?? ''
  const pairs = target.fields.flatMap((field) =>
    table.columns.map((column) => ({
      field: field.nodeId,
      column,
      score: columnScore(field, column, sample(column))
    }))
  )
  const matched = new Map<string, string | null>(target.fields.map((field) => [field.nodeId, null]))
  const used = new Set<string>()
  for (const pair of pairs.toSorted((a, b) => b.score - a.score)) {
    if (pair.score < 3 || used.has(pair.column) || matched.get(pair.field)) continue
    matched.set(pair.field, pair.column)
    used.add(pair.column)
  }
  return matched
}

/** A value written the way the design writes it: "49" in "$29.00" gives "$49.00". */
export function formatDataValue(value: string, field: DataField, locale = 'en'): string {
  const trimmed = value.trim()
  if (field.kind && NUMERIC.has(field.kind) && NUMBER.test(trimmed))
    return withNumber(field.text, () => Number(trimmed))
  if (field.kind === 'date' && ISO_DATE.test(trimmed)) {
    const date = new Date(trimmed)
    if (!Number.isNaN(date.getTime())) return writeDate(field.text, date, locale)
  }
  return trimmed
}

/** The texts at the same places in another item: its own author, price and title. */
export function itemFieldNodes(
  graph: SceneGraph,
  itemId: string,
  target: DataTarget
): (string | null)[] {
  const item = graph.getNode(itemId)
  const texts = item ? visibleTexts(graph, item) : []
  return target.fields.map((_field, index) => texts[index]?.id ?? null)
}
