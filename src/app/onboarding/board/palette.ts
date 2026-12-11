/**
 * The welcome's frames are drawn at night, on kalka.design's sky: deep blue, white type, the
 * mark's blue for what the person picks, and pixel creatures in the agents' colors.
 */
export const NIGHT = {
  top: '#060918',
  bottom: '#0D1846',
  ink: '#F4F6FF',
  muted: '#8E9BCB',
  faint: '#5B6797',
  line: '#1E2A5C',
  card: '#0F1A47',
  cardOn: '#16256B',
  blue: '#2F5BEA',
  blueSoft: '#7C9BFF',
  star: '#FFFFFF',
  mark: '#EFEFEC'
} as const

/** Creature colors, chosen by name so a person or an agent always gets the same one. */
export const CREATURE_COLORS = ['#FF8A4C', '#F5C04A', '#A38BFF', '#FF6FA3', '#5CCBF5'] as const

export const WELCOME_BOARD_WIDTH = 1440
export const WELCOME_BOARD_HEIGHT = 900
export const WELCOME_BOARD_GAP = 200
/** The side of one pixel of a creature drawn on a frame. */
export const CREATURE_PIXEL = 18
