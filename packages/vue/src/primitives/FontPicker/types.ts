type FontPickerPart =
  | 'trigger'
  | 'content'
  | 'search'
  | 'viewport'
  | 'item'
  | 'itemMeta'
  | 'empty'
  | 'emptyAction'

/** Classes for the picker's parts. */
export type FontPickerUI = Partial<Record<FontPickerPart, string>>
