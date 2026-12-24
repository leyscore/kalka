/**
 * Pills that slide to the chosen item of a list. The easing settles like a light spring without overshooting.
 */
const glideMotion =
  'transition-[transform,width,height,opacity] duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none'

export const glidePills = {
  /** The pill behind the active item of a panel's tabs or a segmented control. */
  active: `rounded-md bg-(--pill-active-bg) shadow-(--pill-active-shadow) ${glideMotion}`,
  /** The chosen option of a segmented control: a raised chip in the track. */
  segment: `rounded-md bg-(--pill-active-bg) shadow-(--pill-active-shadow) ${glideMotion}`,
  /** The current place in a page's navigation, such as Home's sidebar: a roomier chip. */
  navActive: `rounded-lg bg-(--pill-active-bg) shadow-(--pill-active-shadow) ${glideMotion}`,
  /** The open panel in the editor's rail: grey, so color stays with the document. */
  rail: `rounded-lg bg-(--pill-active-bg) shadow-(--pill-active-shadow) ${glideMotion}`,
  /** The open row of a panel's list: the selection color. */
  selected: `rounded-lg bg-row-selected ${glideMotion}`,
  /** The current place in the app's shell sidebar: a quiet raised chip, so the page keeps the color. */
  shellActive: `rounded-lg bg-surface/10 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-surface)_8%,transparent)] ${glideMotion}`,
  /** The accent pill behind the active tool. */
  accent: `rounded-lg bg-accent ${glideMotion}`
} as const
