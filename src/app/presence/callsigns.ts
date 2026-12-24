import { randomIndex } from '@kalka/scene-graph/random'

/** The first agent around a document is always Pebble, Kalka's own. */
export const DEFAULT_CALLSIGN = 'Pebble'

/** What the agents beside Pebble go by: one short word each, easy to tell apart when spoken. */
const CALLSIGNS =
  'Fern Orbit Pixel Juniper Comet Maple Nova Quill Sable Tango Willow Echo Indigo Kite Lumen Mosaic Nimbus Opal Pico Rune Sorrel Tidal Vesper Wren Zephyr Atlas Basil Cinder Dune Ember Flint'.split(
    ' '
  )

/** A name outside `taken`, random after Pebble so that two people's agents seldom share one. */
export function pickCallsign(taken: ReadonlySet<string>): string {
  if (!taken.has(DEFAULT_CALLSIGN)) return DEFAULT_CALLSIGN
  const free = CALLSIGNS.filter((callsign) => !taken.has(callsign))
  if (free.length > 0) return free[randomIndex(free.length)]
  let number = 2
  while (taken.has(`${CALLSIGNS[0]} ${number}`)) number++
  return `${CALLSIGNS[0]} ${number}`
}
