import { tv } from 'tailwind-variants'

/**
 * A design on Home, drawn as the folder it is: a back with its tab, the sheets inside, and a front
 * that carries the name. The paper takes the main color of the design (`--folder-tint`). Under the
 * pointer the front leans forward and the sheets come up.
 */
export const folder = tv({
  slots: {
    root: 'relative isolate block aspect-[6/5] w-full [perspective:900px]',
    /** A tab of one size on every folder, then the back under it, to the full width. */
    tab: "absolute top-0 left-0 h-[15px] w-[104px] bg-[oklch(var(--folder-back)_var(--folder-tint))] [clip-path:path('M0_15V10A10_10_0_0_1_10_0H76C82_0_84.5_2.5_88_7C91.5_11.5_95_14_104_14V15Z')]",
    back: 'absolute inset-x-0 top-3.5 bottom-0 rounded-xl rounded-tl-none bg-[oklch(var(--folder-back)_var(--folder-tint))]',
    /** An empty sheet behind the design, a little askew. */
    spare:
      'absolute inset-x-4 top-6 h-1/2 origin-bottom rotate-[-1.5deg] rounded-md bg-(--folder-paper) shadow-[0_0_2px_rgb(0_0_0/0.2)] transition-transform duration-300 ease-out',
    sheet:
      'absolute inset-x-3 top-7 aspect-[16/10] overflow-hidden rounded-md bg-(--folder-sheet) shadow-[0_1px_3px_rgb(0_0_0/0.22)] transition-transform duration-300 ease-out',
    front:
      'absolute inset-x-0 bottom-0 flex h-[62px] origin-bottom items-center rounded-xl bg-[oklch(var(--folder-front)_var(--folder-tint))] px-3.5 text-left shadow-[inset_0_1px_0_var(--folder-edge),0_-3px_10px_rgb(0_0_0/0.14)] transition-transform duration-300 ease-out'
  },
  variants: {
    /** Opens under the pointer or the keyboard; a disabled folder stays shut. */
    opens: {
      true: {
        spare:
          'motion-safe:group-hover:-translate-y-2.5 motion-safe:group-hover:rotate-[-4deg] motion-safe:group-focus-visible:-translate-y-2.5',
        sheet:
          'motion-safe:group-hover:-translate-y-2 motion-safe:group-focus-visible:-translate-y-2',
        front:
          'motion-safe:group-hover:[transform:rotateX(-22deg)] motion-safe:group-focus-visible:[transform:rotateX(-22deg)]'
      }
    }
  }
})
