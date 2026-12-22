/** `stem` itself, or the first of `stem 2`, `stem 3`, … that nothing in `used` is called. */
export function freeName(stem: string, used: readonly { name: string }[]): string {
  const isFree = (name: string) => used.every((item) => item.name !== name)
  let name = stem
  for (let count = 2; !isFree(name); count++) name = `${stem} ${count}`
  return name
}
