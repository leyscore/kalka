import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { addAgent, followWorkingAgents } from '@/app/presence/registry'
import { appPreferences } from '@/app/settings/preferences/store'

import { closeDocuments, openDocument } from '#tests/helpers/collab/around'

let before: boolean
beforeEach(() => {
  before = appPreferences.value.chat.followAgents
  appPreferences.value.chat.followAgents = true
})
afterEach(() => {
  closeDocuments()
  appPreferences.value.chat.followAgents = before
})

test('an agent is followed from the start of its work to the end, without a word', () => {
  const { store, here, rest, goTo, followed, label } = openDocument()
  const agent = addAgent(store, 'mcp')
  expect(followed()).toBeNull()
  agent.update({ status: 'thinking', pageId: here })
  expect([followed(), label()?.auto]).toEqual([agent.id, true])
  goTo(agent)
  rest(agent)
  expect(followed()).toBeNull()
})

test('an agent the person chose is followed on, though it rests', () => {
  const { agent, rest, followAgent, followed, label } = openDocument()
  const ours = agent()
  followAgent(ours)
  expect(label()?.auto).toBe(false)
  rest(ours)
  expect(followed()).toBe(ours.id)
})

test('the view goes to the next agent at work when the first rests', () => {
  const { agent, rest, followed } = openDocument()
  const [first, second] = [agent(), agent()]
  expect(followed()).toBe(first.id)
  rest(first)
  expect(followed()).toBe(second.id)
})

test('an agent the person let go is left alone until its next piece of work', () => {
  const { agent, goTo, rest, stopFollowing, followed } = openDocument()
  const ours = agent()
  stopFollowing()
  goTo(ours, { x: 40 })
  expect(followed()).toBeNull()
  rest(ours)
  goTo(ours)
  expect(followed()).toBe(ours.id)
})

test('a person followed is not left for an agent', () => {
  const { people, followPerson, agent, followed } = openDocument()
  people({ clientId: 7 })
  followPerson(7)
  agent()
  expect(followed()).toBe(7)
})

test('turned off, no agent is followed; turned on, the one at work is', () => {
  const { store, agent, followed } = openDocument()
  appPreferences.value.chat.followAgents = false
  const ours = agent()
  expect(followed()).toBeNull()
  appPreferences.value.chat.followAgents = true
  followWorkingAgents(store)
  expect(followed()).toBe(ours.id)
})
