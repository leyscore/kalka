import { colorToCSS } from '@kalka/scene-graph/color'

/** Classes and styles to compute in a real browser. */

const classes = (list: string): readonly string[] => list.split(' ')

export const tailwindCardClasses = classes(
  'w-80 h-44 p-6 flex flex-col gap-3 rounded-xl bg-white text-slate-900'
)
export const tailwindButtonClasses = classes(
  'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-slate-900 text-sm font-medium text-white'
)
export const tailwindInputClasses = classes(
  'w-80 h-10 px-3 rounded-md border border-slate-300 bg-white text-sm text-slate-900'
)
export const tailwindBadgeClasses = classes(
  'inline-flex items-center justify-center h-6 px-2.5 rounded-full bg-sky-100 text-xs font-semibold text-sky-700'
)
export const tailwindNavClasses = classes(
  'w-96 h-12 px-4 flex items-center justify-between rounded-xl border border-slate-200 bg-white'
)

const color = (r: number, g: number, b: number, a = 1) =>
  colorToCSS({ r: r / 255, g: g / 255, b: b / 255, a })

export const DOM_CSS_COLORS = { dialogShadow: color(15, 23, 42, 0.16) }

/** A bar with a badge, and a dialog with a field. */
export const fixtureMatrixHTML = `
  <header class="navbar"><b>Kalka</b><div class="end">Docs <span class="badge">Beta</span></div></header>
  <dialog class="dialog" open>
    Import from web
    <input class="input" value="https://kalka.design">
  </dialog>
`

export const fixtureMatrixCSS = `
  .navbar, .end, .dialog { display: flex }
  .navbar, .badge { align-items: center }
  .navbar { justify-content: space-between; width: 416px; height: 48px; padding: 0 16px; border-radius: 12px }
  .badge {
    display: inline-flex; justify-content: center; height: 24px; padding: 0 10px; border-radius: 9999px;
    background: ${color(224, 242, 254)}; color: ${color(3, 105, 161)}; font-size: 12px; font-weight: 600;
  }
  .dialog {
    flex-direction: column; gap: 16px; width: 360px; min-width: 320px; max-width: 420px; padding: 24px;
    box-shadow: 0 16px 40px ${DOM_CSS_COLORS.dialogShadow};
  }
  .input {
    width: 312px; height: 40px; padding: 0 12px; border: 1px solid ${color(203, 213, 225)}; border-radius: 8px;
    font-size: 14px;
  }
`
