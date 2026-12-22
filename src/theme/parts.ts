import type { ClassValue } from 'tailwind-variants'

/** What a part adds for each choice of a look, such as `{ active: { true: 'bg-hover' } }`. */
type Reactions = Record<string, Record<string, ClassValue>>

/**
 * One element of a component, described in one place: the classes it always has and, where a look
 * of the component changes it, what each choice adds.
 */
export type Part = ClassValue | { base?: ClassValue; on: Reactions }

/** The looks any of the parts reacts to. */
type Looks<Parts> = {
  [Name in keyof Parts]: Parts[Name] extends { on: infer On } ? keyof On : never
}[keyof Parts]
/** What can be chosen for one look, gathered from every part that reacts to it. */
type Choices<Parts, Look extends PropertyKey> = {
  [Name in keyof Parts]: Parts[Name] extends { on: infer On }
    ? Look extends keyof On
      ? keyof On[Look]
      : never
    : never
}[keyof Parts]
type ChoiceValue<Choice> = Choice extends 'true' | 'false' ? boolean : Choice

type Defaults<Parts> = { readonly [Look in Looks<Parts>]?: ChoiceValue<Choices<Parts, Look>> }

/** The theme `tv()` reads, with the parts as its slots and the looks as its variants. */
export interface PartsTheme<Parts, Chosen> {
  slots: { [Name in keyof Parts]: ClassValue }
  variants: {
    [Look in Looks<Parts>]: {
      [Choice in Choices<Parts, Look>]: { [Name in keyof Parts]?: ClassValue }
    }
  }
  defaultVariants: Chosen
}

function reacts(part: Part): part is Exclude<Part, ClassValue> {
  return typeof part === 'object' && part !== null && 'on' in part
}

/**
 * A component's theme written part by part, so everything that shapes an element is read in one
 * place. `defaults` names the look a component has when its owner chooses none. Where two looks
 * set the same property, the one listed later in `defaults`, or met later in the parts, wins.
 */
export function parts<
  const Parts extends Record<string, Part>,
  const Chosen extends Defaults<Parts> = Record<never, never>
>(described: Parts, defaults?: Chosen): PartsTheme<Parts, Chosen> {
  const slots: Record<string, ClassValue> = {}
  const variants: Record<string, Record<string, Record<string, ClassValue>>> = {}
  for (const look of Object.keys(defaults ?? {})) variants[look] = {}
  for (const [name, part] of Object.entries<Part>(described)) {
    if (!reacts(part)) {
      slots[name] = part
      continue
    }
    slots[name] = part.base
    for (const [look, choices] of Object.entries(part.on)) {
      const styled = (variants[look] ??= {})
      for (const [choice, classes] of Object.entries(choices)) {
        styled[choice] = { ...styled[choice], [name]: classes }
      }
    }
  }
  // Built name by name above, which the mapped types of the result cannot follow.
  return { slots, variants, defaultVariants: defaults ?? {} } as PartsTheme<Parts, Chosen>
}
