import { tv } from 'tailwind-variants'

/** The images a generated one takes after, in a row that ends with a place for another. */
export const exampleImages = tv({
  slots: {
    root: 'flex flex-col gap-1.5',
    heading: 'text-xs text-muted',
    list: 'flex flex-wrap gap-2',
    item: 'relative size-16',
    image: 'size-full rounded-lg object-cover',
    remove:
      'absolute top-1 right-1 flex size-5 cursor-pointer items-center justify-center rounded-md bg-black/65 text-white outline-none hover:bg-black/80 focus-visible:ring-1 focus-visible:ring-white',
    add: 'flex size-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-dash text-2xs text-muted outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus'
  }
})
