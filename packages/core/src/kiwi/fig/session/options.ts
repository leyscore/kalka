import type { DocumentAssemblyOptions } from '@kalka/fig'

/** What a file can hold that no longer leads anywhere, and what the reader calls when it does. */
const LOOSE_ENDS = {
  property: 'onUnresolvedProperty',
  assignment: 'onUnresolvedAssignment',
  binding: 'onUnresolvedBinding',
  component: 'onMissingComponent',
  'slot-content': 'onMissingSlotContent'
} as const satisfies Record<string, keyof DocumentAssemblyOptions>

type LooseEnds = typeof LOOSE_ENDS
type Reported<Kind extends keyof LooseEnds> = Parameters<
  NonNullable<DocumentAssemblyOptions[LooseEnds[Kind]]>
>[0]

/** A saved record that the reader could not use, and left out rather than refuse the file. */
export type FigReaderDiagnostic = {
  [Kind in keyof LooseEnds]: { kind: Kind; diagnostic: Reported<Kind> }
}[keyof LooseEnds]

/** What each list holds, to tell a record left out again from a new one. */
const listed = new WeakMap<FigReaderDiagnostic[], Set<string>>()

function listOnce(list: FigReaderDiagnostic[], entry: FigReaderDiagnostic): void {
  const known = listed.get(list) ?? new Set(list.map((other) => JSON.stringify(other)))
  listed.set(list, known)
  const words = JSON.stringify(entry)
  if (known.has(words)) return
  known.add(words)
  list.push(entry)
}

/**
 * Reads a file as Figma saves it, and lists in `list` what had to be left out.
 *
 * Figma does not clean up after a deletion: overrides and bindings stay for layers that are gone,
 * and instances for components that are. Nothing says what should replace them, so the record is
 * left out, the instance stays without layers, and a slot shows what its component has in it. An
 * address that could mean several layers is another matter: it was misread, and still fails.
 *
 * A file is read several times, to open it, to load a page again and to save, each time into the
 * same list.
 */
export function readerSessionOptions(list: FigReaderDiagnostic[]): DocumentAssemblyOptions {
  return {
    derivedBounds: true,
    [LOOSE_ENDS.property]: (diagnostic) => listOnce(list, { kind: 'property', diagnostic }),
    [LOOSE_ENDS.assignment]: (diagnostic) => listOnce(list, { kind: 'assignment', diagnostic }),
    [LOOSE_ENDS.binding]: (diagnostic) => listOnce(list, { kind: 'binding', diagnostic }),
    [LOOSE_ENDS.component]: (diagnostic) => listOnce(list, { kind: 'component', diagnostic }),
    [LOOSE_ENDS['slot-content']]: (diagnostic) =>
      listOnce(list, { kind: 'slot-content', diagnostic })
  }
}
