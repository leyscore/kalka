// What the app and the process that runs a project's components say to each other.

export type Framework = 'react' | 'vue'

interface PropBase {
  name: string
  required: boolean
  /** What the component takes when nothing is said. */
  fallback?: string | number | boolean
}

/** A property of a component that someone can set. */
export type ComponentProp = PropBase &
  ({ kind: 'choice'; options: string[] } | { kind: 'flag' | 'text' | 'number' | 'other' })

export interface AppComponent {
  /** Its file from the root of the project, and the name it is exported by. */
  id: string
  name: string
  file: string
  props: ComponentProp[]
  /** Whether something goes inside it: `children` in React, a slot in Vue. */
  holdsContent: boolean
}

export interface AppProject {
  name: string
  framework: Framework
  /** Whether its elements are styled by Tailwind's classes. */
  hasTailwind: boolean
  /** The colors its classes can name, by name. */
  colors: Record<string, string>
  components: AppComponent[]
}

/** An element of a file: the marks a rendered element carries name these. */
export interface ElementPlace {
  file: string
  /** Where its tag starts in the file. */
  start: number
}

/** A change of an element's look or words, to write into the project. */
export interface SourceChange {
  /** The places in the code the element comes from, the innermost first. */
  marks: number[]
  /** The component on the canvas, whose own file is written rather than one it uses. */
  component: string
  /** The classes the element was drawn with. */
  classes: string[]
  /** Classes to take away and to add, for an element styled by utilities. */
  utilities?: { remove: string[]; near: string[]; add: string[] }
  /** Declarations to set, for one styled by the project's own rules or by nothing. */
  declarations?: { name: string; value: string }[]
  /** The selector of the rule that says the declarations now. */
  rule?: string
  words?: { from: string; to: string }
}

export type Refusal =
  /** The words or classes are computed, so no text of the project says them. */
  | 'computed'
  /** The file changed since the component was drawn. */
  | 'outdated'

/** A line of the project that a change wrote. */
export interface WrittenLine {
  file: string
  line: number
  before: string
  after: string
}

/** What was written, with the number that `swap` puts it back by. */
export type WriteAnswer = { refused: Refusal } | { id: number; lines: WrittenLine[] }

export interface HostRequests {
  open: { args: { root: string }; answer: AppProject & { address: string } }
  /** The project's components again, after its files changed. */
  list: { args: object; answer: { components: AppComponent[] } }
  write: { args: { changes: SourceChange[] }; answer: WriteAnswer }
  /** Puts files back as they were, or as written again, unless they changed since. */
  swap: { args: { written: number; to: 'before' | 'after' }; answer: { done: boolean } }
}

export type HostRequest = {
  [K in keyof HostRequests]: { id: number; type: K } & HostRequests[K]['args']
}[keyof HostRequests]

export type HostMessage =
  | { id: number; answer: unknown }
  | { id: number; error: string }
  /** Files of the project changed, by the person or their tools. */
  | { changed: string[] }
