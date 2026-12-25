import { code, table } from '#authoring-reference/table'
import type { ArgDef, ArgsDef, CommandDef } from 'citty'
import { partition } from 'es-toolkit'

import { kalka } from '@kalka/cli/command'

/** What citty accepts in place of a value: the value, or a function that brings it. */
type Resolvable<T> = T | Promise<T> | (() => T) | (() => Promise<T>)

async function resolve<T>(value: Resolvable<T>): Promise<T> {
  return typeof value === 'function' ? (value as () => T | Promise<T>)() : value
}

type Option = [name: string, definition: ArgDef]

/** What the introduction tells once: the document, and which one in the app. */
const TOLD_ONCE = new Set(['document-id', 'page-id'])

const isInput = ([, { type }]: Option) => type === 'positional'

const inputText = ([name, { required }]: Option) => (required === false ? `[${name}]` : `<${name}>`)

/** An option as it is typed. A flag that is on by default is only ever typed to turn it off. */
function optionText([name, definition]: Option): string {
  const { type } = definition
  const alias = 'alias' in definition ? [definition.alias ?? []].flat() : []
  const long = type === 'boolean' && definition.default === true ? `--no-${name}` : `--${name}`
  return [long, ...alias.map((letter) => `-${letter}`)].map(code).join(', ')
}

/** What an option does, and the default its description leaves out. */
function optionAbout([, definition]: Option): string {
  const { description = '', type, default: fallback } = definition
  const told = type === 'boolean' || !fallback || description.includes('default')
  const about = told ? description : `${description} (default: ${String(fallback)})`
  return definition.required ? `Required. ${about}` : about
}

function commandText(path: string, args: ArgsDef): string {
  const [inputs, options] = partition(Object.entries(args), isInput)
  const needed = options.filter(([, { required }]) => required).map(([name]) => `--${name} <…>`)
  const others = options.length > needed.length ? ['[options]'] : []
  return ['kalka', path, ...inputs.map(inputText), ...needed, ...others].join(' ')
}

async function describe(path: string, command: CommandDef): Promise<string[]> {
  const { description = '' } = await resolve(command.meta ?? {})
  const title = `## ${path}\n\n${description.replace(/\.?$/, '.')}`
  const inner = Object.entries(await resolve(command.subCommands ?? {}))
  if (inner.length > 0) {
    const sections = await Promise.all(
      inner.map(async ([name, sub]) => describe(`${path} ${name}`, await resolve(sub)))
    )
    return sections.flat()
  }
  const args = await resolve(command.args ?? {})
  const options = Object.entries(args).filter(
    ([name, { description = '' }]) =>
      !TOLD_ONCE.has(name) && !(name === 'file' && description.endsWith('running app)'))
  )
  return [
    title,
    `\`\`\`sh\n${commandText(path, args)}\n\`\`\``,
    ...(options.length > 0
      ? [
          table(
            ['Option', 'What it does'],
            options.map((option) => [
              isInput(option) ? code(option[0]) : optionText(option),
              optionAbout(option)
            ])
          )
        ]
      : [])
  ]
}

const INTRODUCTION = `---
title: CLI Reference
description: Every command of the kalka command line, with its options.
---

# CLI Reference

Install the command line with \`npm install -g @kalka-design/cli\`, or run it once with \`npx @kalka-design/cli\`. Node.js 20 or later is all it needs.

A \`file\` is a \`.fig\` or \`.kalka\` file, or a [Kalka folder](./kalka-folder). Leave it out and the command works on the document open in the desktop app, where \`--document-id\` and \`--page-id\` pick another one. The guides show the commands at work: [inspecting](../programmable/cli/inspecting), [exporting](../programmable/cli/exporting), [comparing](../programmable/cli/comparing), [scripting](../programmable/cli/scripting) and [controlling the app](../programmable/cli/app-control).

Each \`--json\` prints data for a script to read in place of the report.`

/** The page that lists every command with its options, as the command line declares them. */
export async function cliReference(): Promise<string> {
  const commands = Object.entries(await resolve(kalka.subCommands ?? {}))
  const sections = await Promise.all(
    commands
      .toSorted(([one], [other]) => one.localeCompare(other, 'en'))
      .map(async ([name, command]) => describe(name, await resolve(command)))
  )
  return `${[INTRODUCTION, ...sections.flat()].join('\n\n')}\n`
}
