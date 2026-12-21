import { defineCommand } from 'citty'
import { flattenObject } from 'es-toolkit'

import { rpc } from '#cli/app/client'
import { jsonOption } from '#cli/args'
import { bold, dim, kv, ok } from '#cli/format'
import { orStop, print, printJSON } from '#cli/output'

type Settings = Record<string, unknown>

/** A setting that can be changed, as the app's `list_settings` describes it. */
interface SettingEntry {
  key: string
  value: unknown
  type: string
  values?: unknown[]
  labels?: Record<string, string>
  min?: number
  max?: number
}

const isGroup = (value: unknown): value is Settings => typeof value === 'object' && value !== null

function settingAt(settings: Settings, key: string): unknown {
  return key.split('.').reduce<unknown>((group, name) => {
    if (isGroup(group) && Object.hasOwn(group, name)) return group[name]
    throw new Error(`Unknown setting "${key}"`)
  }, settings)
}

/** The settings with only `key` in them: `a.b` and 1 make `{ a: { b: 1 } }`. */
function only(key: string, value: unknown): Settings {
  const [name = key, ...inner] = key.split('.')
  return { [name]: inner.length > 0 ? only(inner.join('.'), value) : value }
}

/** `false`, `50`, and `"auto"` are JSON; `light` is not, and stands for itself. */
function parseValue(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function acceptedValues({ type, min, max, values = [], labels = {} }: SettingEntry) {
  if (type === 'integer') return `integer ${min ?? ''}–${max ?? ''}`
  if (values.length === 0) return 'none available'
  const names = values.map(String).map((name) => {
    return Object.hasOwn(labels, name) ? `${name} (${labels[name]})` : name
  })
  return type === 'choices' ? `list of: ${names.join(', ')}` : names.join(' | ')
}

const get = defineCommand({
  meta: { description: 'Show editor settings, or one setting by dotted key' },
  args: {
    key: { type: 'positional', description: 'Dotted key, e.g. appearance.theme', required: false },
    ...jsonOption
  },
  run: ({ args }) =>
    orStop(async () => {
      const { settings } = await rpc<{ settings: Settings }>('get_settings')
      const value = args.key ? settingAt(settings, args.key) : settings
      if (args.json) return printJSON(value)
      if (!isGroup(value)) return print(String(value))
      for (const [key, setting] of Object.entries(flattenObject(value))) print(kv(key, setting))
    })
})

const list = defineCommand({
  meta: { description: 'List every setting you can change, with its value and accepted values' },
  args: jsonOption,
  run: ({ args }) =>
    orStop(async () => {
      const { settings } = await rpc<{ settings: SettingEntry[] }>('list_settings')
      if (args.json) return printJSON(settings)
      for (const entry of settings) {
        print(kv(entry.key, JSON.stringify(entry.value)))
        print(dim(`    ${acceptedValues(entry)}`))
      }
    })
})

const set = defineCommand({
  meta: { description: 'Change one editor setting by dotted key' },
  args: {
    key: {
      type: 'positional',
      description: 'Dotted key, e.g. editing.snapping.pixelGrid',
      required: true
    },
    value: {
      type: 'positional',
      description: 'New value, e.g. false, 100, or light',
      required: true
    },
    ...jsonOption
  },
  run: ({ args: { key, value, json } }) =>
    orStop(async () => {
      const { settings } = await rpc<{ settings: Settings }>('update_settings', {
        settings: only(key, parseValue(value))
      })
      if (json) printJSON(settings)
      else print(ok(`${bold(key)} = ${JSON.stringify(settingAt(settings, key))}`))
    })
})

export default defineCommand({
  meta: { description: 'Read and change app settings in the running app' },
  subCommands: { list, get, set }
})
