/** Reads the name that Figma gives a variant, such as `State=On, Size=Large`. */
export function parseVariantName(name: string): Record<string, string> {
  const pairs = name.split(',').flatMap((pair) => {
    const [property, ...value] = pair.split('=')
    return value.length > 0 ? [[property.trim(), value.join('=').trim()]] : []
  })
  return Object.fromEntries(pairs)
}

/** Writes the name of the variant that has these property values. */
export function buildVariantName(values: Record<string, string>): string {
  return Object.keys(values)
    .map((property) => `${property}=${values[property]}`)
    .join(', ')
}
