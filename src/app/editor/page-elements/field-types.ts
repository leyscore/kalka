import type { PageField } from '@kalka/core/editor'

/** The types offered for an `<input>`, each with the message that names it. */
const INPUT_TYPES = {
  text: 'fieldTypeText',
  email: 'fieldTypeEmail',
  password: 'fieldTypePassword',
  number: 'fieldTypeNumber',
  tel: 'fieldTypeTel',
  url: 'fieldTypeURL',
  search: 'fieldTypeSearch',
  date: 'fieldTypeDate',
  time: 'fieldTypeTime',
  checkbox: 'fieldTypeCheckbox',
  radio: 'fieldTypeRadio',
  range: 'fieldTypeRange',
  color: 'fieldTypeColor',
  file: 'fieldTypeFile'
} as const

const BUTTON_TYPES = {
  submit: 'fieldTypeSubmit',
  reset: 'fieldTypeReset',
  button: 'fieldTypeButton'
} as const

type TypeMessage =
  | (typeof INPUT_TYPES)[keyof typeof INPUT_TYPES]
  | (typeof BUTTON_TYPES)[keyof typeof BUTTON_TYPES]

const isButton = ({ tag, type }: PageField) => tag === 'button' || type in BUTTON_TYPES

/** The types a control can change to; none for a text area or a drop-down. */
export function fieldTypes(field: PageField, names: Record<TypeMessage, string>) {
  if (field.tag !== 'input' && field.tag !== 'button') return []
  const types: Record<string, TypeMessage> = isButton(field) ? BUTTON_TYPES : INPUT_TYPES
  const offered = Object.entries(types).map(([value, name]) => ({ value, label: names[name] }))
  // One written by hand that is not in the list, such as `month`, still shows.
  return field.type in types ? offered : [{ value: field.type, label: field.type }, ...offered]
}

const PLACEHOLDER_TYPES = new Set(['text', 'email', 'password', 'number', 'tel', 'url', 'search'])
const RANGE_TYPES = new Set(['number', 'range', 'date', 'time'])
const TICKED_TYPES = new Set(['checkbox', 'radio'])

/** Which settings a control has. */
export function fieldSettings(field: PageField) {
  const { tag, type } = field
  const isInput = tag === 'input'
  const isTicked = isInput && TICKED_TYPES.has(type)
  return {
    isButton: isButton(field),
    isTicked,
    hasPlaceholder: tag === 'textarea' || (isInput && PLACEHOLDER_TYPES.has(type)),
    // What a button says is typed on the canvas, and no page can fill in a file.
    hasValue: tag === 'textarea' || (isInput && type !== 'file'),
    hasRange: isInput && RANGE_TYPES.has(type),
    canRequire: !isButton(field) && !(isInput && (type === 'range' || type === 'color')),
    hasOptions: tag === 'select'
  }
}
