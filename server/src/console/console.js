// The Kalka Server console: one page, routed by the address's hash, drawn with the console kit
// (window.K). Plain browser JavaScript, embedded by scripts/embed-console.mjs; it talks only to
// this server's own API.
;(() => {
  'use strict'
  const K = window.K
  const { el, icon, stat, meter, portrait, state, settingsRow, settingsSection, toast, copy, menu, closePop, dropdown, dialog, closeDialog, confirmDialog, form, screen, shell, nav, when, colorOf } = K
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
    admin: { label: 'Administrator', desc: 'Also manages people, sign-in and the license' },
    editor: { label: 'Editor', desc: 'Opens, edits and creates files' },
    viewer: { label: 'Viewer', desc: 'Follows the work live, for clients and reviewers' }
  }
  const roleOptions = () => ['admin', 'editor', 'viewer'].map((id) => ({ value: id, label: ROLES[id].label, desc: ROLES[id].desc }))
  const isAdmin = () => me && me.role === 'admin'
  const canEdit = () => me && me.role !== 'viewer'
  /** A moment inside a sentence: “2 h ago”, but “Dec 22” keeps its capital. */
  const ago = (at) => { const text = when(at); return /^(Now|Never|Just|Yesterday|Today|\d)/.test(text) ? text.toLowerCase() : text }
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')

  // ---------- Signed out ----------

  function signedIn(result) {
    setToken(result.token)
    me = result.user
    location.hash = '#/home'
    route()
  }

  const foot = () => [el('span', {}, 'Kalka Server ' + server.version), el('a', { href: 'https://kalka.design', target: '_blank', rel: 'noopener' }, 'Get Kalka for desktop')]

  function ssoButton() {
    if (!server.auth.sso) return null
    return el('button', { type: 'button', class: 'btn soft', onclick: async () => { location.href = await ssoStartUrl() } },
      icon('login-01'), 'Continue with ' + server.auth.sso.label)
  }

  function viewSignIn() {
    const sso = ssoButton()
    const card = []
    if (sso) card.push(sso)
    if (server.auth.password) {
      if (sso) card.push(el('div', { class: 'or' }, 'or with your email'))
      card.push(form([{ name: 'email', label: 'Email', type: 'email', autocomplete: 'username', placeholder: 'you@company.com' }, { name: 'password', label: 'Password', type: 'password', autocomplete: 'current-password' }],
        el('button', { type: 'submit', class: 'btn' }, 'Sign in'),
        async (values) => signedIn(await api('POST', '/api/auth/login', values))),
      el('div', { class: 'links' }, el('a', { href: '#/forgot' }, 'Forgot your password?')))
    }
    if (!card.length) card.push(el('p', { style: { margin: 0, color: 'var(--sub)' } }, 'No way to sign in is set up yet. Ask the person who runs this server.'))
    screen('Design together, on your own server.', 'Your team’s files stay with you, and everyone edits them live.', card, foot(), { heading: 'Sign in', intro: 'to ' + server.name, home: server.name })
  }

  function viewForgot() {
    const card = server.email
      ? [form([{ name: 'email', label: 'Email', type: 'email', autocomplete: 'username', placeholder: 'you@company.com' }],
        el('button', { type: 'submit', class: 'btn' }, 'Send me a link'),
        async (values) => {
          await api('POST', '/api/auth/forgot', values)
          screen('Check your email', 'If an account uses this address, a link is on its way. It works for an hour.', el('a', { href: '#/', class: 'btn soft' }, 'Back to sign in'), foot(), { home: server.name })
        }), el('div', { class: 'links' }, el('a', { href: '#/' }, 'Back to sign in'))]
      : [el('p', { style: { margin: 0, color: 'var(--sub)' } }, 'Email is not set up on this server. Ask an administrator for a reset link.'),
        el('a', { href: '#/', class: 'btn soft' }, 'Back to sign in')]
    screen('Forgot your password?', server.email ? 'We email you a link to choose a new one.' : null, card, foot(), { home: server.name })
  }

  function viewReset(code) {
    screen('Choose a new password', null, form([{ name: 'password', label: 'New password', type: 'password', autocomplete: 'new-password', hint: '10 characters or more.' }],
      el('button', { type: 'submit', class: 'btn' }, 'Save password'),
      async (values) => { const result = await api('POST', '/api/auth/reset', { code, password: values.password }); history.replaceState(null, '', '/'); signedIn(result) }), foot(), { home: server.name })
  }

  async function viewInvite(code) {
    // The invitation is checked before the form, so nobody fills it in for nothing.
    let offer
    try { offer = await api('POST', '/api/auth/invite', { invite: code }) } catch (e) {
      screen('This invitation does not work', e.message + ' Ask whoever invited you for a new link.', el('a', { href: '#/', class: 'btn soft', onclick: () => history.replaceState(null, '', '/') }, 'Go to sign in'), foot(), { home: server.name })
      return
    }
    const sso = ssoButton()
    const card = []
    if (sso) card.push(sso)
    if (server.auth.password) {
      if (sso) card.push(el('div', { class: 'or' }, 'or create a password'))
      card.push(form([
        { name: 'name', label: 'Your name', autocomplete: 'name' },
        { name: 'email', label: 'Email', type: 'email', autocomplete: 'username', placeholder: 'you@company.com', value: offer.email || undefined, readonly: Boolean(offer.email) },
        { name: 'password', label: 'Password', type: 'password', autocomplete: 'new-password', hint: '10 characters or more.' }
      ], el('button', { type: 'submit', class: 'btn' }, 'Create my account'),
      async (values) => { const result = await api('POST', '/api/auth/register', { ...values, invite: code }); history.replaceState(null, '', '/'); signedIn(result) }))
    }
    screen('Join ' + server.name, 'You were invited to design together on this Kalka server, as ' + ROLES[offer.role].label.toLowerCase() + '.', card, foot(), { heading: 'Your account', home: server.name })
  }

  function viewSetup() {
    const setup = { step: 0, code: '', account: null }
    const STEPS = [
      ['Your setup code', 'The one you chose when you deployed the server.'],
      ['Your account', 'You become the server’s administrator.'],
      ['Name the server', 'What your team sees in Kalka.']
    ]
    function progress() {
      return el('div', { class: 'step' }, STEPS.map((_, i) => el('i', { class: i <= setup.step ? 'on' : null })), el('span', {}, (setup.step + 1) + ' of 3'))
    }
    function buttons(label) {
      return el('div', { style: { display: 'flex', gap: '8px' } },
        el('button', { type: 'button', class: 'btn ghost', onclick: () => { setup.step--; render() } }, icon('arrow-left-01'), 'Back'),
        el('button', { type: 'submit', class: 'btn', style: { flex: '1' } }, label))
    }
    function render() {
      let body
      if (setup.step === 0) {
        body = form([{ name: 'code', label: 'Setup code', type: 'password', value: setup.code, autocomplete: 'off', hint: 'The value of KALKA_SETUP_CODE.' }],
          el('button', { type: 'submit', class: 'btn' }, 'Continue'),
          async (values) => {
            if (!values.code.trim()) throw new Error('Type the setup code.')
            // Checked here, so a wrong code is said on this step, not after the account.
            await api('POST', '/api/setup/check', { code: values.code })
            setup.code = values.code; setup.step = 1; render()
          })
      } else if (setup.step === 1) {
        const account = setup.account || {}
        body = form([
          { name: 'name', label: 'Your name', autocomplete: 'name', value: account.name },
          { name: 'email', label: 'Email', type: 'email', autocomplete: 'username', value: account.email, placeholder: 'you@company.com' },
          { name: 'password', label: 'Password', type: 'password', autocomplete: 'new-password', hint: '10 characters or more.' }
        ], buttons('Continue'), async (values) => {
          if (values.password.length < 10) throw new Error('Use a password of at least 10 characters.')
          setup.account = values; setup.step = 2; render()
        })
      } else {
        body = form([{ name: 'serverName', label: 'Name', value: server.name === 'Kalka' ? '' : server.name, placeholder: 'Acme Design' }],
          buttons('Create the server'), async (values) => {
            const result = await api('POST', '/api/setup', { ...setup.account, code: setup.code, serverName: values.serverName || undefined })
            server = await api('GET', '/api/server')
            signedIn(result)
            setTimeout(openConnect, 300)
          })
      }
      const [heading, intro] = STEPS[setup.step]
      screen('Your server is up.', 'Your files stay with you. Three answers, and your team can come in.', body, foot(), { heading, intro, home: 'Kalka Server' })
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
    const items = [{ id: 'home', label: 'Home', icon: 'home-01', href: '#/home' }, { id: 'files', label: 'Files', icon: 'folder-01', href: '#/files', count: counts.files }]
    if (isAdmin()) {
      items.push({ id: 'people', label: 'People', icon: 'user-group', href: '#/people', count: counts.people },
        { group: 'Server' },
        { id: 'general', label: 'General', icon: 'settings-02', href: '#/server' },
        { id: 'sso', label: 'Single sign-on', icon: 'key-01', href: '#/server/sso' },
        { id: 'email', label: 'Email', icon: 'mail-01', href: '#/server/email' },
        { id: 'github', label: 'GitHub', icon: 'github', href: '#/server/github' },
        { id: 'license', label: 'License', icon: 'credit-card', href: '#/server/license' },
        { group: 'With Business' },
        { id: 'audit', label: 'Audit log', icon: 'task-01', href: '#/server/audit' },
        { id: 'backups', label: 'Backups', icon: 'database-01', href: '#/server/backups' },
        { id: 'scim', label: 'Directory', icon: 'user', href: '#/server/scim' })
    }
    const side = [
      el('a', { class: 'brand', href: '#/home', style: { textDecoration: 'none' } }, K.mark(30),
        el('span', { class: 'name' }, el('b', {}, server.name), el('span', {}, 'Your server, ' + server.version))),
      nav(items, active),
      el('div', { class: 'side-gap' }),
      el('nav', { class: 'nav side-links', 'aria-label': 'Help' },
        el('a', { href: '#', title: 'Copy the address', onclick: (event) => { event.preventDefault(); copy(location.origin, 'Address copied: paste it in Kalka, Settings, Server') } }, icon('copy-01', 16), el('span', { class: 'label-text' }, 'Copy the address')),
        el('a', { href: DOCS_URL, target: '_blank', rel: 'noopener', title: 'Documentation' }, icon('book-open-02', 16), el('span', { class: 'label-text' }, 'Documentation'))),
      el('a', { class: 'side-foot', href: '#/account', title: 'Account and appearance', 'aria-current': active === 'account' ? 'page' : null }, portrait(me.name, 30, 'Your portrait'),
        el('span', { class: 'who' }, el('span', {}, me.name), el('span', {}, 'Your account')), icon('arrow-right-01', 14))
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
  function fileName(doc) { return (doc.name.replace(/[\\/:*?"<>|]+/g, '-') || 'Untitled') + '-' + doc.id.slice(0, 6) + '.kalka' }
  async function download(doc) {
    const data = doc.hasFile ? await fileBytes(doc) : null
    if (data) save(new Blob([data]), fileName(doc))
    else toast('Open it in Kalka once: no file has been saved yet.')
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
    toast('Preparing the export…')
    const entries = []
    for (const doc of docs) { if (!doc.hasFile) continue; const data = await fileBytes(doc); if (data) entries.push({ name: fileName(doc), data }) }
    if (!entries.length) { toast('No file has been saved on the server yet.'); return }
    save(zip(entries), 'kalka-export-' + new Date().toISOString().slice(0, 10) + '.zip')
  }

  /** A file: its folder opens it in Kalka where the server names a web editor, and the button holds everything else. */
  function fileCard(doc) {
    const openMenu = () => fileMenu(more, doc)
    const more = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'More for ' + doc.name, 'aria-haspopup': 'menu', onclick: openMenu }, icon('more-horizontal', 17))
    return K.folder({ id: doc.id, name: doc.name, about: fileNews(doc), more, menu: openMenu, open: server.editor
      ? { href: fileLink(doc), target: '_blank', rel: 'noopener', 'aria-label': 'Open ' + doc.name + ' in Kalka' }
      : { 'aria-label': doc.name, 'aria-haspopup': 'menu', onclick: openMenu } })
  }

  /** The line under a file's name: who is on it, a version to apply, or when it changed; and what is special about it. */
  function fileNews(doc) {
    const special = [doc.branchOf ? 'Branch' : null, doc.linkRole === 'view' ? 'View only' : null].filter(Boolean).join(', ')
    const why = [doc.branchOf ? 'Kalka merges it back into the file it comes from.' : null, doc.linkRole === 'view' ? 'Members open it read-only, except whoever made it and administrators.' : null].filter(Boolean).join(' ') || null
    const say = (text) => special ? special + ', ' + text[0].toLowerCase() + text.slice(1) : text
    if (doc.live) return state(say(doc.live + ' now'), 'ok', why)
    if (doc.pending) return state(say('New version'), 'warn', 'A version uploaded by ' + doc.pending.by + ' ' + ago(doc.pending.at) + ' waits for Kalka to apply it.')
    return el('span', { class: 'sub', title: why }, special ? special + ', ' + ago(doc.updatedAt) : 'Edited ' + ago(doc.updatedAt))
  }

  /** The file's address in the web editor the server names, which asks to sign in here if needed. */
  function fileLink(doc) {
    const slug = doc.name.normalize('NFKD').replace(/\p{Mn}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '') || 'untitled'
    return server.editor.replace(/\/+$/, '') + '/design/' + doc.id + '/' + slug + '?server=' + encodeURIComponent(location.origin)
  }

  function fileMenu(anchor, doc) {
    const items = [
      el('div', { class: 'head' }, el('span', {}, doc.name), el('span', {}, doc.live ? doc.live + ' open now' : 'Edited ' + ago(doc.updatedAt))),
      ...(server.editor
        ? [el('a', { role: 'menuitem', href: fileLink(doc), target: '_blank', rel: 'noopener', onclick: closePop }, icon('plug-01'), 'Open in Kalka'),
            el('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); copy(fileLink(doc), 'Link copied') } }, icon('link-01'), 'Copy link')]
        : [el('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); openConnect() } }, icon('plug-01'), 'Connect Kalka')]),
      el('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); download(doc) } }, icon('download-01'), 'Download .kalka')
    ]
    // How members who open it may use it: whoever made the file, or an administrator, chooses.
    const sharing = doc.linkRole === 'view' ? 'Members can view' : 'Members can edit'
    if (isAdmin() || (me && doc.createdBy === me.id)) {
      const next = doc.linkRole === 'view' ? 'edit' : 'view'
      items.push(el('button', { type: 'button', role: 'menuitem', 'data-link-role': doc.linkRole, onclick: async () => {
        closePop()
        try { await api('PATCH', '/api/documents/' + doc.id, { linkRole: next }); toast(next === 'view' ? 'Members now open it read-only' : 'Members can edit it again'); route() } catch (e) { toast(e.message, 'wrong') }
      } }, icon(next === 'view' ? 'view' : 'edit-02'), next === 'view' ? 'Share to view only' : 'Share to edit'))
    } else {
      items.push(el('div', { class: 'head', 'data-link-role': doc.linkRole }, el('span', {}, sharing)))
    }
    if (canEdit()) items.push(el('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); gitDialog(doc) } }, icon('github'), 'GitHub…'))
    if (canEdit()) {
      items.push(el('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); renameFile(doc) } }, icon('edit-02'), 'Rename'),
        el('hr'),
        el('button', { type: 'button', role: 'menuitem', class: 'danger', onclick: async () => {
          closePop()
          if (!(await confirmDialog('Move ' + doc.name + ' to the trash?', 'Everyone loses it, in the app too. It can be restored from the trash in Kalka for 30 days.', 'Move to trash', true))) return
          try { await api('DELETE', '/api/documents/' + doc.id); toast('Moved to the trash'); route() } catch (e) { toast(e.message, 'wrong') }
        } }, icon('delete-02'), 'Delete'))
    }
    menu(anchor, items)
  }

  /** The file's link to a GitHub folder: link it, pull or push now, or unlink it. */
  async function gitDialog(doc) {
    let status
    try { status = await api('GET', '/api/documents/' + doc.id + '/git') } catch (e) { toast(e.message, 'wrong'); return }
    const owner = isAdmin() || (me && doc.createdBy === me.id)
    const error = el('p', { class: 'error', role: 'alert' })
    const cancel = el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, 'Close')
    const run = (button, task) => async () => {
      error.textContent = ''
      button.disabled = true
      try { await task() } catch (e) { error.textContent = e.message; button.disabled = false }
    }
    const link = status.link
    if (!link) {
      if (!status.configured) {
        dialog('GitHub', 'An administrator sets a GitHub token in the server settings first.', [], isAdmin() ? [cancel, el('a', { class: 'btn', href: '#/server/github', onclick: closeDialog }, 'Open settings')] : [cancel])
        return
      }
      if (!owner) { dialog('GitHub', 'Only whoever made this file, or an administrator, can link it to GitHub.', [], [cancel]); return }
      const field = (label, placeholder, value) => el('label', { class: 'stack' }, label,
        el('input', { class: 'field', placeholder, value: value || '', autocomplete: 'off', spellcheck: 'false' }))
      const repo = field('Repository', 'owner/name')
      const branch = field('Branch', 'main', 'main')
      const path = field('Folder', 'design (empty for the repository’s root)')
      const value = (node) => node.querySelector('input').value
      const submit = el('button', { type: 'button', class: 'btn' }, 'Link')
      submit.onclick = run(submit, async () => {
        const next = await api('PUT', '/api/documents/' + doc.id + '/git', { repo: value(repo), branch: value(branch), path: value(path) })
        closeDialog()
        toast(next.link && next.link.error ? next.link.error : 'Linked to ' + next.link.repo)
        gitDialog(doc)
      })
      dialog('Link to GitHub', 'Kalka commits this file as a folder of HTML, CSS and JSON. A folder already there replaces the file, which keeps its current state as a version.', [repo, branch, path, error], [cancel, submit])
      return
    }
    const where = link.repo + (link.path ? '/' + link.path : '') + ' on ' + link.branch
    const synced = link.error
      ? state(link.error, 'warn')
      : el('span', { class: 'sub' }, link.syncedAt ? 'In sync with ' + (link.commit || '').slice(0, 7) + ', ' + ago(link.syncedAt) + '.' : 'Not synced yet.')
    const sync = (kind, label) => {
      const button = el('button', { type: 'button', class: 'btn soft' }, label)
      button.onclick = run(button, async () => {
        const result = await api('POST', '/api/documents/' + doc.id + '/git/' + kind)
        closeDialog()
        toast(result.message || (result.status === 'unchanged' ? 'Already in sync' : result.status === 'pulled' ? 'Pulled: Kalka applies it when the file is open' : 'Pushed'))
        route()
      })
      return button
    }
    const unlink = el('button', { type: 'button', class: 'btn ghost danger' }, 'Unlink')
    unlink.onclick = run(unlink, async () => { await api('DELETE', '/api/documents/' + doc.id + '/git'); closeDialog(); toast('Unlinked'); route() })
    dialog('GitHub', where, [synced, status.webhook ? null : el('p', { style: { margin: 0, color: 'var(--sub)' } }, 'No webhook is set up: pull to take what people pushed.'), error],
      [owner ? unlink : null, cancel, sync('pull', 'Pull'), sync('push', 'Push')])
  }

  function renameFile(doc) {
    const input = el('input', { class: 'field', value: doc.name, 'aria-label': 'Name' })
    const error = el('p', { class: 'error', role: 'alert' })
    const submit = async () => {
      try { await api('PATCH', '/api/documents/' + doc.id, { name: input.value }); closeDialog(); toast('Renamed'); route() } catch (e) { error.textContent = e.message }
    }
    input.addEventListener('keydown', (event) => { if (event.key === 'Enter') submit() })
    dialog('Rename', null, [input, error], [
      el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, 'Cancel'),
      el('button', { type: 'button', class: 'btn', onclick: submit }, 'Save')])
    input.select()
  }

  function emptyFiles() {
    if (!canEdit()) return el('div', { class: 'empty' }, el('h2', {}, 'No files yet'), el('p', {}, 'Files your team saves here will appear.'))
    return el('div', { class: 'empty' }, el('h2', {}, 'No files yet'),
      el('p', {}, 'Connect Kalka to this server, then open Share and choose Save on ' + server.name + '.'),
      el('button', { type: 'button', class: 'btn', onclick: openConnect }, icon('plug-01'), 'Connect Kalka'))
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
      empty.replaceChildren(!docs.length ? emptyFiles() : !shown.length ? el('p', { class: 'hint' }, fileFilter.tab === 'live' ? 'Nobody is editing a file right now.' : 'No file matches.') : '')
    }
    const tabs = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Show' }, [['all', 'All'], ['live', 'Open now'], ['week', 'This week']].map(([id, label]) =>
      el('button', { type: 'button', role: 'radio', 'aria-checked': String(fileFilter.tab === id), onclick: (event) => {
        fileFilter.tab = id
        for (const b of tabs.children) b.setAttribute('aria-checked', String(b === event.currentTarget))
        fill()
      } }, label)))
    const search = el('input', { 'aria-label': 'Search files', placeholder: 'Search files', value: fileFilter.query, oninput: (event) => { fileFilter.query = event.target.value; fill() } })
    const saved = docs.filter((doc) => doc.hasFile).length
    frame('files', docs.length ? plural(docs.length, 'file') + ' saved on this server' : 'Nothing saved on this server yet', 'Files', [
      saved ? el('button', { type: 'button', class: 'btn soft', onclick: () => exportAll(docs) }, icon('download-01'), 'Export all') : null,
      el('button', { type: 'button', class: 'btn', onclick: openConnect }, icon('plug-01'), 'Open in Kalka')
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
    return hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  }

  function daysLeft(date) {
    return Math.max(0, Math.ceil((new Date(date + 'T23:59:59Z').getTime() - Date.now()) / 86400e3))
  }

  const longDay = (date) => new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  const planName = (license) => license && license.valid ? (license.customer ? 'Business' : 'Community') : null
  const SEATS_HELP = 'Editors and administrators who signed in with single sign-on in the last 90 days. Viewers are free.'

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
      stat({ icon: 'folder-01', label: 'Files', value: docs.length, sub: docs.filter((doc) => doc.updatedAt >= week).length + ' changed this week' }),
      stat({ icon: 'view', label: 'Open now', value: open, sub: open ? 'Kalka windows on these files' : 'nobody is editing', tip: 'Kalka windows connected to this server right now, agents included.' })
    ]
    if (active) cards.push(stat({ icon: 'user-group', label: 'People', value: active.length, sub: active.filter((user) => user.role !== 'viewer').length + ' can edit' }))
    if (plan) {
      cards.push(stat({ icon: 'credit-card', label: 'Seats', value: license.usedSeats + ' of ' + license.seats, sub: plan + ' license', tip: SEATS_HELP }))
    }
    const manage = (href, label) => isAdmin() ? el('a', { class: 'btn soft', href }, label) : null
    const methods = [server.auth.password ? 'password' : null, server.auth.sso ? server.auth.sso.label : null].filter(Boolean).join(' and ')
    const rows = [
      settingsRow('Address', el('button', { type: 'button', class: 'btn soft', onclick: () => copy(location.origin, 'Address copied') }, icon('copy-01', 15), 'Copy'), location.host, 'link-01'),
      settingsRow('License', manage('#/server/license', plan ? 'See' : 'Add a key'), plan ? plan + (license.customer ? ' for ' + license.customer : '') + (license.expiresAt ? ', until ' + longDay(license.expiresAt) + ' (' + plural(daysLeft(license.expiresAt), 'day') + ' left)' : '') : 'Free and open source, no license needed', 'credit-card'),
      settingsRow('Sign-in', methods ? state('On', 'ok') : state('None', 'warn'), methods ? 'With ' + methods : 'No way to sign in is set up', 'login-01'),
      settingsRow('Email', server.email ? state('Ready', 'ok') : manage('#/server/email', 'Set up'), server.email ? 'Invitations and reminders go out from your mail server' : 'Not set up: invitations are links you send yourself', 'mail-01')
    ]
    if (backups) {
      const last = backups.runs.find((run) => run.status !== 'running')
      rows.push(settingsRow('Backup', !backups.configured ? manage('#/server/backups', 'Set up') : !last ? state('Waiting') : last.status === 'done' ? state('Done', 'ok') : state('Failed', 'bad'),
        !backups.configured ? 'Not set up yet' : last ? longDate(last.startedAt) + ', ' + plural(last.documents, 'file') : 'The first one runs within the hour', 'database-01'))
    }
    frame('home', new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), greeting() + ', ' + me.name.split(/\s+/)[0], [
      isAdmin() ? el('button', { type: 'button', class: 'btn soft', onclick: async () => { try { openInvite(await api('GET', '/api/settings')) } catch (e) { toast(e.message, 'wrong') } } }, icon('user-add-01'), 'Invite') : null,
      el('button', { type: 'button', class: 'btn', onclick: openConnect }, icon('plug-01'), 'Open in Kalka')
    ], [
      el('section', { class: 'stats' }, cards),
      el('div', { class: 'block-head' }, el('h2', {}, 'Recent files'), docs.length ? el('a', { class: 'link', href: '#/files' }, 'All files') : null),
      recent.length ? el('div', { class: 'files' }, recent.map(fileCard)) : emptyFiles(),
      el('h2', { class: 'block-title' }, 'This server'),
      el('div', { class: 'rows' }, rows)
    ])
  }

  // ---------- People ----------

  function roleBadge(role) {
    return el('span', { class: 'quiet role-own' }, ROLES[role].label)
  }

  function linkDialog(title, lead, url, done) {
    dialog(title, lead,
      el('div', { class: 'copyline' }, el('code', {}, url), el('button', { type: 'button', class: 'btn soft small', onclick: () => copy(url, 'Link copied') }, icon('copy-01', 14), 'Copy')),
      el('button', { type: 'button', class: 'btn', onclick: () => { closeDialog(); if (done) done() } }, 'Done'))
  }

  function userMenu(anchor, user, ssoLabel) {
    const items = [el('div', { class: 'head' }, el('span', {}, user.name), el('span', {}, user.source === 'sso' ? 'Signs in with ' + ssoLabel : 'Signs in with a password'))]
    if (user.source === 'local') items.push(el('button', { type: 'button', role: 'menuitem', onclick: async () => {
      closePop()
      try {
        const reset = await api('POST', '/api/users/' + user.id + '/reset')
        linkDialog('Password reset link', reset.emailed ? 'Sent to ' + user.email + '. You can also send it yourself; it works once, for an hour.' : 'Send this link to ' + user.name + '. It works once, for an hour.', reset.url)
      } catch (e) { toast(e.message, 'wrong') }
    } }, icon('key-01'), 'Reset password'))
    items.push(el('button', { type: 'button', role: 'menuitem', onclick: async () => {
      closePop()
      try { await api('PATCH', '/api/users/' + user.id, { disabled: !user.disabled }); toast(user.disabled ? user.name + ' can sign in again' : user.name + ' is disabled'); route() } catch (e) { toast(e.message, 'wrong') }
    } }, icon(user.disabled ? 'checkmark-circle-02' : 'cancel-circle'), user.disabled ? 'Enable' : 'Disable'),
    el('hr'),
    el('button', { type: 'button', role: 'menuitem', class: 'danger', onclick: async () => {
      closePop()
      if (!(await confirmDialog('Delete ' + user.name + '’s account?', 'Their files stay. This cannot be undone.', 'Delete account', true))) return
      try { await api('DELETE', '/api/users/' + user.id); toast('Account deleted'); route() } catch (e) { toast(e.message, 'wrong') }
    } }, icon('delete-02'), 'Delete account'))
    menu(anchor, items)
  }

  async function viewPeople() {
    const [users, invites, settings] = await Promise.all([api('GET', '/api/users'), api('GET', '/api/invites'), api('GET', '/api/settings')])
    const license = settings.license
    const ssoLabel = settings.values.KALKA_OIDC_LABEL || 'single sign-on'
    const active = users.filter((user) => !user.disabled)
    const editors = active.filter((user) => user.role !== 'viewer').length
    counts.people = active.length
    const rows = users.map((user) => {
      const self = user.id === me.id
      return el('tr', { class: user.disabled ? 'off' : null },
        el('td', {}, el('span', { class: 'person' }, portrait(user.name, 30, 'Portrait of ' + user.name), el('span', {}, el('b', {}, user.name + (self ? ' (you)' : '')), el('small', {}, user.email)))),
        el('td', {}, self ? roleBadge(user.role) : dropdown({ value: user.role, label: 'Role of ' + user.name, options: roleOptions(), onChange: async (role) => {
          await api('PATCH', '/api/users/' + user.id, { role })
          toast(user.name + ' is now ' + ROLES[role].label.toLowerCase())
        } })),
        el('td', { class: 'quiet wide-only' }, user.source === 'sso' ? ssoLabel : 'Password',
          user.provisioned ? [' ', el('span', { title: 'Managed by your identity provider through SCIM' }, '(directory)')] : null),
        el('td', { class: 'quiet wide-only' }, user.disabled ? state('Disabled', 'warn') : when(user.lastSeenAt)),
        el('td', { class: 'end' }, self ? null : el('button', { type: 'button', class: 'icon-btn', style: { marginLeft: 'auto' }, 'aria-label': 'More for ' + user.name, 'aria-haspopup': 'menu', onclick: (event) => userMenu(event.currentTarget, user, ssoLabel) }, icon('more-horizontal', 17))))
    })
    const inviteRows = invites.map((invite) => el('div', { class: 'row' },
      el('span', { class: 'lead' }, icon(invite.email ? 'mail-send-01' : 'link-01', 18)),
      el('span', { class: 'grow' }, el('span', {}, invite.email || 'Invitation link'), el('span', {}, 'Invited as ' + ROLES[invite.role].label.toLowerCase() + ', works until ' + when(invite.expiresAt))),
      el('button', { type: 'button', class: 'btn danger', onclick: async () => {
        try { await api('DELETE', '/api/invites/' + invite.id); toast('Invitation revoked'); route() } catch (e) { toast(e.message, 'wrong') }
      } }, 'Revoke')))
    const summary = [
      editors + ' can edit',
      plural(active.length - editors, 'viewer'),
      users.length > active.length ? (users.length - active.length) + ' disabled' : null,
      license && license.valid ? license.usedSeats + ' of ' + license.seats + ' seats taken' : null
    ].filter(Boolean).join(', ')
    frame('people', summary, 'People', el('button', { type: 'button', class: 'btn', onclick: () => openInvite(settings) }, icon('user-add-01'), 'Invite people'), [
      el('div', { class: 'table-wrap' }, el('table', { class: 'table stackable' },
        el('thead', {}, el('tr', {}, ['Name', 'Role', 'Signs in with', 'Last seen'].map((label) => el('th', { scope: 'col' }, label)), el('th', { scope: 'col', class: 'end' }, 'Actions'))),
        el('tbody', {}, rows))),
      invites.length ? [el('h2', { class: 'block-title' }, 'Waiting'), el('div', { class: 'rows' }, inviteRows)] : null,
      el('p', { class: 'hint' }, 'Viewers follow the work live and are always free.' + (invites.length ? ' An invitation works once, for 7 days.' : ''))
    ])
  }

  function openInvite(settings) {
    let role = 'editor'
    const emails = el('textarea', { class: 'field', rows: 3, 'aria-label': 'Emails', disabled: !settings.emailReady, placeholder: settings.emailReady ? 'ana@company.com, ben@company.com' : 'Email is not set up: copy a link instead' })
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
        toast(mailed === list.length ? (mailed > 1 ? mailed + ' invitations sent' : 'Invitation sent') : 'Some emails could not be sent: check the Email page')
        route()
      } catch (e) { error.textContent = e.message; send.disabled = false }
    } }, icon('mail-send-01'), 'Send')
    emails.addEventListener('input', () => {
      const count = parse().length
      send.disabled = count === 0
      send.lastChild.textContent = count > 1 ? 'Send ' + count + ' invitations' : 'Send'
    })
    const createLink = async () => {
      try {
        const invite = await api('POST', '/api/invites', { role })
        linkDialog('Invitation link', 'Send it to one person. It works once, for 7 days, as ' + ROLES[role].label.toLowerCase() + '.', invite.url, route)
      } catch (e) { error.textContent = e.message }
    }
    const roleField = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '13px', fontWeight: '500' } }, 'Role', dropdown({ value: role, wide: true, label: 'Role', options: roleOptions(), onChange: (value) => { role = value } }))
    // Without email, a link is the only way: it becomes the main action, and the emails box goes.
    if (!settings.emailReady) {
      dialog('Invite people', 'Create a link and send it yourself. It works once, for 7 days.', [
        roleField,
        el('p', { style: { margin: 0, color: 'var(--sub)', fontSize: '13px' } }, 'Set up Email, in the sidebar, to send invitations from here.'),
        error
      ], [el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, 'Cancel'),
        el('button', { type: 'button', class: 'btn', onclick: createLink }, icon('link-01'), 'Create a link')])
      return
    }
    const link = el('button', { type: 'button', class: 'btn ghost', style: { marginRight: 'auto' }, onclick: createLink }, icon('link-01'), 'Copy a link instead')
    dialog('Invite people', 'Each person gets an email with a link that works once, for 7 days.', [
      el('label', { class: 'stack' }, 'Emails', emails, el('span', {}, 'Separate them with commas or new lines.')),
      roleField,
      error
    ], [link, el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, 'Cancel'), send])
  }

  // ---------- Server settings ----------

  /** Saves what a settings page changed: each field writes its KALKA_* key into `draft`. */
  function saver(draft) {
    const error = el('p', { class: 'error', role: 'alert' })
    const button = el('button', { type: 'button', class: 'btn', onclick: async () => {
      error.textContent = ''
      const values = {}
      for (const [key, value] of Object.entries(draft)) values[key] = value === '' ? null : value
      if (!Object.keys(values).length) { toast('Nothing to save'); return }
      button.disabled = true
      try { await api('PUT', '/api/settings', { values }); server = await api('GET', '/api/server'); toast('Saved'); route() } catch (e) { error.textContent = e.message; button.disabled = false; error.scrollIntoView({ block: 'center' }) }
    } }, 'Save')
    return { button, error }
  }

  const LOCKED_NOTE = 'Set by the server’s environment, so it cannot change here.'
  const lockedMark = () => el('span', { class: 'locked', title: LOCKED_NOTE }, icon('lock-key', 15), 'Set by the server')

  /** A text field bound to a setting; read-only when the environment sets it. */
  function textRow(settings, draft, key, label, opts) {
    const o = opts || {}
    const locked = settings.locked.includes(key)
    const input = el('input', {
      class: 'field', 'aria-label': label, type: o.secret ? 'password' : 'text', readonly: locked, disabled: locked,
      value: o.secret ? '' : settings.values[key] || '', autocomplete: 'off', spellcheck: 'false',
      placeholder: o.secret ? (settings.secretsSet.includes(key) ? (locked ? 'Set' : 'Saved: type to replace') : '') : o.placeholder || '',
      oninput: (event) => { draft[key] = event.target.value }
    })
    return settingsRow(label, [input, locked ? lockedMark() : null], o.note, o.icon)
  }

  function switchRow(settings, draft, key, label, on, note, about) {
    const locked = settings.locked.includes(key)
    const button = el('button', { type: 'button', role: 'switch', class: 'switch', 'aria-checked': String(on), 'aria-label': label, disabled: locked, onclick: () => {
      const next = button.getAttribute('aria-checked') !== 'true'
      button.setAttribute('aria-checked', String(next))
      draft[key] = next ? 'true' : 'false'
    } })
    return settingsRow(label, [button, locked ? lockedMark() : null], note, about)
  }

  function dropdownRow(settings, draft, key, label, value, options, note, onChange, about) {
    const locked = settings.locked.includes(key)
    return settingsRow(label, [dropdown({ value, label, options, disabled: locked, onChange: (next) => { draft[key] = next; if (onChange) onChange(next) } }),
      locked ? lockedMark() : null], note, about)
  }

  function copyRow(label, text, note, about = 'link-01') {
    return settingsRow(label, [el('code', {}, text), el('button', { type: 'button', class: 'btn soft', onclick: () => copy(text, label + ' copied') }, icon('copy-01', 15), 'Copy')], note, about)
  }

  async function viewGeneral() {
    const settings = await api('GET', '/api/settings')
    const draft = {}
    const save = saver(draft)
    const passwords = (settings.values.KALKA_LOCAL_LOGIN || 'true') !== 'false'
    const kept = settings.values.KALKA_VERSION_RETENTION_DAYS || ''
    const label = settings.values.KALKA_OIDC_LABEL || 'your identity provider'
    frame('general', 'The name, the address and the versions', 'General', save.button, [save.error,
      settingsSection({ title: 'Identity', about: 'What your team sees in Kalka.', rows: [
        textRow(settings, draft, 'KALKA_SERVER_NAME', 'Name', { icon: 'edit-02', placeholder: 'Acme Design' }),
        copyRow('Address', settings.publicUrl, 'In Kalka: Settings, then Server.'),
        textRow(settings, draft, 'KALKA_APP_ORIGINS', 'App origins', { icon: 'cloud', placeholder: 'https://kalka.example.com', note: 'Other web addresses a sign-in may return to, separated by commas. The desktop app is always allowed.' })
      ] }),
      settingsSection({ title: 'Versions', about: 'One for every half hour of editing.', rows: [
        dropdownRow(settings, draft, 'KALKA_VERSION_RETENTION_DAYS', 'Keep them for', kept, [
          { value: '', label: 'Always' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: '1 year' }
        ].concat(['', '30', '90', '365'].includes(kept) ? [] : [{ value: kept, label: plural(Number(kept), 'day') }]),
        'Named versions stay until their file is deleted.', null, 'clock-01')
      ] }),
      settingsSection({ title: 'Signing in', rows: [
        switchRow(settings, draft, 'KALKA_LOCAL_LOGIN', 'Passwords', passwords, settings.ssoReady ? 'Turn off once everyone uses single sign-on. Administrators keep theirs as a way back in.' : 'People sign in with an email and a password.', 'key-01'),
        settingsRow('Single sign-on', [settings.ssoReady ? state('Connected', 'ok') : null, el('a', { class: 'btn soft', href: '#/server/sso' }, 'Settings')],
          settings.ssoReady ? 'With ' + label + (settings.lastSsoSignIn ? ', last sign-in ' + ago(settings.lastSsoSignIn) : '') : 'Not set up', 'lock-key')
      ] }),
      settingsSection({ title: 'This server', rows: [
        settingsRow('Version', el('span', { class: 'sub' }, server.version), 'Protocol ' + server.protocol, 'server-stack-01'),
        settingsRow('Export every file', el('button', { type: 'button', class: 'btn soft', onclick: async () => { try { await exportAll(await api('GET', '/api/documents')) } catch (e) { toast(e.message, 'wrong') } } }, icon('download-01'), 'Export'), 'One archive with the .kalka files the server keeps.', 'download-01')
      ] })
    ])
  }

  async function viewSso() {
    const settings = await api('GET', '/api/settings')
    const about = 'One button, and your team comes in with the account it already has'
    if (!settings.enterprise) {
      return frame('sso', about, 'Single sign-on', null, el('section', { class: 'empty gate' }, K.sign('lock-key'), el('h2', {}, 'It comes with a license key'),
        el('p', {}, 'Single sign-on comes with a Kalka license key, free for up to 5 people. Add the key as the build variable KALKA_LICENSE_KEY, then redeploy the server: the build adds single sign-on.'),
        el('div', { class: 'buttons' },
          el('a', { class: 'btn', href: PLANS_URL, target: '_blank', rel: 'noopener' }, icon('key-01'), 'Get a key'),
          el('a', { class: 'btn soft', href: 'https://github.com/leyscore/kalka/tree/main/server#single-sign-on', target: '_blank', rel: 'noopener' }, 'How to add it'))))
    }
    const draft = {}
    const save = saver(draft)
    const v = settings.values
    const licenseProblem = settings.license && !settings.license.valid ? settings.license.problem : null
    const statusText = settings.ssoReady
      ? 'With ' + (v.KALKA_OIDC_LABEL || 'your identity provider') + (settings.lastSsoSignIn ? ', last sign-in ' + ago(settings.lastSsoSignIn) : ', nobody signed in yet') + '.'
      : licenseProblem || 'Any OpenID Connect provider, such as Authentik, Keycloak, Okta or Google Workspace.'
    const test = settings.ssoReady ? el('button', { type: 'button', class: 'btn soft', title: 'Opens a new tab and signs in there.', onclick: async () => { const tab = window.open('', '_blank'); if (tab) tab.location.href = await ssoStartUrl() } }, icon('login-01'), 'Test sign-in') : null
    frame('sso', about, 'Single sign-on', save.button, [save.error,
      K.standing({ icon: 'lock-key', kind: settings.ssoReady ? 'ok' : licenseProblem ? 'warn' : null, title: settings.ssoReady ? 'Connected' : licenseProblem ? 'License problem' : 'Not set up', text: statusText, action: test }),
      settingsSection({ title: 'Provider', about: 'What your provider gives when you add Kalka to it.', rows: [
        textRow(settings, draft, 'KALKA_OIDC_LABEL', 'Button label', { placeholder: 'Authentik', note: 'Continue with…' }),
        textRow(settings, draft, 'KALKA_OIDC_ISSUER', 'Issuer URL', { placeholder: 'https://auth.example.com/application/o/kalka/' }),
        textRow(settings, draft, 'KALKA_OIDC_CLIENT_ID', 'Client ID'),
        textRow(settings, draft, 'KALKA_OIDC_CLIENT_SECRET', 'Client secret', { secret: true }),
        copyRow('Redirect URI', settings.redirectUri, 'Register it with your provider.', null),
        textRow(settings, draft, 'KALKA_OIDC_SCOPES', 'Scopes', { placeholder: 'openid email profile' })
      ] }),
      settingsSection({ title: 'Who comes in', about: 'Group names, separated by commas. Checked at every sign-in.', rows: [
        textRow(settings, draft, 'KALKA_OIDC_GROUPS_CLAIM', 'Groups claim', { placeholder: 'groups', note: 'Where your provider lists the groups.' }),
        textRow(settings, draft, 'KALKA_OIDC_ALLOWED_GROUPS', 'Allowed groups', { placeholder: 'Anyone', note: 'Empty lets everyone in.' }),
        textRow(settings, draft, 'KALKA_OIDC_ADMIN_GROUPS', 'Administrators', { placeholder: 'kalka-admins' }),
        textRow(settings, draft, 'KALKA_OIDC_EDITOR_GROUPS', 'Editors', { placeholder: 'design, marketing' }),
        textRow(settings, draft, 'KALKA_OIDC_VIEWER_GROUPS', 'Viewers', { placeholder: 'clients' }),
        dropdownRow(settings, draft, 'KALKA_OIDC_DEFAULT_ROLE', 'Everyone else', v.KALKA_OIDC_DEFAULT_ROLE || 'editor',
          [{ value: 'editor', label: 'Editor' }, { value: 'viewer', label: 'Viewer' }, { value: 'none', label: 'Cannot sign in' }],
          'The role of people in none of the groups above.')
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
    const portInput = textRow(settings, draft, 'KALKA_SMTP_PORT', 'Port', { placeholder: '587' })
    const result = el('small', { role: 'status' }, 'A test goes to ' + me.email + '.')
    const test = el('button', { type: 'button', class: 'btn soft', onclick: async () => {
      test.disabled = true
      try { const sent = await api('POST', '/api/settings/email/test'); result.style.color = 'var(--ok)'; result.textContent = 'Delivered to ' + sent.to + '.' } catch (e) { result.style.color = 'var(--danger)'; result.textContent = e.message } finally { test.disabled = false }
    } }, icon('mail-send-01'), 'Send a test')
    frame('email', 'Invitations, forgotten passwords and seat warnings go out through your mail server', 'Email', save.button, [save.error,
      K.standing({ icon: 'mail-01', kind: settings.emailReady ? 'ok' : null, title: settings.emailReady ? 'Ready' : 'Not set up', text: settings.emailReady ? result : 'Without a mail server, you copy the links and send them yourself.', action: settings.emailReady ? test : null }),
      settingsSection({ title: 'Mail server', rows: [
        textRow(settings, draft, 'KALKA_SMTP_HOST', 'Host', { placeholder: 'smtp.example.com' }),
        dropdownRow(settings, draft, 'KALKA_SMTP_SECURE', 'Security', secure,
          [{ value: 'starttls', label: 'STARTTLS', desc: 'Usually port 587' }, { value: 'tls', label: 'TLS', desc: 'Usually port 465' }, { value: 'none', label: 'None', desc: 'Only for a relay on the same network' }], null,
          (next) => {
            const input = portInput.querySelector('input')
            if (input.disabled) return
            const suggested = next === 'tls' ? '465' : next === 'starttls' ? '587' : input.value
            if (suggested !== input.value) { input.value = suggested; draft.KALKA_SMTP_PORT = suggested }
          }),
        portInput,
        textRow(settings, draft, 'KALKA_SMTP_USER', 'Username'),
        textRow(settings, draft, 'KALKA_SMTP_PASSWORD', 'Password', { secret: true }),
        textRow(settings, draft, 'KALKA_SMTP_FROM', 'Sender', { placeholder: 'Acme Design <kalka@example.com>' })
      ] })
    ])
  }

  async function viewGitHub() {
    const settings = await api('GET', '/api/settings')
    const draft = {}
    const save = saver(draft)
    const ready = settings.secretsSet.includes('KALKA_GITHUB_TOKEN')
    frame('github', 'Keep a file as a folder of a repository, both ways', 'GitHub', save.button, [save.error,
      K.standing({ icon: 'github', kind: ready ? 'ok' : null, title: ready ? 'Ready' : 'Not set up', text: 'Each linked file is committed after Kalka saves it, and takes back what people push. Link one from its menu, in Files.',
        action: ready ? el('a', { class: 'btn soft', href: '#/files' }, 'Files') : null }),
      settingsSection({ title: 'Access', rows: [
        textRow(settings, draft, 'KALKA_GITHUB_TOKEN', 'Token', { secret: true, note: 'Fine-grained, with Contents read and write on the repositories that files will be linked to.' }),
        textRow(settings, draft, 'KALKA_GITHUB_API', 'API address', { placeholder: 'https://api.github.com', note: 'Only for GitHub Enterprise Server: https://github.example.com/api/v3' })
      ] }),
      settingsSection({ title: 'Webhook', about: 'Optional. Without it, people pull GitHub’s changes from the file’s menu.', rows: [
        copyRow('Webhook URL', settings.publicUrl + '/api/git/webhook', 'In the repository’s settings: same secret, content type application/json, push events.', null),
        textRow(settings, draft, 'KALKA_GITHUB_WEBHOOK_SECRET', 'Webhook secret', { secret: true })
      ] })
    ])
  }

  async function viewLicense() {
    const settings = await api('GET', '/api/settings')
    const draft = {}
    const save = saver(draft)
    const license = settings.license
    const plan = planName(license)
    const opens = (about, name, on, note, href) => ({ icon: about, name, about: note, href: on ? href : null, off: !on, end: state(on ? 'On' : 'Not included', on ? 'ok' : null) })
    const until = license && license.expiresAt ? ', until ' + longDay(license.expiresAt) + ' (' + plural(daysLeft(license.expiresAt), 'day') + ' left)' : ''
    const keySet = settings.secretsSet.includes('KALKA_LICENSE_KEY')
    frame('license', 'Checked on this server, which never calls Kalka', 'License', save.button, [save.error,
      K.planSky(plan && license.customer ? 'License of ' + license.customer : 'This server’s plan', plan || 'Free',
        plan ? (license.customer ? plural(license.seats, 'editor') : 'Single sign-on for up to ' + license.seats + ' people') + until : 'Files, people and live editing need no license.',
        el('a', { class: 'btn', href: PLANS_URL, target: '_blank', rel: 'noopener' }, plan ? 'See plans' : 'Get a free key')),
      plan ? settingsSection({ title: 'Seats', about: SEATS_HELP, status: license.problem ? state(license.problem, 'warn') : null,
        rows: el('div', { class: 'taken' }, el('b', {}, license.usedSeats + ' of ' + license.seats), K.seats(license.usedSeats, license.seats)) }) : null,
      settingsSection({ title: 'What it opens', about: 'Business: $8 per editor per month, billed yearly, with email support. Viewers are always free.', rows: K.tiles([
        opens('lock-key', 'Single sign-on', settings.enterprise && Boolean(plan), plan === 'Business' ? 'For everyone, without a limit of people.' : 'Free for up to 5 people with a Community key.', '#/server/sso'),
        opens('task-01', 'Audit log', hasFeature('audit'), 'Who did what, and when.', '#/server/audit'),
        opens('database-01', 'Backups', hasFeature('backups'), 'A copy of everything, every day, in your own storage.', '#/server/backups'),
        opens('user-group', 'Directory (SCIM)', hasFeature('scim'), 'Accounts that follow your identity provider.', '#/server/scim')
      ]) }),
      settingsSection({ title: 'Key', about: 'Sent by email when you get a license.', rows: [
        keySet ? settingsRow('Current key', license && license.valid ? state('Valid', 'ok') : state('Problem', 'bad'), license && license.problem ? license.problem : null, 'key-01') : null,
        textRow(settings, draft, 'KALKA_LICENSE_KEY', keySet ? 'Replace it' : 'Your key', { icon: keySet ? 'refresh' : 'key-01', secret: true, note: settings.enterprise ? 'Paste the new key, then save.' : 'Single sign-on is added when the server is built with a key. On Cloudflare, add it as the build variable KALKA_LICENSE_KEY and redeploy.' })
      ] })
    ])
  }

  const hasFeature = (feature) => (server.features || []).includes(feature)

  /** What a page shows when the license does not include its Business feature. */
  function businessGate(title, text) {
    return el('section', { class: 'empty gate' }, K.sign('lock-key'), el('h2', {}, title), el('p', {}, text),
      el('div', { class: 'buttons' },
        el('a', { class: 'btn', href: PLANS_URL, target: '_blank', rel: 'noopener' }, 'See plans'),
        el('a', { class: 'btn soft', href: '#/server/license' }, 'Enter a license key')))
  }

  // ---------- Audit log ----------

  const AUDIT_VERBS = {
    'auth.login': ['signed in', 'login-01'],
    'auth.login_failed': ['could not sign in', 'alert-02'],
    'user.created': ['created an account', 'user-add-01'],
    'user.role_changed': ['changed the role of', 'user-group'],
    'user.disabled': ['disabled an account', 'cancel-circle'],
    'user.enabled': ['enabled an account', 'checkmark-circle-02'],
    'user.deleted': ['deleted an account', 'delete-02'],
    'user.password_reset': ['reset their password', 'key-01'],
    'user.password_changed': ['changed their password', 'key-01'],
    'user.reset_link': ['made a password reset link', 'key-01'],
    'invite.created': ['invited someone', 'mail-send-01'],
    'invite.revoked': ['revoked an invitation', 'cancel-01'],
    'document.created': ['created a file', 'file-01'],
    'document.renamed': ['renamed a file', 'edit-02'],
    'document.trashed': ['moved a file to the trash', 'delete-02'],
    'document.restored': ['restored a file', 'refresh'],
    'document.deleted': ['deleted a file for good', 'delete-02'],
    'document.exported': ['exported a file', 'download-01'],
    'document.link_role_changed': ['changed how a file is shared', 'link-01'],
    'document.branched': ['made a branch of a file', 'copy-01'],
    'document.merged': ['merged a branch into a file', 'arrow-right-01'],
    'document.git_linked': ['linked a file to GitHub', 'share-01'],
    'document.git_unlinked': ['unlinked a file from GitHub', 'share-01'],
    'document.git_pushed': ['pushed a file to GitHub', 'share-01'],
    'document.git_pulled': ['pulled a file from GitHub', 'share-01'],
    'document.uploaded': ['uploaded a new version', 'share-01'],
    'settings.changed': ['changed settings', 'settings-02'],
    'app_password.created': ['created an app password', 'key-01'],
    'app_password.revoked': ['revoked an app password', 'key-01'],
    'audit.exported': ['exported the audit log', 'download-01'],
    'backup.started': ['started a backup', 'database-01'],
    'backup.restored': ['restored a file from a backup', 'database-01'],
    'user.updated': ['updated an account', 'user'],
    'group.created': ['created a group', 'user-group'],
    'group.updated': ['changed a group', 'user-group'],
    'group.deleted': ['deleted a group', 'user-group'],
    'scim.token_created': ['made a provisioning token', 'key-01'],
    'scim.token_revoked': ['revoked the provisioning token', 'key-01']
  }
  const AUDIT_CATEGORIES = [
    { value: '', label: 'Everything' },
    { value: 'auth.', label: 'Sign-ins', desc: 'Sign-ins and failed attempts' },
    { value: 'user.', label: 'People', desc: 'Accounts, roles and passwords' },
    { value: 'invite.', label: 'Invitations' },
    { value: 'document.', label: 'Files', desc: 'Created, renamed, trashed, restored, deleted, exported' },
    { value: 'settings.', label: 'Settings' },
    { value: 'app_password.', label: 'App passwords' },
    { value: 'backup.', label: 'Backups' },
    { value: 'group.', label: 'Groups', desc: 'Pushed by your identity provider' },
    { value: 'scim.', label: 'Provisioning' }
  ]
  const auditFilter = { action: '', q: '', from: '', to: '' }

  function auditSentence(event) {
    const verb = AUDIT_VERBS[event.action] ? AUDIT_VERBS[event.action][0] : event.action
    const d = event.detail || {}
    const who = event.actorName || event.actorEmail || (event.action === 'auth.login_failed' ? (d.email || 'Someone') : 'The server')
    let what = ''
    if (event.action === 'user.role_changed') what = (d.email || 'someone') + ' from ' + (ROLES[d.from] ? ROLES[d.from].label : d.from) + ' to ' + (ROLES[d.to] ? ROLES[d.to].label : d.to)
    else if (event.action === 'document.renamed') what = (d.from || '') + ' to ' + (d.to || '')
    else if (event.action === 'settings.changed') what = (d.keys || []).map((key) => key.replace(/^KALKA_/, '').toLowerCase().replace(/_/g, ' ')).join(', ')
    else if (event.action === 'auth.login_failed') what = d.reason ? '(' + d.reason.replace(/\.$/, '').toLowerCase() + ')' : ''
    else if (event.action === 'auth.login') what = d.method ? 'with ' + (d.method === 'sso' ? 'single sign-on' : d.method) : ''
    else what = d.name || d.email || ''
    return [el('b', { style: { fontWeight: '500' } }, who), ' ' + verb + (what ? ' ' + what : '') + (d.via ? ', through ' + ({ webdav: 'WebDAV', scim: 'SCIM' }[d.via] || d.via) : '')]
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
      el('span', { class: 'grow' }, el('span', { style: { fontWeight: '400' } }, auditSentence(event)), el('span', {}, event.action + (where ? ', from ' + where : ''))),
      el('span', { class: 'cell', title: new Date(event.at).toLocaleString() }, new Date(event.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })))
  }

  async function exportAudit() {
    const response = await fetch('/api/ee/audit/export?' + auditQuery(), { headers: { Authorization: 'Bearer ' + token() } })
    if (!response.ok) { toast((await response.json().catch(() => ({}))).error || 'The export failed.', 'wrong'); return }
    save(await response.blob(), 'kalka-audit-' + new Date().toISOString().slice(0, 10) + '.csv')
  }

  async function viewAudit() {
    if (!hasFeature('audit')) {
      return frame('audit', 'Who did what, and when', 'Audit log', null,
        businessGate('See who did what, and when', 'The audit log records sign-ins and failed attempts, role changes, invitations, deletions, settings changes and exports, with who, when and from where. Filter it and export it as CSV. It comes with Kalka Business.'))
    }
    const [first, settings] = await Promise.all([api('GET', '/api/ee/audit?' + auditQuery({ limit: 50 })), api('GET', '/api/settings')])
    const list = el('div', { class: 'glass list' })
    const more = el('div')
    let next = first.next
    function append(events) {
      list.append(...events.map(auditRow))
      more.replaceChildren(next ? el('div', { style: { marginTop: '14px' } }, el('button', { type: 'button', class: 'btn soft', onclick: async (event) => {
        event.currentTarget.disabled = true
        try { const page = await api('GET', '/api/ee/audit?' + auditQuery({ limit: 50, before: next })); next = page.next; append(page.events) } catch (e) { toast(e.message, 'wrong') }
      } }, 'Show older events')) : '')
    }
    if (!first.events.length) list.append(el('div', { class: 'row' }, el('span', { class: 'sub' }, 'No event matches.')))
    append(first.events)
    const reload = () => route()
    const search = el('input', { 'aria-label': 'Search the audit log', placeholder: 'Person, file, address', value: auditFilter.q, onkeydown: (event) => { if (event.key === 'Enter') { auditFilter.q = event.target.value; reload() } } })
    const date = (key, label) => el('input', { class: 'field', type: 'date', 'aria-label': label, value: auditFilter[key], onchange: (event) => { auditFilter[key] = event.target.value; reload() } })
    const locked = settings.locked.includes('KALKA_AUDIT_RETENTION_DAYS')
    const retention = String(first.retentionDays)
    const retentionOptions = ['30', '90', '180', '365', '730', '1825'].concat(['30', '90', '180', '365', '730', '1825'].includes(retention) ? [] : [retention])
      .map((days) => ({ value: days, label: Number(days) % 365 === 0 ? plural(Number(days) / 365, 'year') : plural(Number(days), 'day') }))
    const filters = el('div', { class: 'toolbar' },
      dropdown({ value: auditFilter.action, label: 'Kind of event', options: AUDIT_CATEGORIES, onChange: (value) => { auditFilter.action = value; reload() } }),
      el('label', { class: 'search' }, icon('search-01', 15), search),
      date('from', 'From'), el('span', { class: 'sub' }, 'to'), date('to', 'To'),
      auditFilter.action || auditFilter.q || auditFilter.from || auditFilter.to ? el('button', { type: 'button', class: 'btn ghost', onclick: () => { Object.assign(auditFilter, { action: '', q: '', from: '', to: '' }); reload() } }, 'Clear') : null)
    frame('audit', 'Who did what, and when', 'Audit log', el('button', { type: 'button', class: 'btn soft', onclick: exportAudit }, icon('download-01'), 'Export CSV'), [
      filters, list, more,
      el('div', { class: 'part-gap' }),
      settingsSection({ title: 'Keep', about: 'The export holds the newest 10,000 events that match the filters.', rows:
        settingsRow('Keep events for', [dropdown({ value: retention, label: 'Keep events for', options: retentionOptions, disabled: locked, onChange: async (value) => {
          await api('PUT', '/api/settings', { values: { KALKA_AUDIT_RETENTION_DAYS: value } })
          toast('Events are kept for ' + retentionOptions.find((o) => o.value === value).label)
        } }), locked ? lockedMark() : null], 'Older events are deleted.', 'clock-01') })
    ])
  }

  // ---------- Dialogs ----------

  function openConnect() {
    dialog('Connect Kalka', 'Open ' + server.name + '’s files in the Kalka app and edit them together.', [
      el('ol', { class: 'steps' },
        el('li', {}, 'Click Open in Kalka. Or, in Kalka, open Settings, then Server, and paste the address below.'),
        el('li', {}, 'Sign in.'),
        el('li', {}, 'The server’s files appear on Home, in the Server tab. To share a file, open Share and choose Save on ' + server.name + '.')),
      el('div', { class: 'copyline' }, el('code', {}, location.origin), el('button', { type: 'button', class: 'btn soft small', onclick: () => copy(location.origin, 'Address copied') }, icon('copy-01', 14), 'Copy')),
      el('p', { style: { margin: 0, color: 'var(--sub)', fontSize: '13px' } }, 'Nothing happened when you clicked Open in Kalka? The app is not installed: get it from kalka.design.')
    ], [el('a', { class: 'btn ghost', href: 'https://kalka.design', target: '_blank', rel: 'noopener', style: { marginRight: 'auto' } }, 'Get Kalka'),
      el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, 'Done'),
      el('a', { class: 'btn', href: 'kalka://server?url=' + encodeURIComponent(location.origin) }, icon('plug-01'), 'Open in Kalka')])
  }

  // ---------- Your account ----------

  function viewAccount() {
    const local = me.source === 'local'
    const folder = location.origin + '/dav/'
    frame('account', 'On ' + server.name, 'Your account', null, [
      K.meCard({ name: me.name, label: 'Your name', about: 'Shown beside your cursor. Your portrait is drawn from it.', seen: 'How teammates see you', portraitLabel: 'Your portrait',
        save: async (name) => { try { me = await api('PATCH', '/api/me', { name }); toast('Saved'); route() } catch (e) { toast(e.message, 'wrong') } } }),
      settingsSection({ title: 'On this server', rows: [
        settingsRow('Email', state('Signs in with ' + (local ? 'a password' : 'single sign-on'), 'ok'), me.email, 'mail-01'),
        settingsRow('Role', el('span', { class: 'sub' }, ROLES[me.role].label), ROLES[me.role].desc, 'user')
      ] }),
      settingsSection({ title: 'Theme', about: 'On this browser.', rows: el('div', { class: 'theme-row' }, K.themePicker()) }),
      local ? settingsSection({ title: 'Password', rows: settingsRow('Password', el('button', { type: 'button', class: 'btn soft', onclick: passwordDialog }, icon('key-01'), 'Change it'), 'Changing it signs out your other devices.', 'key-01') }) : null,
      settingsSection({ title: 'Files folder', about: 'Mount the server’s files as a folder of .kalka files in Finder, Windows, Nextcloud or rclone (WebDAV).', rows: [
        copyRow('Folder address', folder, canEdit() ? 'Files you save there reach Kalka as a version to apply.' : 'As a viewer, the folder is read-only.'),
        appPasswords()
      ] }),
      settingsSection({ title: 'Leave', rows: settingsRow('Sign out', el('button', { type: 'button', class: 'btn soft', onclick: signOut }, icon('logout-01'), 'Sign out'), 'On this browser.', 'logout-01') })
    ])
  }

  function passwordDialog() {
    const node = form([
      { name: 'current', label: 'Current password', type: 'password', autocomplete: 'current-password' },
      { name: 'password', label: 'New password', type: 'password', autocomplete: 'new-password', hint: '10 characters or more. It signs out your other devices.' }
    ], el('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px' } },
      el('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, 'Cancel'),
      el('button', { type: 'submit', class: 'btn' }, 'Save password')),
    async (values) => {
      setToken((await api('POST', '/api/me/password', { current: values.current, password: values.password })).token)
      closeDialog(); toast('Password changed')
    })
    node.classList.add('dialog-form')
    dialog('Change your password', null, node)
  }

  /** App passwords: how Finder, Windows, Nextcloud and rclone sign in to the WebDAV folder. */
  function appPasswords() {
    const list = el('div', { class: 'app-passwords' })
    const note = el('div', { class: 'app-password-note', role: 'status' })
    const name = el('input', { class: 'field', 'aria-label': 'App password name', placeholder: 'Finder on my laptop', maxlength: 80 })
    async function load() {
      try {
        const items = await api('GET', '/api/me/app-passwords')
        list.replaceChildren(...items.map((item) => settingsRow(item.name, el('button', { type: 'button', class: 'btn danger', onclick: async () => {
          try { await api('DELETE', '/api/me/app-passwords/' + item.id); toast('App password revoked'); load() } catch (e) { toast(e.message, 'wrong') }
        } }, 'Revoke'), item.lastUsedAt ? 'Used ' + ago(item.lastUsedAt) : 'Never used', 'key-01')))
      } catch (e) { note.textContent = e.message }
    }
    const create = el('button', { type: 'button', class: 'btn soft', onclick: async () => {
      note.replaceChildren()
      try {
        const made = await api('POST', '/api/me/app-passwords', { name: name.value })
        name.value = ''
        note.replaceChildren(el('p', {}, 'Copy it now: it is shown once. Sign in with ', el('b', {}, me.email), ' and this password.'),
          el('div', { class: 'copyline' }, el('code', {}, made.password), el('button', { type: 'button', class: 'btn soft small', onclick: () => copy(made.password, 'App password copied') }, icon('copy-01', 14), 'Copy')))
        load()
      } catch (e) { note.textContent = e.message }
    } }, 'Create')
    name.addEventListener('keydown', (event) => { if (event.key === 'Enter') create.click() })
    load()
    return el('div', {}, settingsRow('App passwords', [name, create], 'One for each app that opens the folder.', 'lock-key'), note, list)
  }

  // ---------- Backups ----------

  const RUN_STATUS = { running: ['Running', null], done: ['Done', 'ok'], failed: ['Failed', 'bad'] }
  const longDate = (ms) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const hourLabel = (hour) => String(hour).padStart(2, '0') + ':00 UTC'

  function runRow(run) {
    const [label, kind] = RUN_STATUS[run.status] || [run.status, null]
    const sub = run.status === 'running'
      ? (run.phase === 'documents' ? run.remaining + ' files to copy' : 'Copying ' + (run.phase === 'directory' ? 'accounts and settings' : run.phase === 'manifest' ? 'the list of files' : 'done, deleting old backups'))
      : run.status === 'failed' ? run.error || 'Failed' : (run.trigger === 'manual' ? 'Started by ' + (run.startedBy || 'an administrator') : 'Daily backup') + (run.finishedAt ? ', took ' + Math.max(1, Math.round((run.finishedAt - run.startedAt) / 1000)) + ' s' : '')
    return el('div', { class: 'row run click', role: 'button', tabindex: '0', onclick: () => openRun(run.id), onkeydown: (event) => { if (event.key === 'Enter') openRun(run.id) } },
      el('span', { class: 'lead' + (kind === 'bad' ? ' bad' : '') }, icon('database-01', 17)),
      el('span', { class: 'grow' }, el('span', {}, longDate(run.startedAt)), el('span', {}, sub)),
      el('span', { class: 'cell num' }, plural(run.documents, 'file')),
      el('span', { class: 'cell num' }, K.bytes(run.bytes)),
      state(label, kind))
  }

  async function openRun(id) {
    let run
    try { run = await api('GET', '/api/ee/backups/' + id) } catch (e) { toast(e.message, 'wrong'); return }
    const restore = async (item, into) => {
      if (into === 'original' && !(await confirmDialog('Restore ' + item.name + '?', 'The file gets this backup’s version as a new version to apply: Kalka offers it to the next person who opens the file. Nothing is lost.', 'Restore', false))) return
      try {
        const doc = await api('POST', '/api/ee/backups/' + id + '/restore', { documentId: item.documentId, into })
        closeDialog(); toast(into === 'copy' ? 'Restored as ' + doc.name : 'Restored into ' + doc.name)
      } catch (e) { toast(e.message, 'wrong') }
    }
    const rows = run.items.length ? run.items.map((item) => el('div', { class: 'row', style: { padding: '9px 0' } },
      el('span', { class: 'grow' }, el('span', {}, item.name), el('span', {}, K.bytes(item.size))),
      el('button', { type: 'button', class: 'btn soft small', onclick: () => restore(item, 'copy') }, 'Restore as a copy'),
      el('button', { type: 'button', class: 'btn ghost small', onclick: () => restore(item, 'original') }, 'Into the file')))
      : [el('p', { style: { margin: 0, color: 'var(--sub)' } }, run.status === 'running' ? 'Files appear here as they are copied.' : 'This backup holds no file.')]
    dialog('Backup of ' + longDate(run.startedAt), plural(run.documents, 'file') + ', ' + K.bytes(run.bytes) + (run.error ? '. ' + run.error : '. Also holds the accounts, invitations, settings (without secrets) and audit log, as directory.json.'),
      el('div', { style: { maxHeight: '50vh', overflow: 'auto' } }, rows),
      el('button', { type: 'button', class: 'btn', onclick: closeDialog }, 'Done'), { wide: true })
  }

  let backupTimer = null
  async function viewBackups() {
    clearTimeout(backupTimer)
    if (!hasFeature('backups')) {
      return frame('backups', 'One copy a day, in your own storage', 'Backups', null,
        businessGate('A copy of everything, every day', 'Managed backups copy every file and the server’s accounts and settings to your own S3-compatible storage (Cloudflare R2, Backblaze B2, MinIO, Amazon S3) once a day, keep them as long as you choose, and restore any file in two clicks. They come with Kalka Business.'))
    }
    const [backups, settings] = await Promise.all([api('GET', '/api/ee/backups'), api('GET', '/api/settings')])
    const draft = {}
    const save = saver(draft)
    const running = backups.runs.find((run) => run.status === 'running')
    const checkResult = el('small', { role: 'status' }, backups.configured ? '' : 'Any S3-compatible storage works. The first backup runs within the hour.')
    const check = el('button', { type: 'button', class: 'btn soft', disabled: !backups.configured, onclick: async () => {
      check.disabled = true
      try { await api('POST', '/api/ee/backups/check'); checkResult.style.color = 'var(--ok)'; checkResult.textContent = 'The storage works.' } catch (e) { checkResult.style.color = 'var(--danger)'; checkResult.textContent = e.message } finally { check.disabled = false }
    } }, icon('checkmark-circle-02'), 'Check the storage')
    const keep = String(backups.retentionDays)
    const keepOptions = ['7', '14', '30', '90', '180', '365'].concat(['7', '14', '30', '90', '180', '365'].includes(keep) ? [] : [keep]).map((days) => ({ value: days, label: plural(Number(days), 'day') }))
    const hours = Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: hourLabel(hour) }))
    const storageSection = settingsSection({ title: 'Storage', about: 'Any S3-compatible storage: Cloudflare R2, Backblaze B2, MinIO or Amazon S3. Give the keys write, read, list and delete rights on the bucket only.', rows: [
      textRow(settings, draft, 'KALKA_BACKUP_ENDPOINT', 'Endpoint', { placeholder: 'https://<account>.r2.cloudflarestorage.com', note: 'Amazon S3: https://s3.<region>.amazonaws.com. Backblaze B2: https://s3.<region>.backblazeb2.com.' }),
      textRow(settings, draft, 'KALKA_BACKUP_BUCKET', 'Bucket', { placeholder: 'kalka-backups' }),
      textRow(settings, draft, 'KALKA_BACKUP_REGION', 'Region', { placeholder: backups.storage ? backups.storage.region : 'From the endpoint', note: 'Leave empty to read it from the endpoint (auto on R2).' }),
      textRow(settings, draft, 'KALKA_BACKUP_ACCESS_KEY_ID', 'Access key ID'),
      textRow(settings, draft, 'KALKA_BACKUP_SECRET_ACCESS_KEY', 'Secret access key', { secret: true }),
      textRow(settings, draft, 'KALKA_BACKUP_PREFIX', 'Folder', { placeholder: 'kalka-backups', note: 'Backups go under this folder of the bucket, one folder per backup.' })
    ] })
    const planSection = settingsSection({ title: 'When', about: 'It starts within the hour after this time.', rows: [
      dropdownRow(settings, draft, 'KALKA_BACKUP_HOUR', 'Every day at', String(backups.hour), hours, backups.nextAt ? 'Next one on ' + new Date(backups.nextAt).toLocaleDateString('en-US', { weekday: 'long' }) + '.' : 'Set up the storage first.', null, 'clock-01'),
      dropdownRow(settings, draft, 'KALKA_BACKUP_RETENTION_DAYS', 'Keep for', keep, keepOptions, 'Older backups are deleted from the bucket.', null, 'delete-02')
    ] })
    const runNow = el('button', { type: 'button', class: 'btn soft', disabled: !backups.configured || Boolean(running), onclick: async () => {
      runNow.disabled = true
      try { await api('POST', '/api/ee/backups/run'); toast('Backup started'); route() } catch (e) { toast(e.message, 'wrong'); runNow.disabled = false }
    } }, icon('database-01'), running ? 'Backing up…' : 'Back up now')
    const last = backups.runs.find((run) => run.status === 'done')
    const summary = last ? 'Last one ' + ago(last.finishedAt) + ', ' + plural(last.documents, 'file') + ', ' + K.bytes(last.bytes) : ''
    const failed = backups.runs[0] && backups.runs[0].status === 'failed'
    frame('backups', 'One copy a day, in your own storage', 'Backups', [runNow, save.button], [save.error,
      K.standing({ icon: 'database-01', kind: failed ? 'bad' : last ? 'ok' : null, title: !backups.configured ? 'Not set up' : failed ? 'The last backup failed' : last ? 'Your files are backed up' : 'Waiting for the first backup',
        text: [last ? summary + '. ' : null, checkResult], action: backups.configured ? check : null }),
      backups.runs.length
        ? settingsSection({ title: 'Copies', about: 'Open one to restore a file from it.', rows: backups.runs.map(runRow) })
        : el('section', { class: 'empty part-gap' }, el('p', {}, backups.configured ? 'No backup yet. The first one runs within the hour, or now with Back up now.' : 'Set up the storage below, and the first backup runs within the hour.')),
      planSection, storageSection
    ])
    if (running) backupTimer = setTimeout(() => { if (location.hash === '#/server/backups') route() }, 3000)
  }

  // ---------- Provisioning (SCIM) ----------

  function tokenDialog(token) {
    dialog('Provisioning token', 'Paste it in your identity provider now: it is shown once. Making a new one stops this one.',
      el('div', { class: 'copyline' }, el('code', { style: { wordBreak: 'break-all' } }, token), el('button', { type: 'button', class: 'btn soft small', onclick: () => copy(token, 'Token copied') }, icon('copy-01', 14), 'Copy')),
      el('button', { type: 'button', class: 'btn', onclick: () => { closeDialog(); route() } }, 'Done'))
  }

  async function viewScim() {
    if (!hasFeature('scim')) {
      return frame('scim', 'Accounts that follow your identity provider', 'Directory', null,
        businessGate('Accounts that follow your directory', 'With SCIM 2.0, Okta, Microsoft Entra ID, Authentik and other identity providers create accounts, keep names and emails current, deactivate people who leave, and push groups that give roles. It comes with Kalka Business.'))
    }
    const scim = await api('GET', '/api/ee/scim')
    const makeToken = async () => {
      if (scim.token && !(await confirmDialog('Make a new token?', 'The current token stops working at once: update it in your identity provider.', 'Make a new token', true))) return
      try { tokenDialog((await api('POST', '/api/ee/scim/token')).token) } catch (e) { toast(e.message, 'wrong') }
    }
    const revoke = async () => {
      if (!(await confirmDialog('Revoke the token?', 'Your identity provider can no longer create or change accounts until you make a new token.', 'Revoke', true))) return
      try { await api('DELETE', '/api/ee/scim/token'); toast('Token revoked'); route() } catch (e) { toast(e.message, 'wrong') }
    }
    const tokenRow = scim.token
      ? settingsRow('Token', [el('button', { type: 'button', class: 'btn soft', onclick: makeToken }, icon('refresh'), 'New token'), el('button', { type: 'button', class: 'btn danger', onclick: revoke }, 'Revoke')],
        'Made ' + ago(scim.token.createdAt) + (scim.token.lastUsedAt ? ', last used ' + ago(scim.token.lastUsedAt) : ', never used yet'), 'key-01')
      : settingsRow('Token', el('button', { type: 'button', class: 'btn', onclick: makeToken }, icon('key-01'), 'Make a token'), 'No token yet.', 'key-01')
    const roleName = (role) => role ? ROLES[role].label : 'cannot sign in'
    const groupRows = scim.groups.length
      ? scim.groups.map((group) => settingsRow(group.displayName, el('span', { style: { color: 'var(--sub)' }, title: group.role ? null : 'Add the group’s name to Administrators, Editors or Viewers under Single sign-on.' }, group.role ? ROLES[group.role].label : 'No role of its own'),
        plural(group.members, 'member') + (group.externalId ? ', ID ' + group.externalId : ''), 'user-group'))
      : settingsRow('No group yet', null, 'In your identity provider, push the groups that should give roles.', 'user-group')
    frame('scim', 'Accounts that follow your identity provider', 'Directory', null, [
      K.standing({ icon: 'user-group', kind: scim.token ? 'ok' : null, title: scim.token ? 'Your directory can connect' : 'Not set up', text: scim.provisionedUsers ? plural(scim.provisionedUsers, 'account') + ' managed by your identity provider, ' + plural(scim.groups.length, 'group') + '.' : 'Make a token below, then give it to your identity provider.' }),
      settingsSection({ title: 'Connection', about: 'Add a SCIM 2.0 app with this address and token. Okta: Provisioning, To App. Microsoft Entra ID: Enterprise application, Provisioning, Automatic. Authentik: a SCIM provider.',
        rows: [copyRow('Base URL', scim.baseUrl, 'SCIM 2.0, with Users and Groups.'), tokenRow] }),
      settingsSection({ title: 'Groups', about: ['A group gives a role when its name (or its ID, for Entra) is listed under ', el('a', { class: 'link', href: '#/server/sso' }, 'Single sign-on'), '. Everyone else: ' + roleName(scim.defaultRole) + '.'], rows: groupRows })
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
        if (!verifier) toast('This sign-in was not started here. Sign in again.', 'wrong')
        else try { const result = await api('POST', '/api/auth/exchange', { code: params.get('code'), verifier }); setToken(result.token); me = result.user } catch (e) { toast(e.message, 'wrong') }
      }
      if (params.get('error')) { history.replaceState(null, '', '/' + location.hash); toast(params.get('error'), 'wrong') }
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
        frame(sub || page || 'home', server.name, 'Something went wrong', null, el('section', { class: 'empty' }, el('p', {}, e.message), el('button', { type: 'button', class: 'btn', onclick: route }, icon('refresh'), 'Try again')))
      }
    } catch (e) {
      screen('Something went wrong', e.message, el('button', { type: 'button', class: 'btn', onclick: route }, icon('refresh'), 'Try again'))
    } finally {
      routing = false
      if (routeAgain) { routeAgain = false; setTimeout(route) }
    }
  }

  window.addEventListener('hashchange', route)
  route()
})()
