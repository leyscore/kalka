/**
 * How much of CI a change needs: only the documentation checks, all the suites, or nothing more
 * for a commit of the merge queue whose files already passed on their pull request.
 */
export const SCOPES = ['docs', 'code', 'verified'] as const
export type Scope = (typeof SCOPES)[number]

/** Files that nothing but readers use. Any other path, even Markdown, may change the product. */
const DOCUMENTATION = [
  /^(?:AGENTS|CHANGELOG|CONTRIBUTING|README)\.md$/,
  /^LICENSE$/,
  /^packages\/[^/]+\/README\.md$/,
  /\/AGENTS\.md$/,
  /^openspec\/.*\.md$/,
  /^plugins\/kalka\/skills\/.*(?:\.md|\/LICENSE\.txt)$/
]

/** The pages of the site and what they show, whatever the case of their extension. */
const SITE_CONTENT = /\.(?:gif|ico|jpe?g|md|pdf|png|svg|ttf|webp|woff2?)$/i

function isDocumentation(file: string): boolean {
  if (file.startsWith('packages/docs/') && SITE_CONTENT.test(file)) return true
  return DOCUMENTATION.some((pattern) => pattern.test(file))
}

/** The scope of the files that a change touches; one without any is checked in full. */
export function scopeOf(files: readonly string[]): 'code' | 'docs' {
  return files.length > 0 && files.every(isDocumentation) ? 'docs' : 'code'
}
