import claudeCode from '@lobehub/icons-static-svg/icons/claudecode-color.svg?raw'
import codex from '@lobehub/icons-static-svg/icons/codex-color.svg?raw'
import geminiCLI from '@lobehub/icons-static-svg/icons/geminicli-color.svg?raw'

/** Each agent's own logo in its colours, as the same LobeHub drawing Settings shows in one colour. */
const LOGOS: Record<string, string> = {
  'claude-code': claudeCode,
  codex,
  'gemini-cli': geminiCLI
}

/** An agent's logo as inline SVG at a size, named "Logo" in the layers; empty when it has none. */
export function agentLogoSVG(id: string, size: number): string {
  const svg = LOGOS[id]
  if (!svg) return ''
  return svg
    .replace(/<title>.*?<\/title>/, '')
    .replace(/height="1em"/, `height="${size}"`)
    .replace(/width="1em"/, `width="${size}"`)
    .replace('<svg ', '<svg id="Logo" aria-label="Logo" ')
}
