import { afterEach, describe, expect, test } from 'bun:test'

import { workingDay } from '@/app/automatic-agents/day'
import {
  agentNameOf,
  agentsFor,
  automaticAgents,
  isNameTaken,
  parseAutomaticAgents,
  removeAutomaticAgent,
  saveAutomaticAgent,
  type AutomaticAgent
} from '@/app/automatic-agents/settings'

const reader: AutomaticAgent = {
  id: 'a1',
  name: 'Relecteur',
  when: 'ready',
  access: 'look',
  task: 'Check the contrast'
}

afterEach(() => {
  automaticAgents.value = []
})

describe('automatic agents', () => {
  test('one that cannot be read never costs the others', () => {
    const broken = [{ ...reader, id: 'a2', when: 'hourly' }, { ...reader, name: 'two words' }, 4]
    expect(parseAutomaticAgents(JSON.stringify([reader, ...broken]))).toEqual([reader])
    expect(parseAutomaticAgents('not json')).toEqual([])
    expect(parseAutomaticAgents('{}')).toEqual([])
  })

  test('the model and the Internet access picked for one are kept', () => {
    const own: AutomaticAgent = { ...reader, modelId: 'model-b', web: 'off' }
    expect(parseAutomaticAgents(JSON.stringify([own]))).toEqual([own])
    expect(parseAutomaticAgents(JSON.stringify([{ ...own, web: 'sometimes' }]))).toEqual([])
  })

  test('a name becomes one an @mention can carry', () => {
    expect(agentNameOf('  Text checker! ')).toBe('Text-checker')
    expect(agentNameOf('1st Éditeur')).toBe('st-Éditeur')
    expect(agentNameOf('***')).toBe('')
    expect(agentNameOf('a'.repeat(40))).toHaveLength(24)
  })

  test('saving adds an agent, then replaces it in its place', () => {
    saveAutomaticAgent(reader)
    saveAutomaticAgent({ ...reader, id: 'a2', name: 'Gardien', when: 'request' })
    saveAutomaticAgent({ ...reader, when: 'morning' })
    expect(automaticAgents.value.map(({ id }) => id)).toEqual(['a1', 'a2'])
    expect(agentsFor('morning').map(({ name }) => name)).toEqual(['Relecteur'])
    expect(agentsFor('ready')).toEqual([])
    removeAutomaticAgent('a1')
    expect(automaticAgents.value.map(({ id }) => id)).toEqual(['a2'])
  })

  test('two agents never share a name, whatever its case', () => {
    saveAutomaticAgent(reader)
    expect(isNameTaken('relecteur')).toBe(true)
    expect(isNameTaken('relecteur', reader.id)).toBe(false)
  })

  test('a day starts at five, so a late evening is not the next morning', () => {
    expect(workingDay(new Date(2026, 11, 22, 4, 59))).toBe('2026-12-21')
    expect(workingDay(new Date(2026, 11, 22, 5, 0))).toBe('2026-12-22')
  })
})
