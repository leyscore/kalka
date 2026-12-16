import dedent from 'dedent'

import type { VersionFrame, VersionSet } from './set'
import { THEME_BRIEFS } from './themes'

function frameLine(frame: VersionFrame): string {
  const target = frame.targetId === frame.id ? '' : `, change layer ${frame.targetId} in it`
  return `- "${frame.label}" (frame ${frame.id}${target}). ${THEME_BRIEFS[frame.theme]}`
}

function where(set: VersionSet): string {
  const first = set.frames.at(0)
  if (!first || set.originalId === null) {
    return 'Each frame is empty, as wide as the screen should be, and grows with its content. Write the whole design into it with write_html and parent_id set to the frame; keep the frame, its name and its place.'
  }
  if (first.targetId === first.id) {
    return 'Each frame is a copy of the screen. Rework that copy in place for its direction; keep its name, its place and its content.'
  }
  return 'Each frame is a copy of the screen. Change only the named layer in it, which is the copy of the layer the person selected, and leave the rest of the screen as it is.'
}

/**
 * What one agent is asked: the person's request, then the versions or states it makes, and the
 * ones others make at the same time, which it must leave alone.
 */
export function versionPrompt(
  request: string,
  set: VersionSet,
  mine: readonly VersionFrame[]
): string {
  const others = set.frames.filter((frame) => !mine.includes(frame))
  const states = set.kind === 'states'
  const intro = states
    ? `Kalka is making the states of this screen side by side, so the person sees each moment it goes through.`
    : `Kalka is making ${set.frames.length} versions of this request side by side, so the person can compare them and keep one.`
  const task =
    mine.length === 1
      ? 'You make this one:'
      : `You make these ${mine.length}, one after the other, finishing each before the next:`
  const rest =
    others.length === 0
      ? ''
      : `\n\nOther agents are making these at the same time; leave their frames alone:\n${others.map((frame) => `- "${frame.label}" (frame ${frame.id})`).join('\n')}`
  const differ = states
    ? 'Keep the screen recognisably the same across states: change only what the state changes.'
    : 'Make each version clearly different from the others in layout, type and colour, not only in wording. Create no other top-level frames.'
  return dedent`
    ${request}

    ---
    ${intro} ${task}
    ${mine.map(frameLine).join('\n')}

    ${where(set)} ${differ}${rest}
  `
}

/** What the person wants from a mix: the versions they picked and what they take from each. */
export function mixRequest(picked: readonly VersionFrame[], wish: string): string {
  const names = picked.map((frame) => `"${frame.label}" (frame ${frame.id})`).join(', ')
  return dedent`
    Mix these versions into a new one: ${names}. Read them first, then take from each what I ask for.
    ${wish.trim()}
  `
}

/** The person's message for states, as the conversation shows it. */
export function statesRequest(screenName: string, screenId: string): string {
  return `Make the states of the screen "${screenName}" (frame ${screenId}).`
}
