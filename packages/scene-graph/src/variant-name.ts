/** Reads the name that Figma gives a variant, such as `State=On, Size=Large`. */
export function parseVariantName(name: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const pair of name.split(',')) {
    const [property, ...value] = pair.split('=')
    // Assigned rather than built from entries, so that no property can be called __proto__.
    if (value.length > 0) values[property.trim()] = value.join('=').trim()
  }
  return values
}

/** Writes the name of the variant that has these property values. */
export function buildVariantName(values: Record<string, string>): string {
  return Object.keys(values)
    .map((property) => `${property}=${values[property]}`)
    .join(', ')
}
