import { expect, test } from 'bun:test'

import { createNodeAction, createPrototypeTransition } from '@kalka/scene-graph'

import {
  addElse,
  addElseIf,
  changeActionKind,
  changeAnimation,
  changeTrigger,
  keyCodesLabel,
  pressedKeyCodes,
  startingCondition,
  type ActionDefaults
} from '@/app/prototype/edit'

const emptyDocument: ActionDefaults = {
  variables: [],
  collections: [],
  videoId: null,
  reaches: () => true
}
const yes = { type: 'VALUE', value: true } as const
const noKeys = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }

test('an action keeps its animation, and its destination where the new kind can go there', () => {
  const action = {
    ...createNodeAction('about', 'NAVIGATE'),
    transition: createPrototypeTransition()
  }

  expect(changeActionKind(action, 'OVERLAY', emptyDocument)).toMatchObject({
    navigation: 'OVERLAY',
    destinationId: 'about',
    transition: action.transition
  })
  expect(
    changeActionKind(action, 'SCROLL_TO', { ...emptyDocument, reaches: () => false })
  ).toMatchObject({
    navigation: 'SCROLL_TO',
    destinationId: null,
    transition: action.transition
  })
})

test('new actions start from what the document has', () => {
  const action = createNodeAction(null, 'NAVIGATE')
  const document: ActionDefaults = {
    ...emptyDocument,
    collections: [{ id: 'theme', modes: [{ modeId: 'light' }, { modeId: 'dark' }] }],
    videoId: 'clip'
  }

  expect(changeActionKind(action, 'SET_VARIABLE_MODE', document)).toEqual({
    type: 'SET_VARIABLE_MODE',
    collectionId: 'theme',
    modeId: 'light'
  })
  expect(changeActionKind(action, 'SET_VARIABLE_MODE', emptyDocument)).toMatchObject({
    collectionId: null,
    modeId: null
  })
  expect(changeActionKind(action, 'UPDATE_MEDIA_RUNTIME', document)).toMatchObject({
    destinationId: 'clip',
    mediaAction: 'TOGGLE_PLAY_PAUSE'
  })
})

test('a condition starts on the first boolean variable', () => {
  const variables = [
    { id: 'count', type: 'FLOAT' },
    { id: 'open', type: 'BOOLEAN' }
  ] as const

  expect(startingCondition(variables)).toEqual({
    type: 'EXPRESSION',
    operator: 'EQUALS',
    operands: [{ type: 'VARIABLE', variableId: 'open' }, yes]
  })
  expect(startingCondition([])).toEqual(yes)
})

test('the Else stays last and is added once', () => {
  const ifBlock = { condition: yes, actions: [] }
  const withElse = addElse([ifBlock])

  expect(withElse.map(({ condition }) => condition)).toEqual([yes, null])
  expect(addElse(withElse)).toEqual(withElse)
  expect(addElseIf(withElse, yes).map(({ condition }) => condition)).toEqual([yes, yes, null])
  // An If whose condition was cleared is still the If.
  expect(addElseIf([{ condition: null, actions: [] }], yes)).toHaveLength(2)
  expect(addElseIf([{ condition: null, actions: [] }], yes)[1].condition).toEqual(yes)
})

test('Instant removes the transition, and another animation keeps its duration', () => {
  const action = {
    ...createNodeAction('about', 'NAVIGATE'),
    transition: { ...createPrototypeTransition(), duration: 1.25 }
  }

  expect(changeAnimation(action, 'INSTANT').transition).toBeNull()
  expect(changeAnimation(action, 'DISSOLVE').transition).toMatchObject({
    type: 'DISSOLVE',
    duration: 1.25
  })
})

test('a trigger takes only the timing it reads', () => {
  const reaction = {
    trigger: { type: 'ON_CLICK', delay: 0, keyCodes: [] },
    actions: [createNodeAction('about', 'NAVIGATE')]
  } as const
  const start = { trigger: { ...reaction.trigger, keyCodes: [] }, actions: [...reaction.actions] }

  const media = changeTrigger(start, 'ON_MEDIA_HIT')
  expect(media.trigger).toMatchObject({ type: 'ON_MEDIA_HIT', delay: 0, mediaHitTime: 0 })
  const delayed = changeTrigger(media, 'AFTER_TIMEOUT')
  expect(delayed.trigger).toMatchObject({ type: 'AFTER_TIMEOUT', delay: 0.8 })
  expect(delayed.trigger).not.toHaveProperty('mediaHitTime')
  expect(delayed.actions).toEqual(start.actions)
})

test('a pressed key is kept with its modifiers and read back by name', () => {
  expect(pressedKeyCodes({ ...noKeys, keyCode: 75, metaKey: true, shiftKey: true })).toEqual([
    16, 91, 75
  ])
  expect(pressedKeyCodes({ ...noKeys, keyCode: 16, shiftKey: true })).toEqual([16])
  expect(keyCodesLabel([16, 91, 75])).toBe('Shift+Cmd+K')
})
