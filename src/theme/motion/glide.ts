/**
 * Pills that glide between list items: a soft hover highlight, and an active pill that slides to
 * the chosen item. The easing settles like a light spring without overshooting.
 */
const glideMotion =
  'transition-[transform,width,height,opacity] duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none'

export const glidePills = {
  /** A hover highlight in menus, lists, and navigation. */
  hover: `rounded-md bg-(--pill-hover-bg) ${glideMotion}`,
  /** The highlight in a floating menu or list box, tinted against the menu's own surface. */
  menu: `rounded-md bg-(--menu-hover-bg) ${glideMotion}`,
  /** The pill behind the active item of a panel's tabs or a segmented control. */
  active: `rounded-md bg-(--pill-active-bg) shadow-(--pill-active-shadow) ${glideMotion}`,
  /** The chosen option of a segmented control: a raised chip in the track. */
  segment: `rounded-md bg-(--pill-active-bg) shadow-(--pill-active-shadow) ${glideMotion}`,
  /** The current place in a page's navigation, such as Home's sidebar: a roomier chip. */
  navActive: `rounded-lg bg-(--pill-active-bg) shadow-(--pill-active-shadow) ${glideMotion}`,
  /** The hover highlight in that navigation. */
  navHover: `rounded-lg bg-(--pill-hover-bg) ${glideMotion}`,
  /** The open panel in the editor's rail: grey, so color stays with the document. */
  rail: `rounded-lg bg-(--pill-active-bg) shadow-(--pill-active-shadow) ${glideMotion}`,
  /** The open row of a panel's list: the selection color. */
  selected: `rounded-lg bg-row-selected ${glideMotion}`,
  /** The hover highlight beside it. */
  selectedHover: `rounded-lg bg-hover ${glideMotion}`,
  /** The current place in the app's shell sidebar: a quiet raised chip, so the page keeps the color. */
  shellActive: `rounded-lg bg-surface/10 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-surface)_8%,transparent)] ${glideMotion}`,
  /** The hover highlight in that sidebar. */
  shellHover: `rounded-lg bg-surface/6 ${glideMotion}`,
  /** The accent pill behind the active tool. */
  accent: `rounded-lg bg-accent ${glideMotion}`
} as const
