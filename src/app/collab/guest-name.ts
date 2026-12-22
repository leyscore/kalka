import { randomIndex } from '@kalka/scene-graph/random'

const GUEST_COLORS =
  'Amber Azure Coral Cobalt Copper Crimson Indigo Ivory Jade Lilac Olive Ruby Saffron Scarlet Teal Violet'.split(
    ' '
  )

const GUEST_ANIMALS =
  'Badger Crane Dolphin Falcon Fox Gecko Heron Ibis Koala Lynx Marten Otter Panda Puffin Raven Wombat'.split(
    ' '
  )

/** What a guest goes by until they set a name: a color and an animal, such as "Teal Fox". */
export function generateGuestName(pick: (length: number) => number = randomIndex): string {
  return [GUEST_COLORS, GUEST_ANIMALS].map((words) => words[pick(words.length)]).join(' ')
}
