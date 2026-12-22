import { describe, expect, test } from 'bun:test'

import { releaseNotes } from '#release/changelog/notes'
import { changelogErrors } from '#release/changelog/validate'

const RELEASES = `## 1.2.0 — 2026-08-16

### Added

- Ship **themes**.

### Fixed

- Keep the zoom.

## 1.2.0-beta.1 — 2026-08-01

- Try themes.
`

const withPending = (pending: string) => `# Changelog\n\n## Unreleased\n\n${pending}\n\n${RELEASES}`

describe('the changelog', () => {
  test('is valid with ordered categories of distinct bullets', () => {
    const pending = [
      '### Breaking changes\n\n- Rename the API.',
      '### Added\n\n- Add **one** page.\n- Add one page.',
      '### Fixed\n\n- Ship **themes**.'
    ]
    expect(changelogErrors(withPending(pending.join('\n\n')))).toEqual([])
    expect(changelogErrors(withPending(''))).toEqual([])
  })

  test('has one Unreleased section', () => {
    const missing = 'Expected exactly one "## Unreleased" section; found 0.'
    expect(changelogErrors(RELEASES)).toEqual([missing])
    expect(changelogErrors(`${withPending('')}\n## Unreleased\n`)).toEqual([
      missing.replace('0', '2')
    ])
  })

  test.each([
    [
      'a category out of order',
      '### Fixed\n\n- A.\n\n### Added\n\n- B.',
      ['Line 9: Unreleased category "Added" is out of order.']
    ],
    [
      'a category twice',
      '### Added\n\n- A.\n\n### Added\n\n- B.',
      ['Line 9: duplicate Unreleased category "Added".']
    ],
    [
      'an empty category',
      '### Added\n\n### Fixed\n\n- A.',
      ['Line 5: Unreleased category "Added" is empty.']
    ],
    [
      'a category of its own, and its bullets',
      '### Internal\n\n- A.',
      [
        'Line 5: unsupported Unreleased category "Internal"; use Breaking changes, Added, Changed, Fixed, Performance, Security.',
        'Line 7: Unreleased bullets must follow an allowed category heading.'
      ]
    ],
    [
      'a bullet twice, whatever its line breaks',
      '### Added\n\n- One\n  page.\n\n### Fixed\n\n- One page.',
      ['Line 12: duplicate Unreleased bullet (first seen on line 7).']
    ],
    [
      'a deeper heading',
      '### Added\n\n- A.\n\n#### Details\n\n- B.',
      ['Line 9: Unreleased content may only use level-three category headings.']
    ],
    [
      'bullets without a category',
      '- A.',
      ['Line 5: Unreleased bullets must follow an allowed category heading.']
    ],
    ['prose', 'Soon.', ['Line 5: unexpected content in Unreleased.']],
    [
      'a numbered list',
      '### Added\n\n1. A.',
      ['Line 5: Unreleased category "Added" is empty.', 'Line 7: unexpected content in Unreleased.']
    ]
  ])('refuses %s', (_case, pending, errors) => {
    expect(changelogErrors(withPending(pending))).toEqual(errors)
  })

  test.each([
    ['v1.0.0 - May 1, 2026', 'invalid release heading "v1.0.0 - May 1, 2026"'],
    ['1.0.0', 'invalid release heading "1.0.0"'],
    ['1.0.0 — 2026-02-31', 'invalid release date "2026-02-31"'],
    ['1.0.0 — 2026-13-01', 'invalid release date "2026-13-01"']
  ])('refuses the release heading %s', (heading, message) => {
    const [error, ...others] = changelogErrors(`${withPending('')}\n## ${heading}\n`)
    expect(error).toContain(message)
    expect(others).toEqual([])
  })
})

describe('release notes', () => {
  test('are the Markdown under the heading of the version', () => {
    expect(releaseNotes(RELEASES, '1.2.0')).toBe(
      '### Added\n\n- Ship **themes**.\n\n### Fixed\n\n- Keep the zoom.\n'
    )
    expect(releaseNotes(RELEASES, '1.2.0-beta.1')).toBe('- Try themes.\n')
  })

  test('must exist', () => {
    expect(() => releaseNotes(RELEASES, '1.2')).toThrow('Changelog section not found for 1.2')
    expect(() => releaseNotes('## 2.0.0 — 2026-09-01\n', '2.0.0')).toThrow(
      'Changelog section is empty for 2.0.0'
    )
  })
})
