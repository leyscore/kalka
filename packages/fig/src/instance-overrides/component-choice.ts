import type { GUID } from '@kalka/kiwi/fig/codec'

import { namesOfComponent, sameGuid } from './addresses'
import { nextStep, takeStep, type Choice, type Decider } from './choices'
import type { BoundRecord } from './record'
import type { SourceIndex } from './source-index'
import { propertyAssignmentsOf, type ComponentPropAssignment } from './types'

export interface AssignmentGroup {
  readonly from: Decider
  readonly assignments: readonly ComponentPropAssignment[]
}

/** What a layer shows once everyone further out has had their say. */
export interface ComponentChoice {
  component: GUID | undefined
  /** The components it would have shown, had less been decided further out. */
  replaced: GUID[]
  chosenBy: Decider
  /** Property values from the innermost to the outermost, whose values stand. */
  groups: AssignmentGroup[]
  /** The choices for layers further down. */
  below: Choice[]
}

/**
 * Settles what a record shows. `choices` come from the innermost owner to the outermost; an
 * owner may name the layer by its own component, by the one that replaced it, or not at all when
 * the choice has come all its way.
 */
export function chooseComponent(
  index: SourceIndex,
  { saved, record, componentFrom, replaced: assignedBefore }: BoundRecord,
  self: Decider,
  choices: readonly Choice[]
): ComponentChoice {
  const original = saved.symbolData?.symbolID
  let component = record.symbolData?.symbolID
  let chosenBy = componentFrom ?? self
  const names = [...namesOfComponent(index, original), ...namesOfComponent(index, component)]
  const replaced: GUID[] = []
  const replace = (previous: GUID | undefined, next: GUID): void => {
    if (previous && !sameGuid(previous, next)) replaced.push(previous)
  }
  if (component) for (const previous of [original, ...assignedBefore]) replace(previous, component)

  const groups: AssignmentGroup[] = [{ from: self, assignments: propertyAssignmentsOf(record) }]
  const below: Choice[] = []
  for (const choice of choices) {
    const step = nextStep(choice)
    const isNamed = step !== undefined && names.some((name) => sameGuid(name, step))
    if (step && !isNamed) {
      below.push(choice)
      continue
    }
    const here = isNamed ? takeStep(choice) : choice
    if (nextStep(here)) {
      below.push(here)
      continue
    }
    if (choice.component) {
      if (!component) throw new Error('Swap target is not an instance')
      replace(component, choice.component)
      component = choice.component
      chosenBy = choice.owner
      names.push(...namesOfComponent(index, component))
    }
    if (choice.assignments.length > 0)
      groups.push({ from: choice.owner, assignments: choice.assignments })
  }
  return { component, replaced, chosenBy, groups, below }
}
