import type { AppComponent, PropValues } from './native'

/** The property that stands for what goes inside a component. */
export const CONTENT = 'content'

/** Words for a property that must have some: `firstName` reads `First name`. */
const worded = (name: string) => {
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** What a component is first drawn with: as little as it needs to show itself. */
export function sampleProps({ name, props, holdsContent }: AppComponent): PropValues {
  const values: PropValues = holdsContent ? { [CONTENT]: worded(name) } : {}
  for (const prop of props) {
    if (!prop.required) continue
    if (prop.kind === 'choice') values[prop.name] = prop.options[0]
    else if (prop.kind === 'text') values[prop.name] = worded(prop.name)
    else if (prop.kind === 'number') values[prop.name] = 1
    else if (prop.kind === 'flag') values[prop.name] = false
  }
  return values
}
