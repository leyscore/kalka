// The Kalka Server console: one page, routed by the address's hash, drawn with the console kit
// (window.K). Plain browser JavaScript, embedded by scripts/embed-console.mjs; it talks only to
// this server's own API.
;(() => {
  'use strict'
  const K = window.K
  const { t, plural, locale, el, icon, stat, meter, portrait, state, settingsRow, settingsSection, toast, copy, menu, closePop, dropdown, dialog, closeDialog, confirmDialog, form, screen, shell, nav, when, colorOf } = K
  const TOKEN_KEY = 'kalka-server-token'
  const DOCS_URL = 'https://kalka.design/docs'
  const PLANS_URL = 'https://kalka.design/pricing#kp-self'

  let server = null
  let me = null
  let routing = false
  let routeAgain = false
  const { api, token, setToken } = K.client(TOKEN_KEY, () => { me = null; if (!routing) route() })
  /** The numbers beside Files and People in the sidebar, as last seen. */
  const counts = { files: null, people: null }
  const fileFilter = { tab: 'all', query: '' }

  const ROLES = {
    admin: { label: t('Administrator'), desc: t('Also manages people, sign-in and the license') },
    editor: { label: t('Editor'), desc: t('Opens, edits and creates files') },
    viewer: { label: t('Viewer'), desc: t('Follows the work live, for clients and reviewers') }
  }
  const roleOptions = () => ['admin', 'editor', 'viewer'].map((id) => ({ value: id, label: ROLES[id].label, desc: ROLES[id].desc }))
  const isAdmin = () => me && me.role === 'admin'
  const canEdit = () => me && me.role !== 'viewer'
  /** A moment inside a sentence: “2 h ago”, but “Dec 22” keeps its capital. */
  const ago = (at) => { const text = when(at); return K.locale().startsWith('en') && !/^(Now|Never)/.test(text) ? text : text[0].toLowerCase() + text.slice(1) }
  /** Words inside a sentence, without their capitals; German nouns keep theirs. */
  const inside = (text) => K.locale().startsWith('de') ? text : text.toLowerCase()
  const roleName = (role) => inside(ROLES[role].label)

  // ---------- Signed out ----------

  function signedIn(result) {
    setToken(result.token)
    me = result.user
    location.hash = '#/home'
    route()
  }

  const foot = () => [el('span', {}, t('Kalka Server {0}', server.version)), el('a', { href: 'https://kalka.design', target: '_blank', rel: 'noopener' }, t('Get Kalka for desktop'))]

  function ssoButton() {
    if (!server.auth.sso) return null
    return el('button', { type: 'button', class: 'btn soft', onclick: async () => { location.href = await ssoStartUrl() } },
      icon('login-01'), t('Continue with {0}', server.auth.sso.label))
  }

  function viewSignIn() {
    const sso = ssoButton()
    const card = []
    if (sso) card.push(sso)
    if (server.auth.password) {
      if (sso) card.push(el('div', { class: 'or' }, t('or with your email')))
      card.push(form([{ name: 'email', label: t('Email'), type: 'email', autocomplete: 'username', placeholder: t('you@company.com') }, { name: 'password', label: t('Password'), type: 'password', autocomplete: 'current-password' }],
        el('button', { type: 'submit', class: 'btn' }, t('Sign in')),
        async (values) => signedIn(await api('POST', '/api/auth/login', values))),
      el('div', { class: 'links' }, el('a', { href: '#/forgot' }, t('Forgot your password?'))))
    }
    if (!card.length) card.push(el('p', { style: { margin: 0, color: 'var(--sub)' } }, t('No way to sign in is set up yet. Ask the person who runs this server.')))
    screen(t('Design together, on your own server.'), t('Your team’s files stay with you, and everyone edits them live.'), card, foot(), { heading: t('Sign in'), intro: t('to {0}', server.name), home: server.name })
  }

  function viewForgot() {
    const card = server.email
      ? [form([{ name: 'email', label: t('Email'), type: 'email', autocomplete: 'username', placeholder: t('you@company.com') }],
        el('button', { type: 'submit', class: 'btn' }, t('Send me a link')),
        async (values) => {
          await api('POST', '/api/auth/forgot', values)
          screen(t('Check your email'), t('If an account uses this address, a link is on its way. It works for an hour.'), el('a', { href: '#/', class: 'btn soft' }, t('Back to sign in')), foot(), { home: server.name })
        }), el('div', { class: 'links' }, el('a', { href: '#/' }, t('Back to sign in')))]
      : [el('p', { style: { margin: 0, color: 'var(--sub)' } }, t('Email is not set up on this server. Ask an administrator for a reset link.')),
        el('a', { href: '#/', class: 'btn soft' }, t('Back to sign in'))]
    screen(t('Forgot your password?'), server.email ? t('We email you a link to choose a new one.') : null, card, foot(), { home: server.name })
  }

  function viewReset(code) {
    screen(t('Choose a new password'), null, form([{ name: 'password', label: t('New password'), type: 'password', autocomplete: 'new-password', hint: t('10 characters or more.') }],
      el('button', { type: 'submit', class: 'btn' }, t('Save password')),
      async (values) => { const result = await api('POST', '/api/auth/reset', { code, password: values.password }); history.replaceState(null, '', '/'); signedIn(result) }), foot(), { home: server.name })
  }

  async function viewInvite(code) {
    // The invitation is checked before the form, so nobody fills it in for nothing.
    let offer
    try { offer = await api('POST', '/api/auth/invite', { invite: code }) } catch (e) {
      screen(t('This invitation does not work'), t('{0} Ask whoever invited you for a new link.', e.message), el('a', { href: '#/', class: 'btn soft', onclick: () => history.replaceState(null, '', '/') }, t('Go to sign in')), foot(), { home: server.name })
      return
    }
    const sso = ssoButton()
    const card = []
    if (sso) card.push(sso)
    if (server.auth.password) {
      if (sso) card.push(el('div', { class: 'or' }, t('or create a password')))
      card.push(form([
        { name: 'name', label: t('Your name'), autocomplete: 'name' },
        { name: 'email', label: t('Email'), type: 'email', autocomplete: 'username', placeholder: t('you@company.com'), value: offer.email || undefined, readonly: Boolean(offer.email) },
        { name: 'password', label: t('Password'), type: 'password', autocomplete: 'new-password', hint: t('10 characters or more.') }
      ], el('button', { type: 'submit', class: 'btn' }, t('Create my account')),
      async (values) => { const result = await api('POST', '/api/auth/register', { ...values, invite: code }); history.replaceState(null, '', '/'); signedIn(result) }))
    }
    screen(t('Join {0}', server.name), t('You were invited to design together on this Kalka server, as {0}.', roleName(offer.role)), card, foot(), { heading: t('Your account'), home: server.name })
  }

  function viewSetup() {
    const setup = { step: 0, code: '', account: null }
    const STEPS = [
      [t('Your setup code'), t('The one you chose when you deployed the server.')],
      [t('Your account'), t('You become the server’s administrator.')],
      [t('Name the server'), t('What your team sees in Kalka.')]
    ]
    function progress() {
      return el('div', { class: 'step' }, STEPS.map((_, i) => el('i', { class: i <= setup.step ? 'on' : null })), el('span', {}, t('{0} of 3', setup.step + 1)))
    }
    function buttons(label) {
      return el('div', { style: { display: 'flex', gap: '8px' } },
        el('button', { type: 'button', class: 'btn ghost', onclick: () => { setup.step--; render() } }, icon('arrow-left-01'), t('Back')),
        el('button', { type: 'submit', class: 'btn', style: { flex: '1' } }, label))
    }
    function render() {
      let body
      if (setup.step === 0) {
        body = form([{ name: 'code', label: t('Setup code'), type: 'password', value: setup.code, autocomplete: 'off', hint: t('The value of KALKA_SETUP_CODE.') }],
          el('button', { type: 'submit', class: 'btn' }, t('Continue')),
          async (values) => {
            if (!values.code.trim()) throw new Error(t('Type the setup code.'))
            // Checked here, so a wrong code is said on this step, not after the account.
            await api('POST', '/api/setup/check', { code: values.code })
            setup.code = values.code; setup.step = 1; render()
          })
      } else if (setup.step === 1) {
        const account = setup.account || {}
        body = form([
          { name: 'name', label: t('Your name'), autocomplete: 'name', value: account.name },
          { name: 'email', label: t('Email'), type: 'email', autocomplete: 'username', value: account.email, placeholder: t('you@company.com') },
          { name: 'password', label: t('Password'), type: 'password', autocomplete: 'new-password', hint: t('10 characters or more.') }
        ], buttons(t('Continue')), async (values) => {
          if (values.password.length < 10) throw new Error(t('Use a password of at least 10 characters.'))
          setup.account = values; setup.step = 2; render()
        })
      } else {
        body = form([{ name: 'serverName', label: t('Name'), value: server.name === 'Kalka' ? '' : server.name, placeholder: 'Acme Design' }],
          buttons(t('Create the server')), async (values) => {
            const result = await api('POST', '/api/setup', { ...setup.account, code: setup.code, serverName: values.serverName || undefined })
            server = await api('GET', '/api/server')
            signedIn(result)
            setTimeout(openConnect, 300)
          })
      }
      const [heading, intro] = STEPS[setup.step]
      screen(t('Your server is up.'), t('Your files stay with you. Three answers, and your team can come in.'), body, foot(), { heading, intro, home: 'Kalka Server' })
      document.querySelector('.screen .card').prepend(progress())
    }
    render()
  }

  // ---------- Frame ----------

  async function signOut() {
    closePop()
    await api('POST', '/api/auth/logout').catch(() => {})
    setToken(null); me = null; counts.files = counts.people = null; location.hash = '#/'; route()
  }

  async function loadCounts() {
    const [docs, users] = await Promise.all([api('GET', '/api/documents').catch(() => null), isAdmin() ? api('GET', '/api/users').catch(() => null) : null])
    if (docs) counts.files = docs.length
    if (users) counts.people = users.filter((user) => !user.disabled).length
  }

  /** The signed-in page: the sidebar with its groups, then the page's title, a line about it and its actions. */
  function frame(active, about, title, actions, body) {
    const items = [{ id: 'home', label: t('Home'), icon: 'home-01', href: '#/home' }, { id: 'files', label: t('Files'), icon: 'folder-01', href: '#/files', count: counts.files }]
    if (isAdmin()) {
      items.push({ id: 'people', label: t('People'), icon: 'user-group', href: '#/people', count: counts.people },
        { group: t('Server') },
        { id: 'general', label: t('General'), icon: 'settings-02', href: '#/server' },
        { id: 'sso', label: t('Single sign-on'), icon: 'key-01', href: '#/server/sso' },
        { id: 'email', label: t('Email'), icon: 'mail-01', href: '#/server/email' },
        { id: 'github', label: 'GitHub', icon: 'github', href: '#/server/github' },
        { id: 'license', label: t('License'), icon: 'credit-card', href: '#/server/license' },
        { group: t('With Business') },
        { id: 'audit', label: t('Audit log'), icon: 'task-01', href: '#/server/audit' },
        { id: 'backups', label: t('Backups'), icon: 'database-01', href: '#/server/backups' },
        { id: 'scim', label: t('Directory'), icon: 'user', href: '#/server/scim' })
    }
    const side = [
      el('a', { class: 'brand', href: '#/home', style: { textDecoration: 'none' } }, K.mark(30),
        el('span', { class: 'name' }, el('b', {}, server.name), el('span', {}, t('Your server, {0}', server.version)))),
      nav(items, active),
      el('div', { class: 'side-gap' }),
      el('div', { class: 'side-card' }, el('b', {}, t('Connect Kalka')), el('p', {}, t('Paste the server’s address in the app to open its files.')),
        el('button', { type: 'button', class: 'btn', onclick: () => copy(location.origin, t('Address copied: paste it in Kalka, Settings, Server')) }, icon('copy-01', 15), t('Copy the address'))),
      el('nav', { class: 'nav side-links', 'aria-label': t('Help') }, el('a', { href: DOCS_URL, target: '_blank', rel: 'noopener', title: t('Documentation') }, icon('book-open-02', 17), el('span', { class: 'label-text' }, t('Documentation')))),
      el('a', { class: 'side-foot', href: '#/account', title: t('Account and appearance'), 'aria-current': active === 'account' ? 'page' : null }, portrait(me.name, 30, t('Your portrait')),
        el('span', { class: 'who' }, el('span', {}, me.name), el('span', {}, t('Account and appearance'))))
    ]
    document.title = title + ', ' + server.name
    shell({ side, eyebrow: about, title, actions, body })
  }

  // ---------- Files ----------

  async function fileBytes(doc) {
    const response = await fetch('/api/documents/' + doc.id + '/file', { headers: { Authorization: 'Bearer ' + token() } })
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
  }
  function save(blob, filename) {
    const url = URL.createObjectURL(blob)
    el('a', { href: url, download: filename }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  function fileName(doc) { return (doc.name.replace(/[\\/:*?"<>|]+/g, '-') || t('Untitled')) + '-' + doc.id.slice(0, 6) + '.kalka' }
  async function download(doc) {
    const data = doc.hasFile ? await fileBytes(doc) : null
    if (data) save(new Blob([data]), fileName(doc))
    else toast(t('Open it in Kalka once: no file has been saved yet.'))
  }

  // A stored (uncompressed) zip, built here so the server never spends CPU on it.
  const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  function crc32(data) { let c = 0xffffffff; for (const b of data) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  function zip(entries) {
    const enc = new TextEncoder(), parts = [], central = []
    let offset = 0
    for (const { name, data } of entries) {
      const nameBytes = enc.encode(name), crc = crc32(data)
      const local = new DataView(new ArrayBuffer(30))
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true)
      local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, nameBytes.length, true)
      parts.push(new Uint8Array(local.buffer), nameBytes, data)
      const entry = new DataView(new ArrayBuffer(46))
      entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(8, 0x0800, true)
      entry.setUint32(16, crc, true); entry.setUint32(20, data.length, true); entry.setUint32(24, data.length, true); entry.setUint16(28, nameBytes.length, true); entry.setUint32(42, offset, true)
      central.push(new Uint8Array(entry.buffer), nameBytes)
      offset += 30 + nameBytes.length + data.length
    }
    const size = central.reduce((sum, part) => sum + part.length, 0)
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true)
    end.setUint32(12, size, true); end.setUint32(16, offset, true)
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)])
  }
  async function exportAll(docs) {
    toast(t('Preparing the export…'))
    const entries = []
    for (const doc of docs) { if (!doc.hasFile) continue; const data = await fileBytes(doc); if (data) entries.push({ name: fileName(doc), data }) }
    if (!entries.length) { toast(t('No file has been saved on the server yet.')); return }
    save(zip(entries), 'kalka-export-' + new Date().toISOString().slice(0, 10) + '.zip')
  }

  /** A file: its tile opens it in Kalka where the server names a web editor, and the button holds everything else. */
  function fileCard(doc) {
    const tile = [el('span', { class: 'initial', 'aria-hidden': 'true' }, [...doc.name.trim()][0]?.toUpperCase() || 'K'), doc.live ? el('span', { class: 'now' }, t('{0} now', doc.live)) : null]
    const more = el('button', { type: 'button', class: 'icon-btn', 'aria-label': t('More for {0}', doc.name), 'aria-haspopup': 'menu', onclick: () => fileMenu(more, doc) }, icon('more-horizontal', 17))
    const look = { '--c': colorOf(doc.id), '--x': 20 + K.hash(doc.id) % 65 + '%' }
    const tags = [
      doc.branchOf ? el('span', { class: 'pill blue', title: t('Kalka merges it back into the file it comes from.') }, t('Branch')) : null,
      doc.linkRole === 'view' ? el('span', { class: 'pill', title: t('Members open it read-only, except whoever made it and administrators.') }, t('View only')) : null,
      doc.pending ? el('span', { class: 'pill warn', title: t('A version uploaded by {0} {1} waits for Kalka to apply it.', doc.pending.by, ago(doc.pending.at)) }, t('New version')) : null
    ].filter(Boolean)
    return el('article', { class: 'file' },
      server.editor
        ? el('a', { class: 'thumb', style: look, href: fileLink(doc), target: '_blank', rel: 'noopener', 'aria-label': t('Open {0} in Kalka', doc.name) }, tile)
        : el('button', { type: 'button', class: 'thumb', style: look, 'aria-label': doc.name, 'aria-haspopup': 'menu', onclick: () => fileMenu(more, doc) }, tile),
      el('div', { class: 'meta' }, el('span', { class: 'grow' }, el('span', { title: doc.name }, doc.name), el('span', {}, t('Edited {0}', ago(doc.updatedAt)))), more),
      tags.length ? el('div', { class: 'tags' }, tags) : null)
  }

  /** The file's address in the web editor the server names, which asks to sign in here if needed. */
  function fileLink(doc) {
    const slug = doc.name.normalize('NFKD').replace(/\p{Mn}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '') || 'untitled'
    return server.editor.replace(/\/+$/, '') + '/design/' + doc.id + '/' + slug + '?server=' + encodeURIComponent(location.origin)
  }

  function fileMenu(anchor, doc) {
    const items = [
      el('div', { class: 'head' }, el('span', {}, doc.name), el('span', {}, doc.live ? t('{0} open now', doc.live) : t('Edited {0}', ago(doc.updatedAt)))),
      ...(server.editor
        ? [el('a', { role: 'menuitem', href: fileLink(doc), target: '_blank', rel: 'noopener', onclick: closePop }, icon('plug-01'), t('Open in Kalka')),
            el('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); copy(fileLink(doc), t('Link copied')) } }, icon('link-01'), t('Copy link'))]
        : [el('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); openConnect() } }, icon('plug-01'), t('Connect Kalka'))]),
      el('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); download(doc) } }, icon('download-01'), t('Download .kalka'))
    ]
    // How members who open it may use it: whoever made the file, or an administrator, chooses.
    const sharing = doc.linkRole === 'view' ? t('Members can view') : t('Members can edit')
    if (isAdmin() || (me && doc.createdBy === me.id)) {
      const next = doc.linkRole === 'view' ? 'edit' : 'view'
      items.push(el('button', { type: 'button', role: 'menuitem', 'data-link-role': doc.linkRole, onclick: async () => {
        closePop()
        try { await api('PATCH', '/api/documents/' + doc.id, { linkRole: next }); toast(next === 'view' ? t('Members now open it read-only') : t('Members can edit it again')); route() } catch (e) { toast(e.message) }
      } }, icon(next === 'view' ? 'view' : 'edit-02'), next === 'view' ? t('Share to view only') : t('Share to edit')))
    } else {
      items.push(el('div', { class: 'head', 'data-link-role': doc.linkRole }, el('span', {}, sharing)))
    }
    if (canEdit()) items.push(el('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); gitDialog(doc) } }, icon('github'), t('GitHub…')))
    if (canEdit()) {
      items.push(el('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); renameFile(doc) } }, icon('edit-02'), t('Rename')),
        el('hr'),
        el('button', { type: 'button', role: 'menuitem', class: 'danger', onclick: async () => {
          closePop()
          if (!(await confirmDialog(t('Move {0} to the trash?', doc.name), t('Everyone loses it, in the app too. It can be restored from the trash in Kalka for 30 days.'), t('Move to trash'), true))) return
          try { await api('DELETE', '/api/documents/' + doc.id); toast(t('Moved to the trash')); route() } catch (e) { toast(e.message) }
        } }, icon('delete-02'), t('Delete')))
    }
    menu(anchor, items)
  }

  /** The file's link to a GitHub folder: link it, pull or push now, or unlink it. */
  async function gitDialog(doc) {
    let status
    try { status = await api('GET', '/api/documents/' + doc.id + '/git') } catch (e) { toast(e.message); return }
    const owner = isAdmin() || (me && doc.createdBy === me.id)
    const error = el('p', { class: 'error', role: 'alert' })
    const cancel = el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, t('Close'))
    const run = (button, task) => async () => {
      error.textContent = ''
      button.disabled = true
      try { await task() } catch (e) { error.textContent = e.message; button.disabled = false }
    }
    const link = status.link
    if (!link) {
      if (!status.configured) {
        dialog('GitHub', t('An administrator sets a GitHub token in the server settings first.'), [], isAdmin() ? [cancel, el('a', { class: 'btn', href: '#/server/github', onclick: closeDialog }, t('Open settings'))] : [cancel])
        return
      }
      if (!owner) { dialog('GitHub', t('Only whoever made this file, or an administrator, can link it to GitHub.'), [], [cancel]); return }
      const field = (label, placeholder, value) => el('label', { class: 'stack' }, label,
        el('input', { class: 'field', placeholder, value: value || '', autocomplete: 'off', spellcheck: 'false' }))
      const repo = field(t('Repository'), 'owner/name')
      const branch = field(t('Branch'), 'main', 'main')
      const path = field(t('Folder'), t('design (empty for the repository’s root)'))
      const value = (node) => node.querySelector('input').value
      const submit = el('button', { type: 'button', class: 'btn' }, t('Link'))
      submit.onclick = run(submit, async () => {
        const next = await api('PUT', '/api/documents/' + doc.id + '/git', { repo: value(repo), branch: value(branch), path: value(path) })
        closeDialog()
        toast(next.link && next.link.error ? next.link.error : t('Linked to {0}', next.link.repo))
        gitDialog(doc)
      })
      dialog(t('Link to GitHub'), t('Kalka commits this file as a folder of HTML, CSS and JSON. A folder already there replaces the file, which keeps its current state as a version.'), [repo, branch, path, error], [cancel, submit])
      return
    }
    const where = t('{0}{1} on {2}', link.repo, link.path ? '/' + link.path : '', link.branch)
    const synced = link.error
      ? state(link.error, 'warn')
      : el('span', { style: { color: 'var(--sub)' } }, link.syncedAt ? t('In sync with {0}, {1}.', (link.commit || '').slice(0, 7), ago(link.syncedAt)) : t('Not synced yet.'))
    const sync = (kind, label) => {
      const button = el('button', { type: 'button', class: 'btn soft' }, label)
      button.onclick = run(button, async () => {
        const result = await api('POST', '/api/documents/' + doc.id + '/git/' + kind)
        closeDialog()
        toast(result.message || (result.status === 'unchanged' ? t('Already in sync') : result.status === 'pulled' ? t('Pulled: Kalka applies it when the file is open') : t('Pushed')))
        route()
      })
      return button
    }
    const unlink = el('button', { type: 'button', class: 'btn ghost danger' }, t('Unlink'))
    unlink.onclick = run(unlink, async () => { await api('DELETE', '/api/documents/' + doc.id + '/git'); closeDialog(); toast(t('Unlinked')); route() })
    dialog('GitHub', where, [synced, status.webhook ? null : el('p', { style: { margin: 0, color: 'var(--sub)' } }, t('No webhook is set up: pull to take what people pushed.')), error],
      [owner ? unlink : null, cancel, sync('pull', t('Pull')), sync('push', t('Push'))])
  }

  function renameFile(doc) {
    const input = el('input', { class: 'field', value: doc.name, 'aria-label': t('Name') })
    const error = el('p', { class: 'error', role: 'alert' })
    const submit = async () => {
      try { await api('PATCH', '/api/documents/' + doc.id, { name: input.value }); closeDialog(); toast(t('Renamed')); route() } catch (e) { error.textContent = e.message }
    }
    input.addEventListener('keydown', (event) => { if (event.key === 'Enter') submit() })
    dialog(t('Rename'), null, [input, error], [
      el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, t('Cancel')),
      el('button', { type: 'button', class: 'btn', onclick: submit }, t('Save'))])
    input.select()
  }

  function emptyFiles() {
    if (!canEdit()) return el('div', { class: 'empty' }, el('h2', {}, t('No files yet')), el('p', {}, t('Files your team saves here will appear.')))
    return el('div', { class: 'empty' }, el('h2', {}, t('No files yet')),
      el('p', {}, t('Connect Kalka to this server, then open Share and choose Save on {0}.', server.name)),
      el('button', { type: 'button', class: 'btn', onclick: openConnect }, icon('plug-01'), t('Connect Kalka')))
  }

  async function viewFiles() {
    const docs = await api('GET', '/api/documents')
    counts.files = docs.length
    const week = Date.now() - 7 * 86400e3
    const grid = el('div', { class: 'files' })
    const empty = el('div')
    function fill() {
      const q = fileFilter.query.toLocaleLowerCase()
      const shown = docs.filter((doc) => (fileFilter.tab === 'all' || (fileFilter.tab === 'live' ? doc.live > 0 : doc.updatedAt >= week)) && doc.name.toLocaleLowerCase().includes(q))
      grid.replaceChildren(...shown.map(fileCard))
      empty.replaceChildren(!docs.length ? emptyFiles() : !shown.length ? el('p', { class: 'hint' }, fileFilter.tab === 'live' ? t('Nobody is editing a file right now.') : t('No file matches.')) : '')
    }
    const tabs = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': t('Show') }, [['all', t('All')], ['live', t('Open now')], ['week', t('This week')]].map(([id, label]) =>
      el('button', { type: 'button', role: 'radio', 'aria-checked': String(fileFilter.tab === id), onclick: (event) => {
        fileFilter.tab = id
        for (const b of tabs.children) b.setAttribute('aria-checked', String(b === event.currentTarget))
        fill()
      } }, label)))
    const search = el('input', { 'aria-label': t('Search files'), placeholder: t('Search files'), value: fileFilter.query, oninput: (event) => { fileFilter.query = event.target.value; fill() } })
    const saved = docs.filter((doc) => doc.hasFile).length
    frame('files', docs.length ? t('{0} saved on this server', plural(docs.length, '{0} file', '{0} files')) : t('Nothing saved on this server yet'), t('Files'), [
      saved ? el('button', { type: 'button', class: 'btn soft', onclick: () => exportAll(docs) }, icon('download-01'), t('Export all')) : null,
      el('button', { type: 'button', class: 'btn', onclick: openConnect }, icon('plug-01'), t('Open in Kalka'))
    ], [
      docs.length ? el('div', { class: 'toolbar' }, tabs, el('label', { class: 'search push' }, icon('search-01', 15), search)) : null,
      grid, empty
    ])
    fill()
    if (matchMedia('(min-width: 901px)').matches) search.focus()
  }

  // ---------- Home ----------

  function greeting() {
    const hour = new Date().getHours()
    return hour < 5 ? t('Good evening') : hour < 12 ? t('Good morning') : hour < 18 ? t('Good afternoon') : t('Good evening')
  }

  function daysLeft(date) {
    return Math.max(0, Math.ceil((new Date(date + 'T23:59:59Z').getTime() - Date.now()) / 86400e3))
  }

  const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)
  const longDay = (date) => new Date(date + 'T12:00:00Z').toLocaleDateString(locale(), { month: 'long', day: 'numeric', year: 'numeric' })
  const planName = (license) => license && license.valid ? (license.customer ? 'Business' : 'Community') : null
  const SEATS_HELP = t('Editors and administrators who signed in with single sign-on in the last 90 days. Viewers are free.')

  async function viewHome() {
    const [docs, users, backups] = await Promise.all([
      api('GET', '/api/documents'),
      isAdmin() ? api('GET', '/api/users') : Promise.resolve(null),
      isAdmin() && hasFeature('backups') ? api('GET', '/api/ee/backups').catch(() => null) : Promise.resolve(null)
    ])
    const open = docs.reduce((sum, doc) => sum + (doc.live || 0), 0)
    const week = Date.now() - 7 * 86400e3
    const recent = docs.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6)
    const license = server.license
    const plan = planName(license)
    const active = users ? users.filter((user) => !user.disabled) : null
    counts.files = docs.length
    if (active) counts.people = active.length
    const cards = [
      stat({ label: t('Files'), value: docs.length, sub: t('{0} changed this week', docs.filter((doc) => doc.updatedAt >= week).length) }),
      stat({ label: t('Open now'), value: open, sub: open ? t('Kalka windows on these files') : t('nobody is editing'), tip: t('Kalka windows connected to this server right now, agents included.') })
    ]
    if (active) cards.push(stat({ label: t('People'), value: active.length, sub: t('{0} can edit', active.filter((user) => user.role !== 'viewer').length) }))
    if (plan) {
      cards.push(stat({ label: t('Seats'), value: t('{0} of {1}', license.usedSeats, license.seats), sub: t('{0} license', plan), tip: SEATS_HELP }))
    }
    const manage = (href, label) => isAdmin() ? el('a', { class: 'btn soft', href }, label) : null
    const methods = [server.auth.password ? t('a password') : null, server.auth.sso ? server.auth.sso.label : null].filter(Boolean).join(' ' + t('and') + ' ')
    const rows = [
      settingsRow(t('Address'), el('button', { type: 'button', class: 'btn soft', onclick: () => copy(location.origin, t('Address copied')) }, icon('copy-01', 15), t('Copy')), location.host),
      settingsRow(t('License'), manage('#/server/license', plan ? t('See') : t('Add a key')), plan ? plan + (license.customer ? ' ' + t('for {0}', license.customer) : '') + (license.expiresAt ? ', ' + t('until {0} ({1} left)', longDay(license.expiresAt), plural(daysLeft(license.expiresAt), '{0} day', '{0} days')) : '') : t('Free and open source, no license needed')),
      settingsRow(t('Sign-in'), methods ? state(t('On'), 'ok') : state(t('None'), 'warn'), methods ? t('With {0}', methods) : t('No way to sign in is set up')),
      settingsRow(t('Email'), server.email ? state(t('Ready'), 'ok') : manage('#/server/email', t('Set it up')), server.email ? t('Invitations and reminders go out from your mail server') : t('Not set up: invitations are links you send yourself'))
    ]
    if (backups) {
      const last = backups.runs.find((run) => run.status !== 'running')
      rows.push(settingsRow(t('Backup'), !backups.configured ? manage('#/server/backups', t('Set it up')) : !last ? state(t('Waiting')) : last.status === 'done' ? state(t('Done'), 'ok') : state(t('Failed'), 'bad'),
        !backups.configured ? t('Not set up yet') : last ? longDate(last.startedAt) + ', ' + plural(last.documents, '{0} file', '{0} files') : t('The first one runs within the hour')))
    }
    frame('home', capital(new Date().toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })), greeting() + ', ' + me.name.split(/\s+/)[0], [
      isAdmin() ? el('button', { type: 'button', class: 'btn soft', onclick: async () => { try { openInvite(await api('GET', '/api/settings')) } catch (e) { toast(e.message) } } }, icon('user-add-01'), t('Invite')) : null,
      el('button', { type: 'button', class: 'btn', onclick: openConnect }, icon('plug-01'), t('Open in Kalka'))
    ], [
      el('section', { class: 'stats' }, cards),
      el('div', { class: 'block-head' }, el('h2', {}, t('Recent files')), docs.length ? el('a', { class: 'link', href: '#/files' }, t('All files')) : null),
      recent.length ? el('div', { class: 'files' }, recent.map(fileCard)) : emptyFiles(),
      el('h2', { class: 'block-title' }, t('This server')),
      el('div', { class: 'rows' }, rows)
    ])
  }

  // ---------- People ----------

  function roleBadge(role) {
    return el('span', { class: 'quiet', style: { paddingLeft: '13px' } }, ROLES[role].label)
  }

  function linkDialog(title, lead, url, done) {
    dialog(title, lead,
      el('div', { class: 'copyline' }, el('code', {}, url), el('button', { type: 'button', class: 'btn soft small', onclick: () => copy(url, t('Link copied')) }, icon('copy-01', 14), t('Copy'))),
      el('button', { type: 'button', class: 'btn', onclick: () => { closeDialog(); if (done) done() } }, t('Done')))
  }

  function userMenu(anchor, user, ssoLabel) {
    const items = [el('div', { class: 'head' }, el('span', {}, user.name), el('span', {}, user.source === 'sso' ? t('Signs in with {0}', ssoLabel) : t('Signs in with a password')))]
    if (user.source === 'local') items.push(el('button', { type: 'button', role: 'menuitem', onclick: async () => {
      closePop()
      try {
        const reset = await api('POST', '/api/users/' + user.id + '/reset')
        linkDialog(t('Password reset link'), reset.emailed ? t('Sent to {0}. You can also send it yourself; it works once, for an hour.', user.email) : t('Send this link to {0}. It works once, for an hour.', user.name), reset.url)
      } catch (e) { toast(e.message) }
    } }, icon('key-01'), t('Reset password')))
    items.push(el('button', { type: 'button', role: 'menuitem', onclick: async () => {
      closePop()
      try { await api('PATCH', '/api/users/' + user.id, { disabled: !user.disabled }); toast(user.disabled ? t('{0} can sign in again', user.name) : t('{0} is disabled', user.name)); route() } catch (e) { toast(e.message) }
    } }, icon(user.disabled ? 'checkmark-circle-02' : 'cancel-circle'), user.disabled ? t('Enable') : t('Disable')),
    el('hr'),
    el('button', { type: 'button', role: 'menuitem', class: 'danger', onclick: async () => {
      closePop()
      if (!(await confirmDialog(t('Delete {0}’s account?', user.name), t('Their files stay. This cannot be undone.'), t('Delete account'), true))) return
      try { await api('DELETE', '/api/users/' + user.id); toast(t('Account deleted')); route() } catch (e) { toast(e.message) }
    } }, icon('delete-02'), t('Delete account')))
    menu(anchor, items)
  }

  async function viewPeople() {
    const [users, invites, settings] = await Promise.all([api('GET', '/api/users'), api('GET', '/api/invites'), api('GET', '/api/settings')])
    const license = settings.license
    const ssoLabel = settings.values.KALKA_OIDC_LABEL || t('single sign-on')
    const active = users.filter((user) => !user.disabled)
    const editors = active.filter((user) => user.role !== 'viewer').length
    counts.people = active.length
    const rows = users.map((user) => {
      const self = user.id === me.id
      return el('tr', { class: user.disabled ? 'off' : null },
        el('td', {}, el('span', { class: 'person' }, portrait(user.name, 30, t('Portrait of {0}', user.name)), el('span', {}, el('b', {}, user.name + (self ? ' ' + t('(you)') : '')), el('small', {}, user.email)))),
        el('td', {}, self ? roleBadge(user.role) : dropdown({ value: user.role, label: t('Role of {0}', user.name), options: roleOptions(), onChange: async (role) => {
          await api('PATCH', '/api/users/' + user.id, { role })
          toast(t('{0} is now {1}', user.name, roleName(role)))
        } })),
        el('td', { class: 'quiet wide-only' }, user.source === 'sso' ? ssoLabel : t('Password'),
          user.provisioned ? [' ', el('span', { class: 'pill', title: t('Managed by your identity provider through SCIM') }, t('Directory'))] : null),
        el('td', { class: 'quiet wide-only' }, user.disabled ? state(t('Disabled'), 'warn') : when(user.lastSeenAt)),
        el('td', { class: 'end' }, self ? null : el('button', { type: 'button', class: 'icon-btn', style: { marginLeft: 'auto' }, 'aria-label': t('More for {0}', user.name), 'aria-haspopup': 'menu', onclick: (event) => userMenu(event.currentTarget, user, ssoLabel) }, icon('more-horizontal', 17))))
    })
    const inviteRows = invites.map((invite) => el('div', { class: 'row' },
      el('span', { class: 'lead' }, icon(invite.email ? 'mail-send-01' : 'link-01', 18)),
      el('span', { class: 'grow' }, el('span', {}, invite.email || t('Invitation link')), el('span', {}, t('Invited as {0}, works until {1}', roleName(invite.role), when(invite.expiresAt)))),
      el('button', { type: 'button', class: 'btn danger', onclick: async () => {
        try { await api('DELETE', '/api/invites/' + invite.id); toast(t('Invitation revoked')); route() } catch (e) { toast(e.message) }
      } }, t('Revoke'))))
    const summary = [
      t('{0} can edit', editors),
      plural(active.length - editors, '{0} viewer', '{0} viewers'),
      users.length > active.length ? t('{0} disabled', users.length - active.length) : null,
      license && license.valid ? t('{0} of {1} seats taken', license.usedSeats, license.seats) : null
    ].filter(Boolean).join(', ')
    frame('people', summary, t('People'), el('button', { type: 'button', class: 'btn', onclick: () => openInvite(settings) }, icon('user-add-01'), t('Invite people')), [
      el('div', { class: 'table-wrap' }, el('table', { class: 'table stackable' },
        el('thead', {}, el('tr', {}, [t('Name'), t('Role'), t('Signs in with'), t('Last seen')].map((label) => el('th', { scope: 'col' }, label)), el('th', { scope: 'col', class: 'end' }, t('Actions')))),
        el('tbody', {}, rows))),
      invites.length ? [el('h2', { class: 'block-title' }, t('Waiting')), el('div', { class: 'glass list' }, inviteRows)] : null,
      el('p', { class: 'hint' }, t('Viewers follow the work live and are always free.') + (invites.length ? ' ' + t('An invitation works once, for 7 days.') : ''))
    ])
  }

  function openInvite(settings) {
    let role = 'editor'
    const emails = el('textarea', { class: 'field', rows: 3, 'aria-label': t('Emails'), disabled: !settings.emailReady, placeholder: settings.emailReady ? 'ana@company.com, ben@company.com' : t('Email is not set up: copy a link instead') })
    const error = el('p', { class: 'error', role: 'alert' })
    const parse = () => [...new Set(emails.value.split(/[\s,;]+/).map((part) => part.trim()).filter((part) => /^[^\s@]+@[^\s@]+$/.test(part)))]
    const send = el('button', { type: 'button', class: 'btn', disabled: true, onclick: async () => {
      error.textContent = ''
      const list = parse()
      send.disabled = true
      try {
        let mailed = 0
        for (const email of list) { const invite = await api('POST', '/api/invites', { role, email }); if (invite.emailed) mailed++ }
        closeDialog()
        toast(mailed === list.length ? (mailed > 1 ? t('{0} invitations sent', mailed) : t('Invitation sent')) : t('Some emails could not be sent: check the Email page'))
        route()
      } catch (e) { error.textContent = e.message; send.disabled = false }
    } }, icon('mail-send-01'), t('Send'))
    emails.addEventListener('input', () => {
      const count = parse().length
      send.disabled = count === 0
      send.lastChild.textContent = count > 1 ? t('Send {0} invitations', count) : t('Send')
    })
    const createLink = async () => {
      try {
        const invite = await api('POST', '/api/invites', { role })
        linkDialog(t('Invitation link'), t('Send it to one person. It works once, for 7 days, as {0}.', roleName(role)), invite.url, route)
      } catch (e) { error.textContent = e.message }
    }
    const roleField = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '13px', fontWeight: '500' } }, t('Role'), dropdown({ value: role, wide: true, label: t('Role'), options: roleOptions(), onChange: (value) => { role = value } }))
    // Without email, a link is the only way: it becomes the main action, and the emails box goes.
    if (!settings.emailReady) {
      dialog(t('Invite people'), t('Create a link and send it yourself. It works once, for 7 days.'), [
        roleField,
        el('p', { style: { margin: 0, color: 'var(--sub)', fontSize: '13px' } }, t('Set up Email, in the sidebar, to send invitations from here.')),
        error
      ], [el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, t('Cancel')),
        el('button', { type: 'button', class: 'btn', onclick: createLink }, icon('link-01'), t('Create a link'))])
      return
    }
    const link = el('button', { type: 'button', class: 'btn ghost', style: { marginRight: 'auto' }, onclick: createLink }, icon('link-01'), t('Copy a link instead'))
    dialog(t('Invite people'), t('Each person gets an email with a link that works once, for 7 days.'), [
      el('label', { class: 'stack' }, t('Emails'), emails, el('span', {}, t('Separate them with commas or new lines.'))),
      roleField,
      error
    ], [link, el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, t('Cancel')), send])
  }

  // ---------- Server settings ----------

  /** Saves what a settings page changed: each field writes its KALKA_* key into `draft`. */
  function saver(draft) {
    const error = el('p', { class: 'error', role: 'alert' })
    const button = el('button', { type: 'button', class: 'btn', onclick: async () => {
      error.textContent = ''
      const values = {}
      for (const [key, value] of Object.entries(draft)) values[key] = value === '' ? null : value
      if (!Object.keys(values).length) { toast(t('Nothing to save')); return }
      button.disabled = true
      try { await api('PUT', '/api/settings', { values }); server = await api('GET', '/api/server'); toast(t('Saved')); route() } catch (e) { error.textContent = e.message; button.disabled = false; error.scrollIntoView({ block: 'center' }) }
    } }, t('Save'))
    return { button, error }
  }

  const LOCKED_NOTE = t('Set by the server’s environment, so it cannot change here.')
  const lockedMark = () => el('span', { class: 'locked', title: LOCKED_NOTE }, icon('lock-key', 15), t('Set by the server'))

  /** A text field bound to a setting; read-only when the environment sets it. */
  function textRow(settings, draft, key, label, opts) {
    const o = opts || {}
    const locked = settings.locked.includes(key)
    const input = el('input', {
      class: 'field', 'aria-label': label, type: o.secret ? 'password' : 'text', readonly: locked, disabled: locked,
      value: o.secret ? '' : settings.values[key] || '', autocomplete: 'off', spellcheck: 'false',
      placeholder: o.secret ? (settings.secretsSet.includes(key) ? (locked ? t('Set') : t('Saved: type to replace')) : '') : o.placeholder || '',
      oninput: (event) => { draft[key] = event.target.value }
    })
    return settingsRow(label, [input, locked ? lockedMark() : null], o.note)
  }

  function switchRow(settings, draft, key, label, on, note) {
    const locked = settings.locked.includes(key)
    const button = el('button', { type: 'button', role: 'switch', class: 'switch', 'aria-checked': String(on), 'aria-label': label, disabled: locked, onclick: () => {
      const next = button.getAttribute('aria-checked') !== 'true'
      button.setAttribute('aria-checked', String(next))
      draft[key] = next ? 'true' : 'false'
    } })
    return settingsRow(label, [button, locked ? lockedMark() : null], note)
  }

  function dropdownRow(settings, draft, key, label, value, options, note, onChange) {
    const locked = settings.locked.includes(key)
    return settingsRow(label, [dropdown({ value, label, options, disabled: locked, onChange: (next) => { draft[key] = next; if (onChange) onChange(next) } }),
      locked ? lockedMark() : null], note)
  }

  function copyRow(label, text, note) {
    return settingsRow(label, [el('code', {}, text), el('button', { type: 'button', class: 'btn soft', onclick: () => copy(text, t('{0} copied', label)) }, icon('copy-01', 15), t('Copy'))], note)
  }

  async function viewGeneral() {
    const settings = await api('GET', '/api/settings')
    const draft = {}
    const save = saver(draft)
    const passwords = (settings.values.KALKA_LOCAL_LOGIN || 'true') !== 'false'
    const kept = settings.values.KALKA_VERSION_RETENTION_DAYS || ''
    const label = settings.values.KALKA_OIDC_LABEL || t('your identity provider')
    frame('general', t('The name, the address and the versions'), t('General'), save.button, [save.error,
      settingsSection({ title: t('Identity'), about: t('What your team sees in Kalka.'), rows: [
        textRow(settings, draft, 'KALKA_SERVER_NAME', t('Name'), { placeholder: 'Acme Design' }),
        copyRow(t('Address'), settings.publicUrl, t('In Kalka: Settings, then Server.')),
        textRow(settings, draft, 'KALKA_APP_ORIGINS', t('App origins'), { placeholder: 'https://kalka.example.com', note: t('Other web addresses a sign-in may return to, separated by commas. The desktop app is always allowed.') })
      ] }),
      settingsSection({ title: t('Versions'), about: t('One for every half hour of editing.'), rows: [
        dropdownRow(settings, draft, 'KALKA_VERSION_RETENTION_DAYS', t('Keep them for'), kept, [
          { value: '', label: t('Always') }, { value: '30', label: t('30 days') }, { value: '90', label: t('90 days') }, { value: '365', label: t('1 year') }
        ].concat(['', '30', '90', '365'].includes(kept) ? [] : [{ value: kept, label: plural(Number(kept), '{0} day', '{0} days') }]),
        t('Named versions stay until their file is deleted.'))
      ] }),
      settingsSection({ title: t('Signing in'), rows: [
        switchRow(settings, draft, 'KALKA_LOCAL_LOGIN', t('Passwords'), passwords, settings.ssoReady ? t('Turn off once everyone uses single sign-on. Administrators keep theirs as a way back in.') : t('People sign in with an email and a password.')),
        settingsRow(t('Single sign-on'), [settings.ssoReady ? state(t('Connected'), 'ok') : null, el('a', { class: 'btn soft', href: '#/server/sso' }, t('Settings'))],
          settings.ssoReady ? t('With {0}{1}', label, settings.lastSsoSignIn ? ', ' + t('last sign-in {0}', ago(settings.lastSsoSignIn)) : '') : t('Not set up'))
      ] }),
      settingsSection({ title: t('This server'), rows: [
        settingsRow(t('Version'), el('span', { style: { color: 'var(--sub)' } }, server.version), t('Protocol {0}', server.protocol)),
        settingsRow(t('Export every file'), el('button', { type: 'button', class: 'btn soft', onclick: async () => { try { await exportAll(await api('GET', '/api/documents')) } catch (e) { toast(e.message) } } }, icon('download-01'), t('Export')), t('One archive with the .kalka files the server keeps.'))
      ] })
    ])
  }

  async function viewSso() {
    const settings = await api('GET', '/api/settings')
    const about = t('One button, and your team comes in with the account it already has')
    if (!settings.enterprise) {
      return frame('sso', about, t('Single sign-on'), null, el('section', { class: 'empty' }, el('h2', {}, t('It comes with a license key')),
        el('p', {}, t('Single sign-on comes with a Kalka license key, free for up to 5 people. Add the key as the build variable KALKA_LICENSE_KEY, then redeploy the server: the build adds single sign-on.')),
        el('div', { class: 'buttons' },
          el('a', { class: 'btn', href: PLANS_URL, target: '_blank', rel: 'noopener' }, icon('key-01'), t('Get a key')),
          el('a', { class: 'btn soft', href: 'https://github.com/leyscore/kalka/tree/main/server#single-sign-on', target: '_blank', rel: 'noopener' }, t('How to add it')))))
    }
    const draft = {}
    const save = saver(draft)
    const v = settings.values
    const licenseProblem = settings.license && !settings.license.valid ? settings.license.problem : null
    const status = settings.ssoReady ? state(t('Connected'), 'ok') : licenseProblem ? state(t('License problem'), 'warn') : state(t('Not set up'))
    const statusText = settings.ssoReady
      ? t('With {0}{1}.', v.KALKA_OIDC_LABEL || t('your identity provider'), settings.lastSsoSignIn ? ', ' + t('last sign-in {0}', ago(settings.lastSsoSignIn)) : ', ' + t('nobody signed in yet'))
      : licenseProblem || t('Any OpenID Connect provider, such as Authentik, Keycloak, Okta or Google Workspace.')
    frame('sso', about, t('Single sign-on'), [
      settings.ssoReady ? el('button', { type: 'button', class: 'btn soft', title: t('Opens a new tab and signs in there.'), onclick: async () => { const tab = window.open('', '_blank'); if (tab) tab.location.href = await ssoStartUrl() } }, icon('login-01'), t('Test sign-in')) : null,
      save.button
    ], [save.error,
      settingsSection({ title: t('Provider'), about: statusText, status, rows: [
        textRow(settings, draft, 'KALKA_OIDC_LABEL', t('Button label'), { placeholder: 'Authentik', note: t('Continue with…') }),
        textRow(settings, draft, 'KALKA_OIDC_ISSUER', t('Issuer URL'), { placeholder: 'https://auth.example.com/application/o/kalka/' }),
        textRow(settings, draft, 'KALKA_OIDC_CLIENT_ID', t('Client ID')),
        textRow(settings, draft, 'KALKA_OIDC_CLIENT_SECRET', t('Client secret'), { secret: true }),
        copyRow(t('Redirect URI'), settings.redirectUri, t('Register it with your provider.')),
        textRow(settings, draft, 'KALKA_OIDC_SCOPES', t('Scopes'), { placeholder: 'openid email profile' })
      ] }),
      settingsSection({ title: t('Who comes in'), about: t('Group names, separated by commas. Checked at every sign-in.'), rows: [
        textRow(settings, draft, 'KALKA_OIDC_GROUPS_CLAIM', t('Groups claim'), { placeholder: 'groups', note: t('Where your provider lists the groups.') }),
        textRow(settings, draft, 'KALKA_OIDC_ALLOWED_GROUPS', t('Allowed groups'), { placeholder: t('Anyone'), note: t('Empty lets everyone in.') }),
        textRow(settings, draft, 'KALKA_OIDC_ADMIN_GROUPS', t('Administrators'), { placeholder: 'kalka-admins' }),
        textRow(settings, draft, 'KALKA_OIDC_EDITOR_GROUPS', t('Editors'), { placeholder: t('design, marketing') }),
        textRow(settings, draft, 'KALKA_OIDC_VIEWER_GROUPS', t('Viewers'), { placeholder: 'clients' }),
        dropdownRow(settings, draft, 'KALKA_OIDC_DEFAULT_ROLE', t('Everyone else'), v.KALKA_OIDC_DEFAULT_ROLE || 'editor',
          [{ value: 'editor', label: t('Editor') }, { value: 'viewer', label: t('Viewer') }, { value: 'none', label: t('Cannot sign in') }],
          t('The role of people in none of the groups above.'))
      ] })
    ])
  }

  async function viewEmail() {
    const settings = await api('GET', '/api/settings')
    const draft = {}
    const save = saver(draft)
    const v = settings.values
    const port = v.KALKA_SMTP_PORT || '587'
    const secure = v.KALKA_SMTP_SECURE || (port === '465' ? 'tls' : 'starttls')
    const portInput = textRow(settings, draft, 'KALKA_SMTP_PORT', t('Port'), { placeholder: '587' })
    const result = el('small', { role: 'status' }, settings.emailReady ? t('Goes to {0}.', me.email) : t('Save a mail server first.'))
    const test = el('button', { type: 'button', class: 'btn soft', disabled: !settings.emailReady, onclick: async () => {
      test.disabled = true
      try { const sent = await api('POST', '/api/settings/email/test'); result.style.color = 'var(--ok)'; result.textContent = t('Delivered to {0}.', sent.to) } catch (e) { result.style.color = 'var(--danger)'; result.textContent = e.message } finally { test.disabled = false }
    } }, icon('mail-send-01'), t('Send a test'))
    frame('email', t('Invitations, forgotten passwords and seat warnings go out through your mail server'), t('Email'), save.button, [save.error,
      settingsSection({ title: t('Mail server'), about: t('Without one, you copy the links and send them yourself.'), status: settings.emailReady ? state(t('Ready'), 'ok') : state(t('Not set up')), rows: [
        textRow(settings, draft, 'KALKA_SMTP_HOST', t('Host'), { placeholder: 'smtp.example.com' }),
        dropdownRow(settings, draft, 'KALKA_SMTP_SECURE', t('Security'), secure,
          [{ value: 'starttls', label: 'STARTTLS', desc: t('Usually port 587') }, { value: 'tls', label: 'TLS', desc: t('Usually port 465') }, { value: 'none', label: t('None'), desc: t('Only for a relay on the same network') }], null,
          (next) => {
            const input = portInput.querySelector('input')
            if (input.disabled) return
            const suggested = next === 'tls' ? '465' : next === 'starttls' ? '587' : input.value
            if (suggested !== input.value) { input.value = suggested; draft.KALKA_SMTP_PORT = suggested }
          }),
        portInput,
        textRow(settings, draft, 'KALKA_SMTP_USER', t('Username')),
        textRow(settings, draft, 'KALKA_SMTP_PASSWORD', t('Password'), { secret: true }),
        textRow(settings, draft, 'KALKA_SMTP_FROM', t('Sender'), { placeholder: 'Acme Design <kalka@example.com>' })
      ] }),
      settingsSection({ title: t('Try it'), rows: el('div', { class: 'settings-row' }, el('div', { class: 'name' }, t('Test email'), result), el('div', { class: 'value' }, test)) })
    ])
  }

  async function viewGitHub() {
    const settings = await api('GET', '/api/settings')
    const draft = {}
    const save = saver(draft)
    const ready = settings.secretsSet.includes('KALKA_GITHUB_TOKEN')
    frame('github', t('Keep a file as a folder of a repository, both ways'), 'GitHub', save.button, [save.error,
      settingsSection({ title: t('Access'), about: t('Each linked file is committed after Kalka saves it, and takes back what people push. Link one from its menu, in Files.'), status: ready ? state(t('Ready'), 'ok') : state(t('Not set up')), rows: [
        textRow(settings, draft, 'KALKA_GITHUB_TOKEN', t('Token'), { secret: true, note: t('Fine-grained, with Contents read and write on the repositories that files will be linked to.') }),
        textRow(settings, draft, 'KALKA_GITHUB_API', t('API address'), { placeholder: 'https://api.github.com', note: t('Only for GitHub Enterprise Server: https://github.example.com/api/v3') })
      ] }),
      settingsSection({ title: t('Webhook'), about: t('Optional. Without it, people pull GitHub’s changes from the file’s menu.'), rows: [
        copyRow(t('Webhook URL'), settings.publicUrl + '/api/git/webhook', t('In the repository’s settings: same secret, content type application/json, push events.')),
        textRow(settings, draft, 'KALKA_GITHUB_WEBHOOK_SECRET', t('Webhook secret'), { secret: true })
      ] })
    ])
  }

  async function viewLicense() {
    const settings = await api('GET', '/api/settings')
    const draft = {}
    const save = saver(draft)
    const license = settings.license
    const plan = planName(license)
    const opens = (name, on, note, href) => settingsRow(name, on ? [state(t('On'), 'ok'), el('a', { class: 'btn soft', href }, t('Open'))] : state(t('Not included')), note)
    const until = license && license.expiresAt ? ', ' + t('until {0} ({1} left)', longDay(license.expiresAt), plural(daysLeft(license.expiresAt), '{0} day', '{0} days')) : ''
    const keySet = settings.secretsSet.includes('KALKA_LICENSE_KEY')
    frame('license', t('Checked on this server, which never calls Kalka'), t('License'), save.button, [save.error,
      el('section', { class: 'sky-card' },
        el('div', {}, el('div', { class: 'label' }, plan && license.customer ? t('License of {0}', license.customer) : t('This server’s plan')),
          el('div', { class: 'word' }, plan || 'Free'),
          el('p', {}, plan ? (license.customer ? plural(license.seats, '{0} editor', '{0} editors') : t('Single sign-on for up to {0} people', license.seats)) + until + '.' : t('Files, people and live editing need no license.'))),
        el('a', { class: 'btn', href: PLANS_URL, target: '_blank', rel: 'noopener' }, plan ? t('See plans') : t('Get a free key'))),
      plan ? settingsSection({ title: t('Seats'), rows: el('div', { style: { display: 'flex', flexDirection: 'column', gap: '9px', padding: '14px 16px' } },
        el('div', { style: { display: 'flex', justifyContent: 'space-between' } }, el('span', { style: { fontWeight: '500' } }, t('Seats taken')), el('span', {}, t('{0} of {1}', license.usedSeats, license.seats))),
        meter(license.usedSeats, license.seats, 0.8),
        el('span', { style: { color: 'var(--sub)', fontSize: '13px' } }, SEATS_HELP),
        license.problem ? state(license.problem, 'warn') : null) }) : null,
      settingsSection({ title: t('Key'), about: t('Sent by email when you get a license.'), rows: [
        keySet ? settingsRow(t('Current key'), license && license.valid ? state(t('Valid'), 'ok') : state(t('Problem'), 'bad'), license && license.problem ? license.problem : null) : null,
        textRow(settings, draft, 'KALKA_LICENSE_KEY', keySet ? t('Replace it') : t('Your key'), { secret: true, note: settings.enterprise ? t('Paste the new key, then save.') : t('Single sign-on is added when the server is built with a key. On Cloudflare, add it as the build variable KALKA_LICENSE_KEY and redeploy.') })
      ] }),
      settingsSection({ title: t('What it opens'), about: t('Business: $8 per editor per month, billed yearly, with email support. Viewers are always free.'), rows: [
        opens(t('Single sign-on'), settings.enterprise && Boolean(plan), plan === 'Business' ? t('For everyone, without a limit of people.') : t('Free for up to 5 people with a Community key.'), '#/server/sso'),
        opens(t('Audit log'), hasFeature('audit'), t('Who did what, and when.'), '#/server/audit'),
        opens(t('Backups'), hasFeature('backups'), t('A copy of everything, every day, in your own storage.'), '#/server/backups'),
        opens(t('Directory (SCIM)'), hasFeature('scim'), t('Accounts that follow your identity provider.'), '#/server/scim')
      ] })
    ])
  }

  const hasFeature = (feature) => (server.features || []).includes(feature)

  /** What a page shows when the license does not include its Business feature. */
  function businessGate(title, text) {
    return el('section', { class: 'empty' }, el('span', { class: 'pill blue' }, 'Business'), el('h2', {}, title), el('p', {}, text),
      el('div', { class: 'buttons' },
        el('a', { class: 'btn', href: PLANS_URL, target: '_blank', rel: 'noopener' }, t('See plans')),
        el('a', { class: 'btn soft', href: '#/server/license' }, t('Enter a license key'))))
  }

  // ---------- Audit log ----------

  const AUDIT_VERBS = {
    'auth.login': [t('signed in'), 'login-01'],
    'auth.login_failed': [t('could not sign in'), 'alert-02'],
    'user.created': [t('created an account'), 'user-add-01'],
    'user.role_changed': [t('changed the role of'), 'user-group'],
    'user.disabled': [t('disabled an account'), 'cancel-circle'],
    'user.enabled': [t('enabled an account'), 'checkmark-circle-02'],
    'user.deleted': [t('deleted an account'), 'delete-02'],
    'user.password_reset': [t('reset their password'), 'key-01'],
    'user.password_changed': [t('changed their password'), 'key-01'],
    'user.reset_link': [t('made a password reset link'), 'key-01'],
    'invite.created': [t('invited someone'), 'mail-send-01'],
    'invite.revoked': [t('revoked an invitation'), 'cancel-01'],
    'document.created': [t('created a file'), 'file-01'],
    'document.renamed': [t('renamed a file'), 'edit-02'],
    'document.trashed': [t('moved a file to the trash'), 'delete-02'],
    'document.restored': [t('restored a file'), 'refresh'],
    'document.deleted': [t('deleted a file for good'), 'delete-02'],
    'document.exported': [t('exported a file'), 'download-01'],
    'document.link_role_changed': [t('changed how a file is shared'), 'link-01'],
    'document.branched': [t('made a branch of a file'), 'copy-01'],
    'document.merged': [t('merged a branch into a file'), 'arrow-right-01'],
    'document.git_linked': [t('linked a file to GitHub'), 'share-01'],
    'document.git_unlinked': [t('unlinked a file from GitHub'), 'share-01'],
    'document.git_pushed': [t('pushed a file to GitHub'), 'share-01'],
    'document.git_pulled': [t('pulled a file from GitHub'), 'share-01'],
    'document.uploaded': [t('uploaded a new version'), 'share-01'],
    'settings.changed': [t('changed settings'), 'settings-02'],
    'app_password.created': [t('created an app password'), 'key-01'],
    'app_password.revoked': [t('revoked an app password'), 'key-01'],
    'audit.exported': [t('exported the audit log'), 'download-01'],
    'backup.started': [t('started a backup'), 'database-01'],
    'backup.restored': [t('restored a file from a backup'), 'database-01'],
    'user.updated': [t('updated an account'), 'user'],
    'group.created': [t('created a group'), 'user-group'],
    'group.updated': [t('changed a group'), 'user-group'],
    'group.deleted': [t('deleted a group'), 'user-group'],
    'scim.token_created': [t('made a provisioning token'), 'key-01'],
    'scim.token_revoked': [t('revoked the provisioning token'), 'key-01']
  }
  const AUDIT_CATEGORIES = [
    { value: '', label: t('Everything') },
    { value: 'auth.', label: t('Sign-ins'), desc: t('Sign-ins and failed attempts') },
    { value: 'user.', label: t('People'), desc: t('Accounts, roles and passwords') },
    { value: 'invite.', label: t('Invitations') },
    { value: 'document.', label: t('Files'), desc: t('Created, renamed, trashed, restored, deleted, exported') },
    { value: 'settings.', label: t('Settings') },
    { value: 'app_password.', label: t('App passwords') },
    { value: 'backup.', label: t('Backups') },
    { value: 'group.', label: t('Groups'), desc: t('Pushed by your identity provider') },
    { value: 'scim.', label: t('Provisioning') }
  ]
  const auditFilter = { action: '', q: '', from: '', to: '' }

  function auditSentence(event) {
    const verb = AUDIT_VERBS[event.action] ? AUDIT_VERBS[event.action][0] : event.action
    const d = event.detail || {}
    const who = event.actorName || event.actorEmail || (event.action === 'auth.login_failed' ? (d.email || t('Someone')) : t('The server'))
    let what = ''
    if (event.action === 'user.role_changed') what = t('{0} from {1} to {2}', d.email || t('someone'), ROLES[d.from] ? ROLES[d.from].label : d.from, ROLES[d.to] ? ROLES[d.to].label : d.to)
    else if (event.action === 'document.renamed') what = t('{0} to {1}', d.from || '', d.to || '')
    else if (event.action === 'settings.changed') what = (d.keys || []).map((key) => key.replace(/^KALKA_/, '').toLowerCase().replace(/_/g, ' ')).join(', ')
    else if (event.action === 'auth.login_failed') what = d.reason ? '(' + inside(t(d.reason).replace(/[.。]$/, '')) + ')' : ''
    else if (event.action === 'auth.login') what = d.method ? t('with {0}', d.method === 'sso' ? t('single sign-on') : d.method) : ''
    else what = d.name || d.email || ''
    return [el('b', { style: { fontWeight: '500' } }, who), ' ' + verb + (what ? ' ' + what : '') + (d.via ? ', ' + t('through {0}', { webdav: 'WebDAV', scim: 'SCIM' }[d.via] || d.via) : '')]
  }

  function auditQuery(extra) {
    const params = new URLSearchParams()
    if (auditFilter.action) params.set('action', auditFilter.action)
    if (auditFilter.q.trim()) params.set('q', auditFilter.q.trim())
    if (auditFilter.from) params.set('from', String(new Date(auditFilter.from + 'T00:00:00').getTime()))
    if (auditFilter.to) params.set('to', String(new Date(auditFilter.to + 'T23:59:59.999').getTime()))
    for (const [key, value] of Object.entries(extra || {})) params.set(key, String(value))
    return params.toString()
  }

  function auditRow(event) {
    const [, iconName] = AUDIT_VERBS[event.action] || ['', 'activity-01']
    const failedSignIn = event.action === 'auth.login_failed'
    const where = [event.ip, event.country].filter(Boolean).join(', ')
    return el('div', { class: 'row', title: event.userAgent || null },
      el('span', { class: 'lead' + (failedSignIn ? ' bad' : '') }, icon(iconName, 17)),
      el('span', { class: 'grow' }, el('span', { style: { fontWeight: '400' } }, auditSentence(event)), el('span', {}, event.action + (where ? ', ' + t('from {0}', where) : ''))),
      el('span', { class: 'cell', title: new Date(event.at).toLocaleString(locale()) }, new Date(event.at).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })))
  }

  async function exportAudit() {
    const response = await fetch('/api/ee/audit/export?' + auditQuery(), { headers: { Authorization: 'Bearer ' + token() } })
    if (!response.ok) { toast((await response.json().catch(() => ({}))).error || t('The export failed.')); return }
    save(await response.blob(), 'kalka-audit-' + new Date().toISOString().slice(0, 10) + '.csv')
  }

  async function viewAudit() {
    if (!hasFeature('audit')) {
      return frame('audit', t('Who did what, and when'), t('Audit log'), null,
        businessGate(t('See who did what, and when'), t('The audit log records sign-ins and failed attempts, role changes, invitations, deletions, settings changes and exports, with who, when and from where. Filter it and export it as CSV. It comes with Kalka Business.')))
    }
    const [first, settings] = await Promise.all([api('GET', '/api/ee/audit?' + auditQuery({ limit: 50 })), api('GET', '/api/settings')])
    const list = el('div', { class: 'glass list' })
    const more = el('div')
    let next = first.next
    function append(events) {
      list.append(...events.map(auditRow))
      more.replaceChildren(next ? el('div', { style: { marginTop: '14px' } }, el('button', { type: 'button', class: 'btn soft', onclick: async (event) => {
        event.currentTarget.disabled = true
        try { const page = await api('GET', '/api/ee/audit?' + auditQuery({ limit: 50, before: next })); next = page.next; append(page.events) } catch (e) { toast(e.message) }
      } }, t('Show older events'))) : '')
    }
    if (!first.events.length) list.append(el('div', { class: 'row' }, el('span', { style: { color: 'var(--sub)' } }, t('No event matches.'))))
    append(first.events)
    const reload = () => route()
    const search = el('input', { 'aria-label': t('Search the audit log'), placeholder: t('Person, file, address'), value: auditFilter.q, onkeydown: (event) => { if (event.key === 'Enter') { auditFilter.q = event.target.value; reload() } } })
    const date = (key, label) => el('input', { class: 'field', type: 'date', 'aria-label': label, value: auditFilter[key], onchange: (event) => { auditFilter[key] = event.target.value; reload() } })
    const locked = settings.locked.includes('KALKA_AUDIT_RETENTION_DAYS')
    const retention = String(first.retentionDays)
    const retentionOptions = ['30', '90', '180', '365', '730', '1825'].concat(['30', '90', '180', '365', '730', '1825'].includes(retention) ? [] : [retention])
      .map((days) => ({ value: days, label: Number(days) % 365 === 0 ? plural(Number(days) / 365, '{0} year', '{0} years') : plural(Number(days), '{0} day', '{0} days') }))
    const filters = el('div', { class: 'toolbar' },
      dropdown({ value: auditFilter.action, label: t('Kind of event'), options: AUDIT_CATEGORIES, onChange: (value) => { auditFilter.action = value; reload() } }),
      el('label', { class: 'search' }, icon('search-01', 15), search),
      date('from', t('From')), el('span', { style: { color: 'var(--sub)' } }, t('until')), date('to', t('To')),
      auditFilter.action || auditFilter.q || auditFilter.from || auditFilter.to ? el('button', { type: 'button', class: 'btn ghost', onclick: () => { Object.assign(auditFilter, { action: '', q: '', from: '', to: '' }); reload() } }, t('Clear')) : null)
    frame('audit', t('Who did what, and when'), t('Audit log'), el('button', { type: 'button', class: 'btn soft', onclick: exportAudit }, icon('download-01'), t('Export CSV')), [
      filters, list, more,
      el('div', { style: { height: '30px' } }),
      settingsSection({ title: t('Keep'), about: t('The export holds the newest 10,000 events that match the filters.'), rows:
        settingsRow(t('Keep events for'), [dropdown({ value: retention, label: t('Keep events for'), options: retentionOptions, disabled: locked, onChange: async (value) => {
          await api('PUT', '/api/settings', { values: { KALKA_AUDIT_RETENTION_DAYS: value } })
          toast(t('Events are kept for {0}', retentionOptions.find((o) => o.value === value).label))
        } }), locked ? lockedMark() : null], t('Older events are deleted.')) })
    ])
  }

  // ---------- Dialogs ----------

  function openConnect() {
    dialog(t('Connect Kalka'), t('Open {0}’s files in the Kalka app and edit them together.', server.name), [
      el('ol', { class: 'steps' },
        el('li', {}, t('Click Open in Kalka. Or, in Kalka, open Settings, then Server, and paste the address below.')),
        el('li', {}, t('Sign in.')),
        el('li', {}, t('The server’s files appear on Home, in the Server tab. To share a file, open Share and choose Save on {0}.', server.name))),
      el('div', { class: 'copyline' }, el('code', {}, location.origin), el('button', { type: 'button', class: 'btn soft small', onclick: () => copy(location.origin, t('Address copied')) }, icon('copy-01', 14), t('Copy'))),
      el('p', { style: { margin: 0, color: 'var(--sub)', fontSize: '13px' } }, t('Nothing happened when you clicked Open in Kalka? The app is not installed: get it from kalka.design.'))
    ], [el('a', { class: 'btn ghost', href: 'https://kalka.design', target: '_blank', rel: 'noopener', style: { marginRight: 'auto' } }, t('Get Kalka')),
      el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, t('Done')),
      el('a', { class: 'btn', href: 'kalka://server?url=' + encodeURIComponent(location.origin) }, icon('plug-01'), t('Open in Kalka'))])
  }

  // ---------- Your account ----------

  function viewAccount() {
    const local = me.source === 'local'
    const name = el('input', { class: 'field', value: me.name, 'aria-label': t('Name'), autocomplete: 'name' })
    const saveName = el('button', { type: 'button', class: 'btn soft', onclick: async () => {
      saveName.disabled = true
      try { me = await api('PATCH', '/api/me', { name: name.value }); toast(t('Saved')); route() } catch (e) { toast(e.message); saveName.disabled = false }
    } }, t('Save'))
    name.addEventListener('keydown', (event) => { if (event.key === 'Enter') saveName.click() })
    const folder = location.origin + '/dav/'
    frame('account', t('On {0}', server.name), t('Your account'), null, [
      settingsSection({ title: t('Profile'), about: t('Shown beside your cursor.'), rows: [
        el('div', { class: 'settings-row' }, portrait(me.name, 40, t('Your portrait')), el('div', { class: 'name' }, t('Portrait'), el('small', {}, t('Drawn from your name.')))),
        settingsRow(t('Name'), [name, saveName]),
        settingsRow(t('Email'), state(t('Signs in with {0}', local ? t('a password') : t('single sign-on')), 'ok'), me.email),
        settingsRow(t('Role'), el('span', { style: { color: 'var(--sub)' } }, ROLES[me.role].label), ROLES[me.role].desc)
      ] }),
      settingsSection({ title: t('Appearance'), about: t('On this browser.'), rows: [settingsRow(t('Theme'), K.themePicker()), settingsRow(t('Language'), K.languagePicker())] }),
      local ? settingsSection({ title: t('Password'), rows: settingsRow(t('Password'), el('button', { type: 'button', class: 'btn soft', onclick: passwordDialog }, icon('key-01'), t('Change it')), t('Changing it signs out your other devices.')) }) : null,
      settingsSection({ title: t('Files folder'), about: t('Mount the server’s files as a folder of .kalka files in Finder, Windows, Nextcloud or rclone (WebDAV).'), rows: [
        copyRow(t('Folder address'), folder, canEdit() ? t('Files you save there reach Kalka as a version to apply.') : t('As a viewer, the folder is read-only.')),
        appPasswords()
      ] }),
      settingsSection({ title: t('Leave'), rows: settingsRow(t('Sign out'), el('button', { type: 'button', class: 'btn soft', onclick: signOut }, icon('logout-01'), t('Sign out')), t('On this browser.')) })
    ])
  }

  function passwordDialog() {
    const node = form([
      { name: 'current', label: t('Current password'), type: 'password', autocomplete: 'current-password' },
      { name: 'password', label: t('New password'), type: 'password', autocomplete: 'new-password', hint: t('10 characters or more. It signs out your other devices.') }
    ], el('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px' } },
      el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, t('Cancel')),
      el('button', { type: 'submit', class: 'btn' }, t('Save password'))),
    async (values) => {
      setToken((await api('POST', '/api/me/password', { current: values.current, password: values.password })).token)
      closeDialog(); toast(t('Password changed'))
    })
    node.classList.add('dialog-form')
    dialog(t('Change your password'), null, node)
  }

  /** App passwords: how Finder, Windows, Nextcloud and rclone sign in to the WebDAV folder. */
  function appPasswords() {
    const list = el('div', { class: 'app-passwords' })
    const note = el('div', { class: 'app-password-note', role: 'status' })
    const name = el('input', { class: 'field', 'aria-label': t('App password name'), placeholder: t('Finder on my laptop'), maxlength: 80 })
    async function load() {
      try {
        const items = await api('GET', '/api/me/app-passwords')
        list.replaceChildren(...items.map((item) => settingsRow(item.name, el('button', { type: 'button', class: 'btn danger', onclick: async () => {
          try { await api('DELETE', '/api/me/app-passwords/' + item.id); toast(t('App password revoked')); load() } catch (e) { toast(e.message) }
        } }, t('Revoke')), item.lastUsedAt ? t('Used {0}', ago(item.lastUsedAt)) : t('Never used'))))
      } catch (e) { note.textContent = e.message }
    }
    const create = el('button', { type: 'button', class: 'btn soft', onclick: async () => {
      note.replaceChildren()
      try {
        const made = await api('POST', '/api/me/app-passwords', { name: name.value })
        name.value = ''
        note.replaceChildren(el('p', {}, t('Copy it now: it is shown once. Sign in with {0} and this password.', me.email)),
          el('div', { class: 'copyline' }, el('code', {}, made.password), el('button', { type: 'button', class: 'btn soft small', onclick: () => copy(made.password, t('App password copied')) }, icon('copy-01', 14), t('Copy'))))
        load()
      } catch (e) { note.textContent = e.message }
    } }, t('Create'))
    name.addEventListener('keydown', (event) => { if (event.key === 'Enter') create.click() })
    load()
    return el('div', {}, settingsRow(t('App passwords'), [name, create], t('One for each app that opens the folder.')), note, list)
  }

  // ---------- Backups ----------

  const RUN_STATUS = { running: [t('Running'), null], done: [t('Done'), 'ok'], failed: [t('Failed'), 'bad'] }
  const longDate = (ms) => new Date(ms).toLocaleString(locale(), { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const hourLabel = (hour) => t('{0}:00 UTC', String(hour).padStart(2, '0'))

  function runRow(run) {
    const [label, kind] = RUN_STATUS[run.status] || [run.status, null]
    const sub = run.status === 'running'
      ? (run.phase === 'documents' ? t('{0} files to copy', run.remaining) : t('Copying {0}', run.phase === 'directory' ? t('accounts and settings') : run.phase === 'manifest' ? t('the list of files') : t('done, deleting old backups')))
      : run.status === 'failed' ? run.error || t('Failed') : (run.trigger === 'manual' ? t('Started by {0}', run.startedBy || t('an administrator')) : t('Daily backup')) + (run.finishedAt ? ', ' + t('took {0} s', Math.max(1, Math.round((run.finishedAt - run.startedAt) / 1000))) : '')
    return el('div', { class: 'row click', role: 'button', tabindex: '0', onclick: () => openRun(run.id), onkeydown: (event) => { if (event.key === 'Enter') openRun(run.id) } },
      el('span', { class: 'lead' }, icon('database-01', 17)),
      el('span', { class: 'grow' }, el('span', {}, longDate(run.startedAt)), el('span', {}, sub)),
      el('span', { class: 'cell', style: { width: '80px' } }, plural(run.documents, '{0} file', '{0} files')),
      el('span', { class: 'cell', style: { width: '80px' } }, K.bytes(run.bytes)),
      state(label, kind))
  }

  async function openRun(id) {
    let run
    try { run = await api('GET', '/api/ee/backups/' + id) } catch (e) { toast(e.message); return }
    const restore = async (item, into) => {
      if (into === 'original' && !(await confirmDialog(t('Restore {0}?', item.name), t('The file gets this backup’s version as a new version to apply: Kalka offers it to the next person who opens the file. Nothing is lost.'), t('Restore'), false))) return
      try {
        const doc = await api('POST', '/api/ee/backups/' + id + '/restore', { documentId: item.documentId, into })
        closeDialog(); toast(into === 'copy' ? t('Restored as {0}', doc.name) : t('Restored into {0}', doc.name))
      } catch (e) { toast(e.message) }
    }
    const rows = run.items.length ? run.items.map((item) => el('div', { class: 'row', style: { padding: '9px 0' } },
      el('span', { class: 'grow' }, el('span', {}, item.name), el('span', {}, K.bytes(item.size))),
      el('button', { type: 'button', class: 'btn soft small', onclick: () => restore(item, 'copy') }, t('Restore as a copy')),
      el('button', { type: 'button', class: 'btn ghost small', onclick: () => restore(item, 'original') }, t('Into the file'))))
      : [el('p', { style: { margin: 0, color: 'var(--sub)' } }, run.status === 'running' ? t('Files appear here as they are copied.') : t('This backup holds no file.'))]
    dialog(t('Backup of {0}', longDate(run.startedAt)), plural(run.documents, '{0} file', '{0} files') + ', ' + K.bytes(run.bytes) + '. ' + (run.error || t('Also holds the accounts, invitations, settings (without secrets) and audit log, as directory.json.')),
      el('div', { style: { maxHeight: '50vh', overflow: 'auto' } }, rows),
      el('button', { type: 'button', class: 'btn', onclick: closeDialog }, t('Done')), { wide: true })
  }

  let backupTimer = null
  async function viewBackups() {
    clearTimeout(backupTimer)
    if (!hasFeature('backups')) {
      return frame('backups', t('One copy a day, in your own storage'), t('Backups'), null,
        businessGate(t('A copy of everything, every day'), t('Managed backups copy every file and the server’s accounts and settings to your own S3-compatible storage (Cloudflare R2, Backblaze B2, MinIO, Amazon S3) once a day, keep them as long as you choose, and restore any file in two clicks. They come with Kalka Business.')))
    }
    const [backups, settings] = await Promise.all([api('GET', '/api/ee/backups'), api('GET', '/api/settings')])
    const draft = {}
    const save = saver(draft)
    const running = backups.runs.find((run) => run.status === 'running')
    const checkResult = el('small', { role: 'status' }, backups.configured ? t('Writes, reads and deletes a small file.') : t('Save the storage first.'))
    const check = el('button', { type: 'button', class: 'btn soft', disabled: !backups.configured, onclick: async () => {
      check.disabled = true
      try { await api('POST', '/api/ee/backups/check'); checkResult.style.color = 'var(--ok)'; checkResult.textContent = t('The storage works.') } catch (e) { checkResult.style.color = 'var(--danger)'; checkResult.textContent = e.message } finally { check.disabled = false }
    } }, icon('checkmark-circle-02'), t('Check the storage'))
    const keep = String(backups.retentionDays)
    const keepOptions = ['7', '14', '30', '90', '180', '365'].concat(['7', '14', '30', '90', '180', '365'].includes(keep) ? [] : [keep]).map((days) => ({ value: days, label: plural(Number(days), '{0} day', '{0} days') }))
    const hours = Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: hourLabel(hour) }))
    const storageSection = settingsSection({ title: t('Storage'), about: t('Any S3-compatible storage: Cloudflare R2, Backblaze B2, MinIO or Amazon S3. Give the keys write, read, list and delete rights on the bucket only.'), status: backups.configured ? state(t('Ready'), 'ok') : state(t('Not set up')), rows: [
      textRow(settings, draft, 'KALKA_BACKUP_ENDPOINT', t('Endpoint'), { placeholder: 'https://<account>.r2.cloudflarestorage.com', note: t('Amazon S3: https://s3.<region>.amazonaws.com. Backblaze B2: https://s3.<region>.backblazeb2.com.') }),
      textRow(settings, draft, 'KALKA_BACKUP_BUCKET', t('Bucket'), { placeholder: 'kalka-backups' }),
      textRow(settings, draft, 'KALKA_BACKUP_REGION', t('Region'), { placeholder: backups.storage ? backups.storage.region : t('From the endpoint'), note: t('Leave empty to read it from the endpoint (auto on R2).') }),
      textRow(settings, draft, 'KALKA_BACKUP_ACCESS_KEY_ID', t('Access key ID')),
      textRow(settings, draft, 'KALKA_BACKUP_SECRET_ACCESS_KEY', t('Secret access key'), { secret: true }),
      textRow(settings, draft, 'KALKA_BACKUP_PREFIX', t('Folder'), { placeholder: 'kalka-backups', note: t('Backups go under this folder of the bucket, one folder per backup.') }),
      el('div', { class: 'settings-row' }, el('div', { class: 'name' }, t('Check'), checkResult), el('div', { class: 'value' }, check))
    ] })
    const planSection = settingsSection({ title: t('When'), about: t('It starts within the hour after this time.'), rows: [
      dropdownRow(settings, draft, 'KALKA_BACKUP_HOUR', t('Every day at'), String(backups.hour), hours, backups.nextAt ? t('Next one on {0}.', new Date(backups.nextAt).toLocaleDateString(locale(), { weekday: 'long' })) : t('Set up the storage first.')),
      dropdownRow(settings, draft, 'KALKA_BACKUP_RETENTION_DAYS', t('Keep for'), keep, keepOptions, t('Older backups are deleted from the bucket.'))
    ] })
    const runNow = el('button', { type: 'button', class: 'btn soft', disabled: !backups.configured || Boolean(running), onclick: async () => {
      runNow.disabled = true
      try { await api('POST', '/api/ee/backups/run'); toast(t('Backup started')); route() } catch (e) { toast(e.message); runNow.disabled = false }
    } }, icon('database-01'), running ? t('Backing up…') : t('Back up now'))
    const last = backups.runs.find((run) => run.status === 'done')
    const summary = last ? t('Last one {0}, {1}, {2}', ago(last.finishedAt), plural(last.documents, '{0} file', '{0} files'), K.bytes(last.bytes)) : t('One copy a day, in your own storage')
    frame('backups', summary, t('Backups'), [runNow, save.button], [save.error,
      backups.runs.length
        ? [el('div', { class: 'glass list' }, backups.runs.map(runRow)), el('p', { class: 'hint' }, t('Open a backup to restore a file from it.'))]
        : el('section', { class: 'empty' }, el('p', {}, backups.configured ? t('No backup yet. The first one runs within the hour, or now with Back up now.') : t('Set up the storage below, and the first backup runs within the hour.'))),
      el('div', { style: { height: '30px' } }),
      planSection, storageSection
    ])
    if (running) backupTimer = setTimeout(() => { if (location.hash === '#/server/backups') route() }, 3000)
  }

  // ---------- Provisioning (SCIM) ----------

  function tokenDialog(token) {
    dialog(t('Provisioning token'), t('Paste it in your identity provider now: it is shown once. Making a new one stops this one.'),
      el('div', { class: 'copyline' }, el('code', { style: { wordBreak: 'break-all' } }, token), el('button', { type: 'button', class: 'btn soft small', onclick: () => copy(token, t('Token copied')) }, icon('copy-01', 14), t('Copy'))),
      el('button', { type: 'button', class: 'btn', onclick: () => { closeDialog(); route() } }, t('Done')))
  }

  async function viewScim() {
    if (!hasFeature('scim')) {
      return frame('scim', t('Accounts that follow your identity provider'), t('Directory'), null,
        businessGate(t('Accounts that follow your directory'), t('With SCIM 2.0, Okta, Microsoft Entra ID, Authentik and other identity providers create accounts, keep names and emails current, deactivate people who leave, and push groups that give roles. It comes with Kalka Business.')))
    }
    const scim = await api('GET', '/api/ee/scim')
    const makeToken = async () => {
      if (scim.token && !(await confirmDialog(t('Make a new token?'), t('The current token stops working at once: update it in your identity provider.'), t('Make a new token'), true))) return
      try { tokenDialog((await api('POST', '/api/ee/scim/token')).token) } catch (e) { toast(e.message) }
    }
    const revoke = async () => {
      if (!(await confirmDialog(t('Revoke the token?'), t('Your identity provider can no longer create or change accounts until you make a new token.'), t('Revoke'), true))) return
      try { await api('DELETE', '/api/ee/scim/token'); toast(t('Token revoked')); route() } catch (e) { toast(e.message) }
    }
    const tokenRow = scim.token
      ? settingsRow(t('Token'), [el('button', { type: 'button', class: 'btn soft', onclick: makeToken }, icon('refresh'), t('New token')), el('button', { type: 'button', class: 'btn danger', onclick: revoke }, t('Revoke'))],
        t('Made {0}', ago(scim.token.createdAt)) + ', ' + (scim.token.lastUsedAt ? t('last used {0}', ago(scim.token.lastUsedAt)) : t('never used yet')))
      : settingsRow(t('Token'), el('button', { type: 'button', class: 'btn', onclick: makeToken }, icon('key-01'), t('Make a token')), t('No token yet.'))
    const roleName = (role) => role ? ROLES[role].label : t('cannot sign in')
    const groupRows = scim.groups.length
      ? scim.groups.map((group) => settingsRow(group.displayName, el('span', { style: { color: 'var(--sub)' }, title: group.role ? null : t('Add the group’s name to Administrators, Editors or Viewers under Single sign-on.') }, group.role ? ROLES[group.role].label : t('No role of its own')),
        plural(group.members, '{0} member', '{0} members') + (group.externalId ? ', ' + t('ID {0}', group.externalId) : '')))
      : settingsRow(t('No group yet'), null, t('In your identity provider, push the groups that should give roles.'))
    frame('scim', scim.provisionedUsers ? t('{0} managed by your identity provider, {1}', plural(scim.provisionedUsers, '{0} account', '{0} accounts'), plural(scim.groups.length, '{0} group', '{0} groups')) : t('Accounts that follow your identity provider'), t('Directory'), null, [
      settingsSection({ title: t('Connection'), about: t('Add a SCIM 2.0 app with this address and token. Okta: Provisioning, To App. Microsoft Entra ID: Enterprise application, Provisioning, Automatic. Authentik: a SCIM provider.'),
        status: scim.token ? state(t('Token set'), 'ok') : state(t('No token')), rows: [copyRow(t('Base URL'), scim.baseUrl, t('SCIM 2.0, with Users and Groups.')), tokenRow] }),
      settingsSection({ title: t('Groups'), about: [t('A group gives a role when its name (or its ID, for Entra) is listed under'), ' ', el('a', { class: 'link', href: '#/server/sso' }, t('Single sign-on')), '. ' + t('Everyone else: {0}.', roleName(scim.defaultRole))], rows: groupRows })
    ])
  }

  // ---------- Single sign-on: started here, finished here (PKCE) ----------

  const SSO_KEY = 'kalka:sso:'
  const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

  /** The start address, with a challenge whose verifier stays in this browser until the code comes back. */
  async function ssoStartUrl() {
    const flow = b64url(crypto.getRandomValues(new Uint8Array(16)))
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)))
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
    try { localStorage.setItem(SSO_KEY + flow, JSON.stringify({ verifier, at: Date.now() })) } catch { /* private mode: the exchange will say so */ }
    return server.auth.sso.startPath + '?return=' + encodeURIComponent(location.origin + '/?sso=' + flow) + '&code_challenge=' + challenge + '&code_challenge_method=S256'
  }

  function takeSsoVerifier(flow) {
    if (!flow) return null
    try {
      const saved = JSON.parse(localStorage.getItem(SSO_KEY + flow) ?? 'null')
      localStorage.removeItem(SSO_KEY + flow)
      return saved && Date.now() - saved.at < 15 * 60 * 1000 ? saved.verifier : null
    } catch { return null }
  }

  // ---------- Router ----------

  async function route() {
    // A page asked for while another loads comes right after it.
    if (routing) { routeAgain = true; return }
    routing = true
    closePop(); closeDialog()
    try {
      if (!server) server = await api('GET', '/api/server')
      // A single sign-on comes back with a one-time code (or an error) in the query.
      const params = new URLSearchParams(location.search)
      if (params.get('code')) {
        history.replaceState(null, '', '/' + location.hash)
        // Only a sign-in this browser started: a code from a link someone sent would sign in as them.
        const verifier = takeSsoVerifier(params.get('sso'))
        if (!verifier) toast(t('This sign-in was not started here. Sign in again.'))
        else try { const result = await api('POST', '/api/auth/exchange', { code: params.get('code'), verifier }); setToken(result.token); me = result.user } catch (e) { toast(e.message) }
      }
      if (params.get('error')) { history.replaceState(null, '', '/' + location.hash); toast(params.get('error')) }
      const hash = location.hash
      if (server.setupRequired) return viewSetup()
      if (hash.startsWith('#invite=')) return viewInvite(hash.slice(8))
      if (hash.startsWith('#reset=')) return viewReset(hash.slice(7))
      if (hash === '#/forgot') return viewForgot()
      if (!me && token()) me = await api('GET', '/api/me').catch(() => null)
      if (!me) { setToken(null); return viewSignIn() }
      const [page, sub] = hash.slice(2).split('/')
      if (counts.files === null) await loadCounts()
      try {
        if (page === 'files') return await viewFiles()
        if (page === 'account') return viewAccount()
        if (page === 'people' && isAdmin()) return await viewPeople()
        if ((page === 'server' || page === 'settings') && isAdmin()) {
          const views = { sso: viewSso, email: viewEmail, github: viewGitHub, license: viewLicense, audit: viewAudit, backups: viewBackups, scim: viewScim }
          return await (Object.hasOwn(views, sub || '') ? views[sub] : viewGeneral)()
        }
        // A page this account may not see shows Home, at Home's own address.
        if (page && page !== 'home') history.replaceState(null, '', '#/home')
        return await viewHome()
      } catch (e) {
        if (!me) return viewSignIn()
        frame(sub || page || 'home', server.name, t('Something went wrong'), null, el('section', { class: 'empty' }, el('p', {}, e.message), el('button', { type: 'button', class: 'btn', onclick: route }, icon('refresh'), t('Try again'))))
      }
    } catch (e) {
      screen(t('Something went wrong'), e.message, el('button', { type: 'button', class: 'btn', onclick: route }, icon('refresh'), t('Try again')))
    } finally {
      routing = false
      if (routeAgain) { routeAgain = false; setTimeout(route) }
    }
  }

  window.addEventListener('hashchange', route)
  route()
})()
