import { sectionsOf } from './sections.ts'

/** What the changelog says about `version`, as the text of its GitHub release. */
export function releaseNotes(changelog: string, version: string): string {
  const section = sectionsOf(changelog).find(({ title }) => title.split(' ', 1)[0] === version)
  if (!section) throw new Error(`Changelog section not found for ${version}`)
  if (!section.source) throw new Error(`Changelog section is empty for ${version}`)
  return `${section.source}\n`
}
