import { omit, pick } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { TokenExpression, Variable, VariableValue } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import type { VariableEdits } from './edit'

const TOKEN_FIELDS = [
  'unit',
  'expressions',
  'scopes',
  'codeSyntax',
  'description',
  'hiddenFromPublishing'
] as const satisfies readonly (keyof Variable)[]

/** The fields of a variable besides its name and its values. */
export type VariableTokenFields = Pick<Variable, (typeof TOKEN_FIELDS)[number]>

/** What a mode holds: a value, and the CSS it was written as if that says more. */
interface ModeEntry {
  value: VariableValue | undefined
  expression: TokenExpression | undefined
}

const readEntry = ({ valuesByMode, expressions }: Variable, modeId: string): ModeEntry =>
  structuredClone({ value: valuesByMode[modeId], expression: expressions?.[modeId] })

/** The record with `value` under `key`, last, or without the key when there is no value. */
function withEntry<T>(
  record: Readonly<Record<string, T>>,
  key: string,
  value: T | undefined
): Record<string, T> {
  const others = omit(record, [key])
  return value === undefined ? others : { ...others, [key]: structuredClone(value) }
}

function writeEntry(variable: Variable, modeId: string, { value, expression }: ModeEntry) {
  variable.valuesByMode = withEntry(variable.valuesByMode, modeId, value)
  const expressions = withEntry(variable.expressions ?? {}, modeId, expression)
  if (isEmptyObject(expressions)) delete variable.expressions
  else variable.expressions = expressions
}

/** Writes the fields given; one set to `undefined` is removed, or emptied for the description. */
function writeTokenFields(variable: Variable, fields: Partial<VariableTokenFields>) {
  for (const [field, value] of Object.entries<unknown>(structuredClone(fields))) {
    if (value !== undefined) Reflect.set(variable, field, value)
    else if (field === 'description') variable.description = ''
    else Reflect.deleteProperty(variable, field)
  }
}

export interface ValueUpdate {
  id: string
  modeId: string
  value: VariableValue
}

/** Variables' values in each mode, and what they mean as design tokens. */
export function createVariableValueActions(
  ctx: EditorContext,
  { edit, changeVariable }: VariableEdits
) {
  /** Sets values in one step, each with the expression `expressionFor` keeps for it. */
  function setValues(
    label: string,
    updates: readonly ValueUpdate[],
    coalesceKey: string | undefined,
    expressionFor: (
      kept: TokenExpression | undefined,
      value: VariableValue
    ) => ModeEntry['expression']
  ) {
    const changes = updates.flatMap(({ id, modeId, value }) => {
      const variable = ctx.graph.variables.get(id)
      if (!variable) return []
      const before = readEntry(variable, modeId)
      const after = structuredClone({ value, expression: expressionFor(before.expression, value) })
      return [{ id, modeId, before, after }]
    })
    if (changes.length === 0) return
    const write = (state: 'before' | 'after') => () => {
      for (const { id, modeId, [state]: entry } of changes)
        changeVariable(id, (variable) => writeEntry(variable, modeId, entry))
    }
    edit({
      label,
      coalesceKey,
      reach: () => ({ variables: changes.map(({ id }) => id) }),
      apply: write('after'),
      revert: write('before')
    })
  }

  /**
   * Changes what a variable is worth in one mode. Give the calls of one drag the same `coalesceKey`
   * to undo them at once.
   */
  function updateVariableValue(
    id: string,
    modeId: string,
    value: VariableValue,
    coalesceKey?: string
  ) {
    // An expression only survives beside a number, whose new value it then notes.
    setValues('Update variable value', [{ id, modeId, value }], coalesceKey, (kept, next) =>
      kept && typeof next === 'number' ? { ...kept, resolved: next } : undefined
    )
  }

  /**
   * Sets several variables' values in one undo step and one refresh, as a slider driving many
   * variables does on every frame of a drag. Calls that share a `coalesceKey` undo together.
   */
  function updateVariableValues(updates: readonly ValueUpdate[], coalesceKey?: string) {
    setValues('Update variable values', updates, coalesceKey, () => undefined)
  }

  /** Merges `patch` into the token fields. Pass `undefined` to empty one. */
  function updateVariableToken(id: string, patch: Partial<VariableTokenFields>) {
    const variable = ctx.graph.variables.get(id)
    if (!variable) return
    // Fields without a value count too, or undo would leave them filled.
    const unset: Partial<VariableTokenFields> = Object.fromEntries(
      TOKEN_FIELDS.map((field) => [field, undefined])
    )
    const before = { ...unset, ...structuredClone(pick(variable, TOKEN_FIELDS)) }
    const after = structuredClone(patch)
    const write = (fields: Partial<VariableTokenFields>) => () =>
      changeVariable(id, (target) => writeTokenFields(target, fields))
    edit({ label: 'Update variable token', apply: write(after), revert: write(before) })
  }

  return { updateVariableValue, updateVariableValues, updateVariableToken }
}
