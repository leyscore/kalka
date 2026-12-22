import { DESIGN_BRIEF } from '@kalka/core/tools'
import { JSX_REFERENCE } from '@kalka/design-jsx'

import behavior from './system-prompt.md?raw'

/**
 * What an agent that reaches Kalka through its MCP server reads before its first message: how to
 * behave in the editor, and the design brief every MCP agent reads with get_design_guide, not
 * copied. The longer guides (process, anti-slop catalogue, styles) are read by topic with that
 * tool, since all of this is read again on each turn of a run.
 */
export const CONNECTED_AGENT_PROMPT = [behavior.trim(), DESIGN_BRIEF].join('\n\n')

/**
 * The chat's own agent also gets the scene-authoring knowledge its scripting and render tools
 * use. The reference is joined verbatim: dedenting it would flatten its indented code examples.
 */
const SYSTEM_PROMPT = [CONNECTED_AGENT_PROMPT, JSX_REFERENCE].join('\n\n')

export default SYSTEM_PROMPT
