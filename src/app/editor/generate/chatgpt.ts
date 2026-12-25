import { mapValues, withTimeout } from 'es-toolkit'
import { toUint8Array } from 'js-base64'
import * as v from 'valibot'

import { openCodex, type Codex } from '@/app/ai/agents/codex-server'

import { withMaskShown } from './mask'
import type { DrawingSources } from './models'
import type { ImageShape } from './shapes'

/**
 * Images from the person's own ChatGPT plan. OpenAI lets their Codex make them within the plan's
 * limits, so Kalka asks the Codex installed on this computer, through the server it offers to
 * other apps, and never sees how it is signed in.
 */

const Account = v.object({ account: v.nullable(v.object({ type: v.string() })) })
const Thread = v.object({ thread: v.object({ id: v.string() }) })

const Config = v.object({
  config: v.object({ mcp_servers: v.optional(v.record(v.string(), v.unknown()), {}) })
})

const Failure = v.object({ type: v.string() })
const Item = v.object({
  item: v.looseObject({
    type: v.string(),
    /** The image in base64, in an image's item. */
    result: v.optional(v.string()),
    failure: v.nullish(Failure),
    /** What Codex says, in a message's. */
    text: v.optional(v.string())
  })
})
const Turn = v.object({
  turn: v.object({ error: v.nullish(v.object({ message: v.string() })) })
})

const DRAWER =
  'You make images for a design app. Answer every request by calling your image generation tool once, with the request as it is worded, then stop. Never read files, run commands, browse or write code. If you cannot make the image, say why in one short sentence.'

const START_PATIENCE_MS = 15_000

async function isSignedIn(codex: Codex): Promise<boolean> {
  const { account } = v.parse(Account, await codex.request('account/read', { refreshToken: false }))
  // A key of the API would be billed for each image.
  return account?.type === 'chatgpt'
}

async function withCodex<T>(ms: number, work: (codex: Codex) => Promise<T>): Promise<T> {
  const codex = await openCodex()
  try {
    return await withTimeout(() => Promise.race([work(codex), codex.exited]), ms)
  } finally {
    await codex.close()
  }
}

/** Whether Codex is on this computer and signed in with ChatGPT. */
export async function isChatGPTReady(): Promise<boolean> {
  return withCodex(START_PATIENCE_MS, isSignedIn).catch(() => false)
}

/**
 * How the drawing starts: nothing of it stays in the person's Codex, it can touch nothing, and
 * the servers, plugins and skills they gave Codex for its own work stay out of it.
 */
async function drawingThread(codex: Codex): Promise<object> {
  const { config } = v.parse(Config, await codex.request('config/read', { includeLayers: false }))
  return {
    ephemeral: true,
    sandbox: 'read-only',
    approvalPolicy: 'never',
    baseInstructions: DRAWER,
    config: {
      web_search: 'disabled',
      mcp_servers: mapValues(config.mcp_servers, () => ({ enabled: false })),
      skills: { include_instructions: false },
      features: {
        image_generation: true,
        apps: false,
        plugins: false,
        shell_tool: false,
        multi_agent: false,
        multi_agent_v2: false
      }
    }
  }
}

/** The image of a turn, once Codex has made it; what it said instead when it makes none. */
function pictureOfTurn(codex: Codex): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    let said = ''
    codex.onNotification = (method, params) => {
      if (method === 'item/completed') {
        const { item } = v.parse(Item, params)
        if (item.type === 'agentMessage') said = item.text ?? said
        if (item.type !== 'imageGeneration') return
        if (item.failure?.type === 'usageLimitExceeded') {
          reject(new Error('Your ChatGPT plan has reached its limit of images for now'))
        } else if (item.result) resolve(new Uint8Array(toUint8Array(item.result)))
      }
      if (method === 'turn/completed') {
        const { turn } = v.parse(Turn, params)
        reject(new Error(turn.error?.message ?? (said || 'ChatGPT returned no image')))
      }
    }
  })
}

export async function drawWithChatGPT(
  prompt: string,
  shape: ImageShape,
  patienceMs: number,
  sources: DrawingSources = { images: [] }
): Promise<Uint8Array<ArrayBuffer>> {
  return withCodex(patienceMs, async (codex) => {
    if (!(await isSignedIn(codex))) throw new Error('Sign in to Codex with ChatGPT first')
    const { thread } = v.parse(
      Thread,
      await codex.request('thread/start', await drawingThread(codex))
    )
    const picture = pictureOfTurn(codex)
    const shown = withMaskShown(prompt, sources)
    const text = `${shown.prompt}\n\nAspect ratio: ${shape}.`
    const asked = codex.request('turn/start', {
      threadId: thread.id,
      input: [
        ...shown.images.map((url) => ({ type: 'image', url })),
        { type: 'text', text, text_elements: [] }
      ]
    })
    // A refused turn never completes.
    return Promise.race([picture, asked.then(() => picture)])
  })
}
