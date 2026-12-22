import type {
  BehaviourBooleanControl,
  BehaviourControl,
  BehaviourNumberControl,
  BehaviourPartControl,
  BehaviourTextControl,
  useBehaviour
} from '@kalka/vue'

import type { BehaviourLabels } from './labels'

/** The edits the section makes; `useBehaviour` applies them to the selected component. */
export type BehaviourEdits = Omit<ReturnType<typeof useBehaviour>, 'active' | 'behaviour'>

/** What a row links to: a slot that draws a part, or a property that holds a value. */
export type LinkSource = 'slot' | 'variant' | 'text'

interface RowBase {
  id: string
  label: string
}

/** A row that links to a property or a slot of the component, or creates the one it lacks. */
export interface LinkRow extends RowBase {
  kind: 'link'
  source: LinkSource
  required: boolean
  propertyId: string | null
  options: BehaviourPartControl['options']
  bind: (propertyId: string) => void
  create: () => void
  /** For a value drawn by variants: which of them mean on and off. */
  sides?: { values: string[]; on: string; off: string; set: (on: string, off: string) => void }
}

/** A row that keeps numbers of its own, since a component has no number property. */
export interface RangeRow extends RowBase {
  kind: 'range'
  range: BehaviourRange
  set: (range: BehaviourRange) => void
}

export type BehaviourRange = Omit<BehaviourNumberControl, 'id' | 'type'>
export type BehaviourRow = LinkRow | RangeRow

function sides(control: BehaviourBooleanControl, edits: BehaviourEdits): LinkRow['sides'] {
  const values = control.options.find((option) => option.id === control.propertyId)?.values ?? []
  if (values.length === 0) return undefined
  return {
    values,
    on: control.on ?? '',
    off: control.off ?? '',
    set: (on, off) => edits.mapValue(control.id, { on, off })
  }
}

function valueRow(
  control: BehaviourBooleanControl | BehaviourTextControl,
  label: string,
  edits: BehaviourEdits
): LinkRow {
  const { id, options, propertyId, required } = control
  const shared = { kind: 'link', id, label, options, propertyId, required } as const
  return control.type === 'text'
    ? {
        ...shared,
        source: 'text',
        bind: (property) => edits.bindText(id, property),
        create: () => edits.createText(id, label)
      }
    : {
        ...shared,
        source: 'variant',
        bind: (property) => edits.bindValue(id, property),
        create: () => edits.createVariant(id, label),
        sides: sides(control, edits)
      }
}

function partRow(part: BehaviourPartControl, label: string, edits: BehaviourEdits): LinkRow {
  return {
    ...part,
    kind: 'link',
    source: 'slot',
    label,
    bind: (slot) => edits.bindPart(part.id, slot),
    create: () => edits.createPart(part.id, label)
  }
}

/**
 * An unlinked Disabled leaves its look to the interaction states, which add a variant for it,
 * unless the component already has a property that could hold it.
 */
function leftToStates(row: BehaviourRow, control: BehaviourControl): boolean {
  if (row.id !== 'disabled' || row.kind !== 'link' || row.propertyId) return false
  return row.options.length === 0 || !!control.states.values.disabled
}

/**
 * The rows of the section, split into those to show at once, being needed or in use, and the
 * optional rest.
 */
export function behaviourRows(
  control: BehaviourControl,
  labels: BehaviourLabels,
  edits: BehaviourEdits
): { main: BehaviourRow[]; more: BehaviourRow[] } {
  const values = control.values.map((value): BehaviourRow => {
    const label = labels.valueOf(control.kind, value.id)
    if (value.type !== 'number') return valueRow(value, label, edits)
    const { id, type: _type, ...range } = value
    return { kind: 'range', id, label, range, set: (next) => edits.setNumber(id, next) }
  })
  const parts = control.parts.map((part) => partRow(part, labels.part(part.id), edits))

  const main: BehaviourRow[] = []
  const more: BehaviourRow[] = []
  for (const row of [...values, ...parts]) {
    if (leftToStates(row, control)) continue
    const optional = row.kind === 'link' && !row.required && !row.propertyId
    ;(optional ? more : main).push(row)
  }
  return { main, more }
}
