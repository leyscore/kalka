import { describe, expect, test } from 'bun:test'
import { dirname, join } from 'node:path'

import { signInPage } from '../src/handlers/sign-in-page'

const PAGES = join(dirname(dirname(import.meta.dirname)), 'public', 'oauth')

describe('the page a sign-in ends on', () => {
  // The loopback server closes with its first answer: nothing more could be fetched from it.
  test('carries its style, fonts and words, and asks for no other file', () => {
    const page = signInPage('done', PAGES)
    expect(page).toContain('Signed in')
    expect(page).toContain('Connexion réussie')
    expect(page.match(/url\(data:font\/woff2;base64,/g)).toHaveLength(2)
    expect(page).not.toMatch(/<link|<script src|url\((?!data:)/)
  })

  test('says when the sign-in stopped', () => {
    expect(signInPage('stopped', PAGES)).toContain('<body data-state="stopped">')
  })
})
