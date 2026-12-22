import type { SessionConfigOption } from '@agentclientprotocol/sdk'

/** The settings Claude Code gives a session, as its adapter writes them. */
export function claudeOptions(model = 'default', effort = 'default'): SessionConfigOption[] {
  return [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: model,
      options: [
        { value: 'default', name: 'Default (recommended)', description: 'Opus 5.6' },
        {
          value: 'opus',
          name: 'Opus 5.6',
          description: 'Opus 5.6 · For complex work and everyday tasks · $4/$20 per Mtok'
        },
        {
          value: 'sonnet[1m]',
          name: 'Sonnet 5.6 (1M context)',
          description: 'Sonnet 5.6 (1M context) · For long sessions'
        }
      ]
    },
    {
      id: 'effort',
      name: 'Effort',
      category: 'thought_level',
      type: 'select',
      currentValue: effort,
      options: ['default', 'low', 'max'].map((value) => ({ value, name: value }))
    }
  ]
}
