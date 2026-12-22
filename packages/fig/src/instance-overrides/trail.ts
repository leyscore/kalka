import { isEqual } from 'es-toolkit/predicate'

import { leftToDecide, type Choice, type Decider } from './choices'

/** A component chosen for an instance, with what is still to be decided in it from further out. */
interface Chosen {
  componentId: string
  chosenBy: Decider
  choices: readonly Choice[]
}

interface Entered extends Chosen {
  /** The rank its layers are read from. */
  rank: number
}

/**
 * The components being read, each inside the one before. A component inside itself is no loop by
 * that alone: Figma shows it once more when an instance further out swapped it in, which the
 * component's own layers do not repeat.
 */
export class ComponentTrail {
  private readonly entered: Entered[] = []

  enter(component: Entered): void {
    this.entered.push(component)
  }

  leave(): void {
    this.entered.pop()
  }

  /** Whether showing the component here would show it again at every depth. */
  isLoop(chosen: Chosen): boolean {
    const { componentId, chosenBy } = chosen
    const last = this.entered.findLastIndex((entry) => entry.componentId === componentId)
    if (last === -1) return false
    const { rank } = this.entered[last]
    const isDecidedWithin =
      chosenBy.rank >= rank &&
      this.entered.slice(last + 1).every((entry) => entry.chosenBy.rank >= rank)
    return isDecidedWithin || this.repeats(chosen)
  }

  /**
   * Whether the same records just chose the same components twice in a row, with the same left to
   * decide. An instance that swaps its own component into itself does so in every copy, unless
   * a swap for a layer further down ends it.
   */
  private repeats(next: Chosen): boolean {
    const chosen = [...this.entered, next]
    for (let length = 1; length * 2 <= chosen.length; length++) {
      const before = chosen.slice(-length * 2, -length)
      if (chosen.slice(-length).every((entry, at) => isRepeat(entry, before[at]))) return true
    }
    return false
  }
}

function isRepeat(next: Chosen, before: Chosen): boolean {
  return (
    next.componentId === before.componentId &&
    next.chosenBy.id === before.chosenBy.id &&
    next.chosenBy.rank > before.chosenBy.rank &&
    isEqual(next.choices.map(leftToDecide), before.choices.map(leftToDecide))
  )
}
