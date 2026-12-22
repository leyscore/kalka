/** The messages of a set that are plain text, not made from a count or a name. */
type TextKey<Messages> = {
  [Key in keyof Messages]: Messages[Key] extends string ? Key : never
}[keyof Messages]

/** The choices of a select or a segmented control: each value, with the message that names it. */
export function namedChoices<Messages extends object, Value extends string>(
  messages: Messages,
  names: Record<Value, TextKey<Messages>>
): { value: Value; label: string }[] {
  return (Object.keys(names) as Value[]).map((value) => ({
    value,
    label: String(messages[names[value]])
  }))
}
