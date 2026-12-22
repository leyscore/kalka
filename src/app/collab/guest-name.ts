import { randomIndex } from '@kalka/scene-graph/random'

/** The first half of a generated name, as in "Teal Fox". */
const GUEST_COLORS = [
  'Amber',
  'Azure',
  'Coral',
  'Cobalt',
  'Copper',
  'Crimson',
  'Indigo',
  'Ivory',
  'Jade',
  'Lilac',
  'Olive',
  'Ruby',
  'Saffron',
  'Scarlet',
  'Teal',
  'Violet'
] as const

const GUEST_ANIMALS = [
  'Badger',
  'Crane',
  'Dolphin',
  'Falcon',
  'Fox',
  'Gecko',
  'Heron',
  'Ibis',
  'Koala',
  'Lynx',
  'Marten',
  'Otter',
  'Panda',
  'Puffin',
  'Raven',
  'Wombat'
] as const

/** Names a person who has not entered a name. `pick` is replaced in tests to get a known result. */
export function generateGuestName(pick: (length: number) => number = randomIndex): string {
  const color = GUEST_COLORS[pick(GUEST_COLORS.length)] ?? GUEST_COLORS[0]
  const animal = GUEST_ANIMALS[pick(GUEST_ANIMALS.length)] ?? GUEST_ANIMALS[0]
  return `${color} ${animal}`
}
