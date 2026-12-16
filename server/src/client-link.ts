import * as v from 'valibot'

/**
 * Client links: a prototype anyone opens in a browser without an account, as Figma's public
 * prototype links. An editor's Kalka draws each screen of a page as HTML and sends the lot; the
 * server keeps that copy with the document and serves it at `/p/<token>`, with nothing of the
 * document itself. A client who comments names themself once; the comment waits in the room's
 * comment queue (`comments.ts`) as a viewer's does, so an editor's Kalka writes it into the
 * document under the Client label, and the server keeps a copy for the link's own page.
 */

/** The most a prototype copy may weigh: its screens carry their images and fonts inline. */
export const MAX_PROTOTYPE_BYTES = 24 * 1024 * 1024
/** Parts a prototype is kept in: a Durable Object row holds at most 2 MB. */
export const PROTOTYPE_PART_BYTES = 1024 * 1024
/** The most comments one link keeps, and one client's name and text. */
export const MAX_CLIENT_COMMENTS = 500
export const MAX_CLIENT_NAME = 80
export const MAX_CLIENT_TEXT = 4000

/** A link's token: 32 letters and digits, as unguessable as a document id. */
export const CLIENT_TOKEN = /^[a-z0-9]{32}$/

export const CLIENT_LINK_SCHEMA = `
CREATE TABLE IF NOT EXISTS client_links (
  document_id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`

export const CLIENT_ROOM_SCHEMA = `
CREATE TABLE IF NOT EXISTS client_prototype (part INTEGER PRIMARY KEY, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS client_comments (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  visitor TEXT NOT NULL,
  name TEXT NOT NULL,
  screen_id TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  text TEXT NOT NULL
);
`

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(64))
const finite = v.pipe(v.number(), v.finite())
const label = v.pipe(v.string(), v.maxLength(200))

const screenSchema = v.object({
  id,
  name: label,
  width: v.pipe(finite, v.minValue(1), v.maxValue(20000)),
  height: v.pipe(finite, v.minValue(1), v.maxValue(100000)),
  html: v.string()
})

/** Where a click goes: another screen, back to the one before, or a web address. */
const linkSchema = v.object({
  screen: id,
  node: id,
  target: v.variant('kind', [
    v.object({ kind: v.literal('screen'), id }),
    v.object({ kind: v.literal('back') }),
    v.object({ kind: v.literal('url'), url: v.pipe(v.string(), v.maxLength(2000), v.regex(/^https?:\/\//i)) })
  ])
})

const cssValues = v.pipe(
  v.record(v.pipe(v.string(), v.regex(/^--[A-Za-z0-9_-]{1,120}$/)), v.pipe(v.string(), v.maxLength(400))),
  v.check((values) => Object.keys(values).length <= 400, 'Too many values.')
)

/** The live settings a designer shares (`src/app/prototype/share/tuning.ts` in Kalka). */
const rangeControl = v.object({
  type: v.optional(v.literal('range'), 'range'),
  id,
  label,
  min: finite,
  max: finite,
  step: v.pipe(finite, v.minValue(0)),
  value: finite,
  /** `hue` draws the track as the colour wheel the slider turns through. */
  track: v.optional(v.picklist(['plain', 'hue']), 'plain'),
  stops: v.pipe(v.array(v.object({ value: finite, css: cssValues })), v.minLength(1), v.maxLength(200))
})

const optionSchema = v.object({
  id,
  label,
  css: cssValues,
  /** A colour to show on a swatch: a hex, rgb() or hsl() value. */
  color: v.optional(v.pipe(v.string(), v.maxLength(80), v.regex(/^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([0-9.,%\s/-]+\))$/i)))
})

/** Colour swatches, a switch (its two options are off and on) or a list of choices. */
const optionControl = v.object({
  type: v.picklist(['swatches', 'toggle', 'choice']),
  id,
  label,
  value: id,
  options: v.pipe(v.array(optionSchema), v.minLength(2), v.maxLength(24))
})

const tuningSchema = v.object({
  controls: v.pipe(
    v.array(v.union([rangeControl, optionControl])),
    v.maxLength(20)
  ),
  presets: v.pipe(
    v.array(
      v.object({
        id,
        name: label,
        values: v.record(v.pipe(v.string(), v.maxLength(64)), v.union([finite, id]))
      })
    ),
    v.maxLength(40)
  )
})

export const ClientPrototype = v.object({
  version: v.literal(1),
  name: label,
  pageId: id,
  start: id,
  screens: v.pipe(v.array(screenSchema), v.minLength(1), v.maxLength(200)),
  links: v.pipe(v.array(linkSchema), v.maxLength(5000)),
  /** Font faces every screen uses, sent once; each screen's page gets them. */
  fonts: v.optional(v.string(), ''),
  tuning: v.optional(v.nullable(tuningSchema), null)
})
export type ClientPrototype = v.InferOutput<typeof ClientPrototype>

/** A comment a client sends from the link's page. */
export const ClientCommentRequest = v.object({
  visitor: v.pipe(v.string(), v.regex(/^[a-z0-9]{16,32}$/)),
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_CLIENT_NAME)),
  text: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_CLIENT_TEXT)),
  screenId: id,
  x: finite,
  y: finite
})
export type ClientCommentRequest = v.InferOutput<typeof ClientCommentRequest>

export interface ClientComment {
  id: string
  createdAt: number
  name: string
  screenId: string
  x: number
  y: number
  text: string
  /** Whether the person asking wrote it, so their page can say "You". */
  mine?: boolean
}

/** The user id a client's comments are stamped with, which Kalka reads as the Client label. */
export function clientUserId(visitor: string): string {
  return `client:${visitor}`
}

/**
 * The comment as the operations a viewer's Kalka would send (`comment-ops.ts` in Kalka): a new
 * thread pinned to the screen, at the point clicked, as an offset from the screen's corner.
 */
export function clientCommentOps(
  comment: { id: string; createdAt: number; screenId: string; x: number; y: number; text: string },
  pageId: string
): Uint8Array {
  const op = {
    op: 'add',
    threadId: comment.id,
    messageId: comment.id,
    anchor: { pageId, nodeId: comment.screenId, x: comment.x, y: comment.y },
    text: comment.text,
    createdAt: comment.createdAt
  }
  return new TextEncoder().encode(JSON.stringify({ ops: [op] }))
}
