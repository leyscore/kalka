/**
 * The words the themes are written with: the arrangements and type styles that come back across
 * the app. A part names the ones it uses and adds only what is its own.
 */

/** Children side by side on one line. */
export const row = 'flex items-center'
/** Children under one another. */
export const column = 'flex flex-col'
/** A single child, such as an icon, in the middle. */
export const centered = 'flex items-center justify-center'

/** Takes the room its neighbours leave, and may shrink below its content. */
export const fills = 'min-w-0 flex-1'
/** One line, cut with an ellipsis. */
export const clipped = 'min-w-0 truncate'

/** The panel's text sizes, from a field's label down to the smallest note. */
export const labelText = 'text-[11px]'
export const noteText = 'text-[10px]'

/** The thin focus outline of panel rows and small controls. */
export const focusRing = 'outline-none focus-visible:ring-1 focus-visible:ring-panel-focus'
/** The stronger outline of buttons and other controls that stand on their own. */
export const accentRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50'

/** The check in the margin left of a list's chosen option. */
export const optionCheck = 'absolute left-1.5 inline-flex items-center justify-center'
/** An option that cannot be chosen. */
export const optionOff = 'data-[disabled]:pointer-events-none data-[disabled]:opacity-50'
/** The search glyph inside the left edge of a list's search field. */
export const searchGlyph = 'pointer-events-none absolute left-2 text-muted'
/** The bare field beside that glyph; the box around it draws the edge. */
export const searchEntry =
  'h-full bg-transparent pr-2 pl-7 text-surface outline-none placeholder:text-muted'
