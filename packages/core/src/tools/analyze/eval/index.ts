import * as v from 'valibot'

import { text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

import { compileScript } from './wrap'

export const evalCode = defineTool({
  name: 'eval',
  description:
    'Run a script on the document, for what no other tool does. `figma` is the whole Figma Plugin API. `kalka` has what Figma lacks: slots (`kalka.createSlot`) and component behaviours (`kalka.setBehaviour`, `kalka.getBehaviour`, `kalka.behaviourKinds`). What the script returns is the answer.',
  execution: RUN.editAsync,
  capabilities: ['document:read', 'document:write', 'code:execute'],
  availability: 'eval',
  input: v.strictObject({ code: text('The script, in JavaScript; it may await') }),

  execute: async (figma, { code }) => {
    const result: unknown = await compileScript(code)(figma)
    // `null` is a result, such as a lookup that found nothing; only nothing returned is not.
    if (result === undefined) return { ok: true, message: 'Code executed (no return value)' }
    // JSON has no text for these; their description is the closest.
    if (typeof result === 'function' || typeof result === 'symbol') return String(result)
    // Callers read a result as JSON: MCP and the CLI print it, and the AI chat's model takes
    // nothing else. So a script gets back what printing shows: nodes, even inside objects, as
    // their JSON, `NaN` as null, and a `Map` as `{}`.
    const json = JSON.stringify(result)
    return JSON.parse(json) as unknown
  }
})
