import { isEqual, omit, partition, pick } from 'es-toolkit'

/** The state before an edit, or the one after it. */
export type Side = 'before' | 'after'

/** Some fields of a record in one state: their values, and those it does not have. */
export interface FieldsState<T> {
  values: Partial<T>
  missing: (keyof T)[]
}

/** The fields that differ between two states of a record, in each of them. */
export type FieldChanges<T> = Record<Side, FieldsState<T>>

/**
 * Document fields changed outside the undo history: comment threads, frame reviews and the
 * project's memory, which an edit recorded around them must neither take back nor bring back
 * (`src/AGENTS.md`).
 */
export const OUTSIDE_HISTORY_FIELDS: ReadonlySet<string> = new Set([
  'annotationCategories',
  'comments',
  'frameReviews',
  'projectMemory'
])

function fieldsOf<T extends object>(record: T, names: (keyof T)[]): FieldsState<T> {
  const [held, missing] = partition(names, (name) => Object.hasOwn(record, name))
  return { values: structuredClone(pick(record, held)), missing }
}

/**
 * The fields that changed from one state of a record to the other, or null for none. Fields in
 * `skip` do not count.
 */
export function diffFields<T extends object>(
  previous: T,
  current: T,
  skip?: ReadonlySet<PropertyKey>
): FieldChanges<T> | null {
  const names = new Set([previous, current].flatMap(Object.keys) as (keyof T)[])
  const changed = Array.from(names).filter((name) => {
    if (skip?.has(name)) return false
    const kept = Object.hasOwn(previous, name) === Object.hasOwn(current, name)
    return !kept || !isEqual(previous[name], current[name])
  })
  if (changed.length === 0) return null
  return { before: fieldsOf(previous, changed), after: fieldsOf(current, changed) }
}

/** The record with its fields in this state. */
export function withFields<T extends object>(record: T, state: FieldsState<T> | undefined): T {
  if (!state) return record
  return omit({ ...record, ...structuredClone(state.values) }, state.missing) as T
}

/** The changes without some of the fields; null when none is left. */
export function withoutFields<T extends object>(
  changes: FieldChanges<T>,
  fields: ReadonlySet<PropertyKey>
): FieldChanges<T> | null {
  const keep = ({ values, missing }: FieldsState<T>): FieldsState<T> => ({
    values: omit(values, [...fields] as (keyof T)[]) as Partial<T>,
    missing: missing.filter((name) => !fields.has(name))
  })
  const after = keep(changes.after)
  if (Object.keys(after.values).length + after.missing.length === 0) return null
  return { before: keep(changes.before), after }
}
