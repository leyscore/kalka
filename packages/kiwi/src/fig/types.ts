/**
 * Optional fields that share a type, by name. Records of the format have hundreds of fields,
 * nearly all of them left out where they hold their default, so they are declared by what they
 * hold.
 */
export type Optional<Value, Names extends string> = { [Name in Names]?: Value }

/** What names a record: the session that made it, and its number within that session. */
export type GUID = Record<'sessionID' | 'localID', number>

/** Channels from 0 to 1. */
export type Color = Record<'r' | 'g' | 'b' | 'a', number>

export type Vector = Record<'x' | 'y', number>

/** The first two rows of an affine transform. */
export type Matrix = Record<`m${0 | 1}${0 | 1 | 2}`, number>

/** How a layer's video plays (`VideoPlayback`); times are whole milliseconds of the clip. */
export interface KiwiVideoPlayback extends Optional<
  boolean,
  'autoplay' | 'mediaLoop' | 'muted' | 'showControls'
> {
  startTimeMs?: number
  /** 0 plays to the end of the clip. */
  endTimeMs?: number
}
