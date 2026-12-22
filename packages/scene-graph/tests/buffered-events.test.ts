import { expect, test } from 'bun:test'

import { box, stage } from './helpers/stage'

/** A page, and the names of the layers that were announced as made on it. */
function announced(onEach: (name: string) => void = () => undefined) {
  const s = stage()
  const names: string[] = []
  const stop = s.graph.onNodeEvents({
    created: ({ name }) => {
      names.push(name)
      onEach(name)
    }
  })
  const make = (name: string) => s.draw(s.page, box(name))
  const { page, inside } = s
  return { page, inside, names, stop, make, together: s.graph.withBufferedEvents.bind(s.graph) }
}

test('what is done together is announced at the end, in order, or not at all if it fails', () => {
  const { names, make, together } = announced()
  together(() => {
    make('First')
    together(() => make('Second'))
    expect(names).toEqual([])
  })
  expect(names).toEqual(['First', 'Second'])

  const failing = () => {
    together(() => make('Unseen'))
    throw new Error('Interrupted')
  }
  expect(() => together(failing)).toThrow('Interrupted')
  expect(names).toEqual(['First', 'Second'])
})

test('a listener that fails undoes nothing, and the rest is announced all the same', () => {
  const { names, stop, make, together, inside, page } = announced((name) => {
    if (name === 'First') throw new Error('Listener')
  })
  const both = () => {
    make('First')
    make('Second')
  }
  expect(() => together(both)).toThrow('Committed graph event delivery failed')
  expect(names).toEqual(['First', 'Second'])

  stop()
  together(() => make('Third'))
  expect(inside(page)).toEqual(['First', 'Second', 'Third'])
})
