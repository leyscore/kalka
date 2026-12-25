// The page a browser sign-in stops on (single sign-on): what happened, and the way back. Plain
// browser JavaScript, embedded by scripts/embed-console.mjs.
;(() => {
  'use strict'
  const { t, el, screen } = window.K
  screen(t('Sign-in stopped'), null, [
    el('p', { style: { margin: 0, color: 'var(--sub)' } }, t(window.KALKA_SIGN_IN.message)),
    el('p', { style: { margin: 0 } }, el('a', { class: 'btn', href: '/' }, t('Open the console')))
  ], null, { heading: t('What happened') })
})()
