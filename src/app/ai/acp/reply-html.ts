import * as v from 'valibot'

/**
 * Lets a connected agent stream a write_html: ACP adapters pass a tool call's input only once it
 * is complete, but the reply's text word by word. The agent writes its HTML in a fenced block of
 * its reply, which Kalka draws as it arrives, then calls write_html with `@reply:<name>` in place
 * of the HTML, and that call writes the block.
 */

/** Opens a block; the rest of its line names it and places it, as write_html would. */
export const REPLY_HTML_FENCE = '```kalka-html'
const CLOSING_FENCE = '\n```'
/** What write_html's `html` holds to write a block: `@reply`, or `@reply:<name>`. */
const REPLY_REFERENCE = /^@reply(?::([\w-]+))?$/

const coordinate = v.pipe(v.string(), v.toNumber(), v.finite())
const headerSchema = v.object({
  name: v.optional(v.pipe(v.string(), v.regex(/^[\w-]+$/))),
  parent_id: v.optional(v.string()),
  replace_id: v.optional(v.string()),
  insert_index: v.optional(v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(0))),
  x: v.optional(coordinate),
  y: v.optional(coordinate)
})
export type ReplyHTMLPlacement = Omit<v.InferOutput<typeof headerSchema>, 'name'>

/** Reads `name=hero replace_id=12:3` into the block's name and placement; unknown keys drop. */
export function readFenceHeader(line: string): { name?: string; placement: ReplyHTMLPlacement } {
  const pairs = Object.fromEntries(
    [...line.matchAll(/([\w-]+)=("[^"]*"|'[^']*'|\S+)/g)].map(([, key, value]) => [
      key,
      value.replace(/^(["'])(.*)\1$/, '$2')
    ])
  )
  const known = Object.fromEntries(
    Object.entries(pairs).filter(([key]) => key in headerSchema.entries)
  )
  const result = v.safeParse(headerSchema, known)
  if (!result.success) return { placement: {} }
  const { name, ...placement } = result.output
  return { name, placement }
}

/** Where a block is drawn while it streams, as the native chat draws a streamed write_html. */
export interface ReplyHTMLPreview {
  start(id: string): void
  delta(id: string, chunk: string): void
  finish(id: string): void
}

interface ReplyBlock {
  id: string
  name?: string
  placement: ReplyHTMLPlacement
  html: string
  complete: boolean
}

/** Blocks written and not yet claimed by a write_html call, oldest first. */
const blocks: ReplyBlock[] = []
let preview: ReplyHTMLPreview | null = null
let count = 0

function dropBlock(block: ReplyBlock): void {
  const index = blocks.indexOf(block)
  if (index !== -1) blocks.splice(index, 1)
  preview?.finish(block.id)
}

/** Drops every block not written, and the drawings of them, as a reply ends. */
export function clearReplyHTML(): void {
  for (const block of blocks.splice(0)) preview?.finish(block.id)
}

/** The longest end of `text` that could begin `marker`, held back until the next chunk decides. */
function heldTail(text: string, marker: string): number {
  for (let length = Math.min(marker.length - 1, text.length); length > 0; length--)
    if (marker.startsWith(text.slice(-length))) return length
  return 0
}

/**
 * Reads one reply's text as it streams: returns the text to show in the chat, without the HTML
 * blocks, and draws each block on the canvas as it arrives.
 */
export function createReplyHTMLReader(target: ReplyHTMLPreview) {
  preview = target
  let mode: 'text' | 'header' | 'body' = 'text'
  let pending = ''
  let block: ReplyBlock | null = null
  /** Whether the body so far ends a line, so a fence may close it next. */
  let lineStart = true

  function startBlock(header: string): void {
    const { name, placement } = readFenceHeader(header)
    count += 1
    const opened: ReplyBlock = {
      id: `reply-html-${count}`,
      name,
      placement,
      html: '',
      complete: false
    }
    // A block named again replaces the one before, which its call never wrote.
    const earlier = name ? blocks.find((candidate) => candidate.name === name) : undefined
    if (earlier) dropBlock(earlier)
    blocks.push(opened)
    block = opened
    lineStart = true
    target.start(opened.id)
    // The preview reads write_html's input as JSON, the HTML last, so it can grow as text.
    const head = JSON.stringify(placement).slice(0, -1)
    target.delta(opened.id, `${head === '{' ? '{' : `${head},`}"html":"`)
  }

  function appendBody(chunk: string): void {
    if (!block || !chunk) return
    lineStart = chunk.endsWith('\n')
    block.html += chunk
    target.delta(block.id, JSON.stringify(chunk).slice(1, -1))
  }

  /** The visible part of `chunk`. */
  function read(chunk: string): string {
    pending += chunk
    let shown = ''
    for (;;) {
      if (mode === 'text') {
        const at = pending.indexOf(REPLY_HTML_FENCE)
        if (at === -1) {
          const held = heldTail(pending, REPLY_HTML_FENCE)
          shown += pending.slice(0, pending.length - held)
          pending = pending.slice(pending.length - held)
          return shown
        }
        shown += pending.slice(0, at)
        pending = pending.slice(at + REPLY_HTML_FENCE.length)
        mode = 'header'
      } else if (mode === 'header') {
        const end = pending.indexOf('\n')
        if (end === -1) return shown
        startBlock(pending.slice(0, end))
        pending = pending.slice(end + 1)
        mode = 'body'
      } else {
        // A fence closes only at the start of a line, which the body's first line is.
        const offset = lineStart ? 1 : 0
        const close = `${lineStart ? '\n' : ''}${pending}`.indexOf(CLOSING_FENCE)
        if (close === -1) {
          const held = Math.min(
            heldTail(`${lineStart ? '\n' : ''}${pending}`, CLOSING_FENCE),
            pending.length
          )
          appendBody(pending.slice(0, pending.length - held))
          pending = pending.slice(pending.length - held)
          return shown
        }
        const end = close - offset
        appendBody(pending.slice(0, Math.max(end, 0)))
        if (block) block.complete = true
        block = null
        pending = pending.slice(end + CLOSING_FENCE.length).replace(/^[^\n]*/, '')
        mode = 'text'
      }
    }
  }

  /** The reply ended: text held back shows, and a block left open is complete as far as it got. */
  function close(): string {
    const rest = mode === 'text' ? pending : ''
    if (mode === 'body') appendBody(pending)
    if (block) block.complete = true
    block = null
    pending = ''
    mode = 'text'
    return rest
  }

  return { read, close }
}

/**
 * The write_html arguments a call names by `@reply`: the block's HTML with its placement, under
 * the call's own placement. `done` ends the block's drawing once its layers are written. Null
 * when the call carries its HTML itself.
 */
export function claimReplyHTML(
  args: Record<string, unknown>
): { args: Record<string, unknown>; done(): void } | { error: string } | null {
  const html = typeof args.html === 'string' ? args.html.trim() : ''
  const reference = REPLY_REFERENCE.exec(html)
  if (!reference) return null
  // The name is an optional group, which a match may leave undefined.
  const name = reference.at(1)
  const block = name
    ? blocks.find((candidate) => candidate.name === name)
    : blocks.find((candidate) => candidate.complete)
  if (!block?.complete || !block.html.trim())
    return {
      error: `Your message has no finished ${REPLY_HTML_FENCE} block${name ? ` named "${name}"` : ''}. Write "${REPLY_HTML_FENCE} name=${name || 'screen'}", the HTML and the closing fence as text of your message, then call write_html again with the same html. Do not pass the HTML in the call: the person would not see it being drawn.`
    }
  blocks.splice(blocks.indexOf(block), 1)
  return {
    args: { ...block.placement, ...args, html: block.html },
    done: () => preview?.finish(block.id)
  }
}
