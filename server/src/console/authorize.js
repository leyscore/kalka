// The consent page an AI agent sends a member to (OAuth for remote MCP): sign in if needed, then
// allow the agent to use Kalka on this member's computer, or deny it. Shares the console's
// session. Plain browser JavaScript, embedded by scripts/embed-console.mjs.
;(() => {
  'use strict'
  const K = window.K
  const { el, icon, form, screen } = K
  const TOKEN_KEY = 'kalka-server-token'
  const request = window.KALKA_AUTHORIZE || {}
  const { api, token, setToken } = K.client(TOKEN_KEY, () => start())
  let server = null

  const foot = () => [el('span', {}, request.serverName || 'Kalka'), el('a', { href: '/', target: '_blank', rel: 'noopener' }, 'Open the console')]

  function invalid(message) {
    screen('Can’t connect this agent', null, [el('p', { style: { margin: 0, color: 'var(--sub)' } }, message)], foot())
  }

  function back(params) {
    const url = new URL(request.redirectUri)
    for (const [key, value] of Object.entries(params)) if (value != null) url.searchParams.set(key, value)
    location.href = url.toString()
  }

  function signIn() {
    const card = []
    if (server.auth.sso) {
      // Single sign-on runs in the console, in a new tab; this page carries on once it has the session.
      card.push(el('button', { type: 'button', class: 'btn soft', style: { height: '42px' }, onclick: () => window.open('/', '_blank', 'noopener') },
        icon('login-01'), 'Continue with ' + server.auth.sso.label))
    }
    if (server.auth.password) {
      if (card.length) card.push(el('div', { class: 'or' }, 'or with your email'))
      card.push(form([{ name: 'email', label: 'Email', type: 'email', autocomplete: 'username', placeholder: 'you@company.com' }, { name: 'password', label: 'Password', type: 'password', autocomplete: 'current-password' }],
        el('button', { type: 'submit', class: 'btn', style: { height: '42px' } }, 'Sign in'),
        async (values) => { const result = await api('POST', '/api/auth/login', values); setToken(result.token); consent(result.user) }))
    }
    if (!card.length) card.push(el('p', { style: { margin: 0, color: 'var(--sub)' } }, 'No way to sign in is set up yet. Ask the person who runs this server.'))
    screen('Sign in to connect ' + request.clientName, 'An AI agent wants to use Kalka on your computer through ' + server.name + '.', card, foot())
  }

  /** Where Allow and Deny send the member: a website's host, or an app's own scheme. */
  function destination() {
    const url = new URL(request.redirectUri)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.host : 'the app (' + url.protocol.slice(0, -1) + ')'
  }

  function consent(user) {
    const allow = el('button', { type: 'button', class: 'btn', style: { height: '42px' }, onclick: async () => {
      allow.disabled = true
      try {
        const { redirect } = await api('POST', '/api/agents/authorize', {
          clientId: request.clientId, redirectUri: request.redirectUri, codeChallenge: request.codeChallenge, state: request.state, resource: request.resource
        })
        location.href = redirect
      } catch (e) { allow.disabled = false; K.toast(e.message) }
    } }, 'Allow')
    const deny = el('button', { type: 'button', class: 'btn ghost', style: { height: '42px' }, onclick: () => back({ error: 'access_denied', state: request.state }) }, 'Deny')
    const points = [
      ['edit-02', 'Read and change the documents open in Kalka, as you can'],
      ['plug-01', 'Works only while Kalka runs on your computer with Remote agents turned on'],
      ['cancel-circle', 'Remove its access at any time in Kalka, Settings › MCP']
    ]
    screen('Allow ' + request.clientName + '?', 'Signed in as ' + user.email + '.', [
      el('ul', { style: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '12px' } },
        points.map(([name, text]) => el('li', { style: { display: 'flex', gap: '10px', alignItems: 'flex-start', color: 'var(--sub)' } }, icon(name, 18), el('span', {}, text)))),
      el('p', { style: { margin: 0, color: 'var(--faint)', fontSize: '12px', overflowWrap: 'anywhere' } }, 'Then you go back to ' + destination()),
      el('div', { style: { display: 'flex', gap: '10px', justifyContent: 'flex-end' } }, deny, allow)
    ], foot())
    allow.focus()
  }

  async function start() {
    if (request.error) return invalid(request.error)
    if (!server) server = await api('GET', '/api/server')
    if (token()) {
      try { return consent(await api('GET', '/api/me')) } catch { /* signed out: sign in below */ }
    }
    signIn()
  }

  // A sign-in in another tab (single sign-on in the console) lands here through the shared storage.
  window.addEventListener('storage', (event) => { if (event.key === TOKEN_KEY && event.newValue) start() })
  start().catch((e) => invalid(e.message))
})()
