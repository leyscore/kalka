/** A choice in a menu: what it stands for, and its name. */
export interface Option<Value> {
  value: Value
  label: string
}

/** The choices named in `labels`, in the order they are written there. */
export function optionsOf<Value extends string>(labels: Record<Value, string>): Option<Value>[] {
  return (Object.keys(labels) as Value[]).map((value) => ({ value, label: labels[value] }))
}
