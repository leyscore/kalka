import type { Decider } from './choices'

interface Choosing {
  componentId: string
  chosenBy: Decider
}

interface Entered extends Choosing {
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

  enter(componentId: string, rank: number, chosenBy: Decider): void {
    this.entered.push({ componentId, rank, chosenBy })
  }

  leave(): void {
    this.entered.pop()
  }

  /** Whether showing the component here would show it again at every depth. */
  isLoop(componentId: string, chosenBy: Decider): boolean {
    const last = this.entered.findLastIndex((entry) => entry.componentId === componentId)
    if (last === -1) return false
    const { rank } = this.entered[last]
    const isDecidedWithin =
      chosenBy.rank >= rank &&
      this.entered.slice(last + 1).every((entry) => entry.chosenBy.rank >= rank)
    return isDecidedWithin || this.repeats({ componentId, chosenBy })
  }

  /**
   * Whether the same records just chose the same components twice in a row, each time from
   * further in. An instance that swaps its own component into itself does so in every copy.
   */
  private repeats(next: Choosing): boolean {
    const chosen = [...this.entered, next]
    for (let length = 1; length * 2 <= chosen.length; length++) {
      const before = chosen.slice(-length * 2, -length)
      const isSame = chosen
        .slice(-length)
        .every(
          ({ componentId, chosenBy }, at) =>
            componentId === before[at].componentId &&
            chosenBy.id === before[at].chosenBy.id &&
            chosenBy.rank > before[at].chosenBy.rank
        )
      if (isSame) return true
    }
    return false
  }
}
