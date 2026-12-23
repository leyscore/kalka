// The consent page an AI agent sends a member to (OAuth for remote MCP): sign in if needed, then
// allow the agent to use Kalka on this member's computer, or deny it. Shares the console's
// session. Works under a path too (a Kalka Cloud workspace at /w/<id>): every call goes to the
// server's own address. Plain browser JavaScript, embedded by scripts/embed-console.mjs.
;(() => {
  'use strict'
  const K = window.K
  const { t, el, icon, form, screen } = K
  const request = window.KALKA_AUTHORIZE || {}
  /** The server's path on its host: empty for a server at the root, `/w/<id>` for a Cloud workspace. */
  const BASE = request.serverUrl ? new URL(request.serverUrl).pathname.replace(/\/+$/, '') : ''
  const TOKEN_KEY = BASE ? 'kalka-server-token:' + BASE : 'kalka-server-token'
  const SSO_KEY = 'kalka:agent-sso:'
  const client = K.client(TOKEN_KEY, () => start())
  const api = (method, path, body) => client.api(method, BASE + path, body)
  const { token, setToken } = client
  let server = null

  const foot = () => [el('span', {}, request.serverName || 'Kalka'), BASE ? null : el('a', { href: '/', target: '_blank', rel: 'noopener' }, t('Open the console'))]
  const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

  /**
   * Single sign-on in this tab: the server's sign-in sends the member back here with a one-time
   * code that only this browser's verifier can exchange (PKCE), as in the console.
   */
  async function startSso() {
    const flow = b64url(crypto.getRandomValues(new Uint8Array(16)))
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)))
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
    try { sessionStorage.setItem(SSO_KEY + flow, JSON.stringify({ verifier, at: Date.now() })) } catch { /* private mode: the exchange will say so */ }
    const back = new URL(location.href)
    back.searchParams.set('sso', flow)
    location.href = BASE + server.auth.sso.startPath + '?return=' + encodeURIComponent(back.toString()) + '&code_challenge=' + challenge + '&code_challenge_method=S256'
  }

  /** Finishes a sign-on this tab started, and cleans the address bar either way. */
  async function finishSso() {
    const url = new URL(location.href)
    const code = url.searchParams.get('code')
    const flow = url.searchParams.get('sso')
    const error = url.searchParams.get('error')
    if (!flow) return
    for (const key of ['code', 'sso', 'error']) url.searchParams.delete(key)
    history.replaceState(null, '', url.toString())
    let saved = null
    try { saved = JSON.parse(sessionStorage.getItem(SSO_KEY + flow) ?? 'null'); sessionStorage.removeItem(SSO_KEY + flow) } catch { /* no storage */ }
    if (error) { K.toast(error); return }
    // Only a sign-in this tab started: a code from a link someone sent would sign in as them.
    if (!code || !saved || Date.now() - saved.at > 15 * 60 * 1000) { K.toast(t('This sign-in was not started here. Sign in again.')); return }
    try { setToken((await api('POST', '/api/auth/exchange', { code, verifier: saved.verifier })).token) } catch (e) { K.toast(e.message) }
  }

  function invalid(message) {
    screen(t('Can’t connect this agent'), null, [el('p', { style: { margin: 0, color: 'var(--sub)' } }, message)], foot())
  }

  function back(params) {
    const url = new URL(request.redirectUri)
    for (const [key, value] of Object.entries(params)) if (value != null) url.searchParams.set(key, value)
    location.href = url.toString()
  }

  function signIn() {
    const card = []
    if (server.auth.sso) {
      card.push(el('button', { type: 'button', class: 'btn soft', style: { height: '42px' }, onclick: () => startSso().catch((e) => K.toast(e.message)) },
        icon('login-01'), t('Continue with {0}', server.auth.sso.label)))
    }
    if (server.auth.password) {
      if (card.length) card.push(el('div', { class: 'or' }, t('or with your email')))
      card.push(form([{ name: 'email', label: t('Email'), type: 'email', autocomplete: 'username', placeholder: t('you@company.com') }, { name: 'password', label: t('Password'), type: 'password', autocomplete: 'current-password' }],
        el('button', { type: 'submit', class: 'btn', style: { height: '42px' } }, t('Sign in')),
        async (values) => { const result = await api('POST', '/api/auth/login', values); setToken(result.token); consent(result.user) }))
    }
    if (!card.length) card.push(el('p', { style: { margin: 0, color: 'var(--sub)' } }, t('No way to sign in is set up yet. Ask the person who runs this server.')))
    screen(t('Sign in to connect {0}', request.clientName), t('An AI agent wants to use Kalka on your computer through {0}.', server.name), card, foot(), { heading: t('Sign in'), home: server.name })
  }

  /** Where Allow and Deny send the member: a website's host, or an app's own scheme. */
  function destination() {
    const url = new URL(request.redirectUri)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.host : t('the app ({0})', url.protocol.slice(0, -1))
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
    } }, t('Allow'))
    const deny = el('button', { type: 'button', class: 'btn ghost', style: { height: '42px' }, onclick: () => back({ error: 'access_denied', state: request.state }) }, t('Deny'))
    const points = [
      ['edit-02', t('Read and change the documents open in Kalka, as you can')],
      ['plug-01', t('Works only while Kalka runs on your computer with Remote agents turned on')],
      ['cancel-circle', t('Remove its access at any time in Kalka, Settings › MCP')]
    ]
    screen(t('Allow {0}?', request.clientName), t('Signed in as {0}.', user.email), [
      el('ul', { style: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '12px' } },
        points.map(([name, text]) => el('li', { style: { display: 'flex', gap: '10px', alignItems: 'flex-start', color: 'var(--sub)' } }, el('span', { style: { flex: 'none' } }, icon(name, 18)), el('span', {}, text)))),
      el('p', { style: { margin: 0, color: 'var(--faint)', fontSize: '12px', overflowWrap: 'anywhere' } }, t('Then you go back to {0}', destination())),
      el('div', { style: { display: 'flex', gap: '10px', justifyContent: 'flex-end' } }, deny, allow)
    ], foot(), { heading: t('What it can do'), home: server.name })
    allow.focus()
  }

  async function start() {
    if (request.error) return invalid(request.error)
    if (!server) server = await api('GET', '/api/server')
    await finishSso()
    if (token()) {
      try { return consent(await api('GET', '/api/me')) } catch { /* signed out: sign in below */ }
    }
    signIn()
  }

  // A sign-in in the console, in another tab, lands here through the shared storage.
  window.addEventListener('storage', (event) => { if (event.key === TOKEN_KEY && event.newValue) start() })
  start().catch((e) => invalid(e.message))
})()
