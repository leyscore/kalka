#!/usr/bin/env bun
import { readdir } from 'node:fs/promises'
import path from 'node:path'

import { compact, difference, uniq } from 'es-toolkit'
import * as v from 'valibot'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'
import { LOCALE_DIR_NAMES, messageDefaults, TRANSLATED_LOCALES } from '@kalka/vue'

import { acceptedErrors, reviewLocale, type Locale } from './translations.ts'

const root = await resolveWorkspaceRoot(import.meta.dir)
const localesFolder = path.join(root, 'packages/vue/src/i18n/locales')

const messageFile = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown()))

async function readLocale(name: string): Promise<Locale> {
  const folder = path.join(localesFolder, name)
  const files = await readdir(folder)
  const messages = await Promise.all(
    files
      .filter((file) => file.endsWith('.json'))
      .map(async (file) => {
        const content = v.parse(messageFile, await Bun.file(path.join(folder, file)).text())
        return [path.basename(file, '.json'), content] as const
      })
  )
  return { name, files, messages: new Map(messages) }
}

/** Reads one of the lists of messages that someone reviewed and accepted. */
async function readAccepted(list: string): Promise<string[]> {
  const text = await Bun.file(path.join(root, 'tools/checks/i18n', list)).text()
  return uniq(compact(text.split('\n').map((line) => line.trim())))
}

const folders = Object.values<string>(LOCALE_DIR_NAMES)
const existing = (await readdir(localesFolder, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

const errors = [
  ...difference(TRANSLATED_LOCALES, Object.keys(LOCALE_DIR_NAMES)).map(
    (locale) => `LOCALE_DIR_NAMES is missing translated locale '${locale}'.`
  ),
  ...difference(Object.keys(LOCALE_DIR_NAMES), TRANSLATED_LOCALES).map(
    (locale) => `LOCALE_DIR_NAMES contains unknown translated locale '${locale}'.`
  ),
  ...(uniq(folders).length === folders.length ? [] : ['Two locales share a directory.']),
  ...difference(folders, existing).map((folder) => `Missing locale directory '${folder}'.`),
  ...difference(existing, folders).map((folder) => `Unexpected locale directory '${folder}'.`)
]

const locales = await Promise.all(folders.filter((it) => existing.includes(it)).map(readLocale))
const reviews = locales.map((locale) => ({
  name: locale.name,
  ...reviewLocale(locale, messageDefaults)
}))
for (const { name, total, translated } of reviews) {
  const share = ((translated / Math.max(total, 1)) * 100).toFixed(1)
  console.log(`${name}: ${translated}/${total} translated (${share}%)`)
}

errors.push(
  ...reviews.flatMap((review) => review.errors),
  ...acceptedErrors(
    reviews.flatMap((review) => review.identical),
    await readAccepted('translation-baseline.txt'),
    {
      problem: 'translation is identical to the English source',
      list: 'translation baseline'
    }
  ),
  ...acceptedErrors(
    reviews.flatMap((review) => review.mixed),
    await readAccepted('mixed-script-baseline.txt'),
    { problem: 'mixed Latin/CJK scripts require review', list: 'mixed-script baseline' }
  )
)

if (errors.length > 0) {
  console.error([...errors, '\nLocale files are out of sync with message defaults'].join('\n'))
  process.exit(1)
}
console.log(
  'All locale files are structurally complete and translation quality is within baseline.'
)
