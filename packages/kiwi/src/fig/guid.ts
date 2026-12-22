import type { GUID } from './types'

/** The highest number a GUID's halves hold. */
const ALL_ONES = 0xffffffff

/**
 * The GUID Figma writes for "none", with every bit set: no style, no override key, or a slot that
 * keeps the content of its component.
 */
export const UNSET_GUID: Readonly<GUID> = { sessionID: ALL_ONES, localID: ALL_ONES }

export function isUnsetGuid({ sessionID, localID }: GUID): boolean {
  return sessionID === ALL_ONES && localID === ALL_ONES
}

/** The `session:local` form Figma's API and links use. */
export function guidToString({ sessionID, localID }: GUID): string {
  return `${sessionID}:${localID}`
}

/** Reads `session:local`, alone or after the prefix of a variable's or a collection's ID. */
export function stringToGuid(text: string): GUID {
  const id = text.replace(/^Variable(?:ID|CollectionId):/, '')
  const colon = id.indexOf(':')
  return {
    sessionID: Number.parseInt(id, 10),
    localID: colon === -1 ? Number.NaN : Number.parseInt(id.slice(colon + 1), 10)
  }
}

/** The GUID in a variable's plugin-facing ID, `VariableID:<session>:<local>`, or null. */
export function parseVariableId(variableId: string): GUID | null {
  const id = /VariableID:\d+:\d+/.exec(variableId)
  return id && stringToGuid(id[0])
}
