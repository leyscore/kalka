import { expect, test } from 'bun:test'

import { Agent } from '#core-tests/helpers/agent'

/** An agent before a component with a property, `Ticked`, and a frame, `Mark`. */
function atCheckbox() {
  const agent = new Agent()
  const component = agent.figma.createComponent()
  component.addComponentProperty('Ticked', 'BOOLEAN', false)
  const mark = agent.figma.createFrame()
  mark.name = 'Mark'
  component.appendChild(mark)
  const { id } = component
  return {
    agent,
    mark,
    set: (behaviour: object | null) => agent.run('set_behaviour', { id, behaviour }),
    get: () => agent.run('get_behaviour', { id })
  }
}

test('an agent makes a component work, by the names it sees, and undoes it', () => {
  const { agent, mark, set, get } = atCheckbox()
  const checkbox = { kind: 'checkbox', values: { value: 'Ticked' }, parts: { indicator: 'Mark' } }

  expect(agent.run('create_slot', { id: mark.id })).toEqual({ slot: 'Mark' })
  expect(set(checkbox)).toMatchObject({ ...checkbox, missing: [] })
  expect(get()).toMatchObject(checkbox)

  expect(set(null)).toEqual({ ok: true })
  expect(get()).toEqual({ behaviour: null })
})

test('an agent that names a property wrong is told those there are', () => {
  expect(atCheckbox().set({ kind: 'checkbox', values: { value: 'Done' } })).toEqual({
    error: 'value needs a VARIANT or BOOLEAN property named "Done"; the component has "Ticked"'
  })
})

test('an agent can ask what a component could do', () => {
  expect(JSON.stringify(new Agent().run('get_behaviour'))).toContain('"kind":"accordion"')
})
