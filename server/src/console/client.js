// The page a client link opens (`/p/<token>`): the prototype a designer shared, its screens
// one at a time, clicks that go where the designer linked them, comments pinned where the
// client clicks, and the settings the designer shared. Plain browser JavaScript, no framework;
// the server embeds it (scripts/embed-console.mjs). The screens are the designer's HTML, drawn
// in frames without scripts; this page reads them only to find what a click landed on.
;(() => {
  'use strict'

  const root = document.getElementById('client')
  // Under a prefix too, as a Kalka Cloud workspace serves it at `/w/<workspace>/p/<token>`.
  const at = location.pathname.lastIndexOf('/p/')
  const token = location.pathname.slice(at + 3).split('/')[0] || ''
  const base = `${location.pathname.slice(0, Math.max(at, 0))}/p/${token}`
  const NAME_KEY = 'kalka-client-name'
  const VISITOR_KEY = 'kalka-client-visitor'
  const TIP_KEY = 'kalka-client-tip'
  // Inside another page (Notion, a site, a doc): the screens alone, without comments or settings.
  const embed = root.dataset.embed === 'true'
  /** How often an open page asks whether the designer sent a newer version. */
  const CHECK_EVERY_MS = 15000

  // ---------- Words, in Kalka's nine languages ----------

  const WORDS = {
    en: { original: 'Original', prototype: 'Prototype', previous: 'Previous screen', next: 'Next screen', screens: 'Screens', comment: 'Comment', comments: 'Comments', settings: 'Settings', close: 'Close', yourName: 'Your name', write: 'Write a comment…', cancel: 'Cancel', send: 'Send', sent: 'Comment sent to the designer', failed: 'Could not send. Try again.', empty: 'No comments yet. Click Comment, then anywhere on the screen.', tip: 'Click Comment, then anywhere on the screen to leave a note.', gotIt: 'Got it', you: 'You', reset: 'Reset', sendSettings: 'Send these settings', settingsSent: 'Settings sent to the designer', settingsIntro: 'Try the settings the designer shared. Nothing changes for anyone else until you send them.', presets: 'Presets', proposed: 'Proposed settings', off: 'This link is off', offText: 'The designer turned this link off, or it no longer exists. Ask them for a new one.', loading: 'Loading the prototype…', loadFailed: 'The prototype could not be loaded. Reload the page to try again.', justNow: 'just now', minutes: '{n} min ago', hours: '{n} h ago', days: '{n} d ago', on: 'On {screen}' },
    fr: { original: 'Original', prototype: 'Prototype', previous: 'Écran précédent', next: 'Écran suivant', screens: 'Écrans', comment: 'Commenter', comments: 'Commentaires', settings: 'Réglages', close: 'Fermer', yourName: 'Votre nom', write: 'Écrivez un commentaire…', cancel: 'Annuler', send: 'Envoyer', sent: 'Commentaire envoyé au designer', failed: "L'envoi a échoué. Réessayez.", empty: "Aucun commentaire pour l'instant. Cliquez sur Commenter, puis n'importe où sur l'écran.", tip: "Cliquez sur Commenter, puis n'importe où sur l'écran pour laisser une remarque.", gotIt: "C'est compris", you: 'Vous', reset: 'Réinitialiser', sendSettings: 'Envoyer ces réglages', settingsSent: 'Réglages envoyés au designer', settingsIntro: "Essayez les réglages partagés par le designer. Rien ne change pour les autres tant que vous ne les envoyez pas.", presets: 'Presets', proposed: 'Réglages proposés', off: 'Ce lien est désactivé', offText: "Le designer a désactivé ce lien, ou il n'existe plus. Demandez-lui un nouveau lien.", loading: 'Chargement du prototype…', loadFailed: "Le prototype n'a pas pu être chargé. Rechargez la page pour réessayer.", justNow: "à l'instant", minutes: 'il y a {n} min', hours: 'il y a {n} h', days: 'il y a {n} j', on: 'Sur {screen}' },
    de: { original: 'Original', prototype: 'Prototyp', previous: 'Vorheriger Screen', next: 'Nächster Screen', screens: 'Screens', comment: 'Kommentieren', comments: 'Kommentare', settings: 'Einstellungen', close: 'Schließen', yourName: 'Ihr Name', write: 'Kommentar schreiben…', cancel: 'Abbrechen', send: 'Senden', sent: 'Kommentar an den Designer gesendet', failed: 'Senden fehlgeschlagen. Bitte erneut versuchen.', empty: 'Noch keine Kommentare. Auf Kommentieren klicken, dann irgendwo auf den Screen.', tip: 'Auf Kommentieren klicken, dann irgendwo auf den Screen, um eine Notiz zu hinterlassen.', gotIt: 'Verstanden', you: 'Sie', reset: 'Zurücksetzen', sendSettings: 'Diese Einstellungen senden', settingsSent: 'Einstellungen an den Designer gesendet', settingsIntro: 'Probieren Sie die geteilten Einstellungen aus. Für andere ändert sich nichts, bis Sie sie senden.', presets: 'Presets', proposed: 'Vorgeschlagene Einstellungen', off: 'Dieser Link ist deaktiviert', offText: 'Der Designer hat diesen Link deaktiviert oder er existiert nicht mehr. Bitten Sie um einen neuen.', loading: 'Prototyp wird geladen…', loadFailed: 'Der Prototyp konnte nicht geladen werden. Laden Sie die Seite neu.', justNow: 'gerade eben', minutes: 'vor {n} Min.', hours: 'vor {n} Std.', days: 'vor {n} T.', on: 'Auf {screen}' },
    es: { original: 'Original', prototype: 'Prototipo', previous: 'Pantalla anterior', next: 'Pantalla siguiente', screens: 'Pantallas', comment: 'Comentar', comments: 'Comentarios', settings: 'Ajustes', close: 'Cerrar', yourName: 'Tu nombre', write: 'Escribe un comentario…', cancel: 'Cancelar', send: 'Enviar', sent: 'Comentario enviado al diseñador', failed: 'No se pudo enviar. Inténtalo de nuevo.', empty: 'Aún no hay comentarios. Haz clic en Comentar y luego en cualquier parte de la pantalla.', tip: 'Haz clic en Comentar y luego en cualquier parte de la pantalla para dejar una nota.', gotIt: 'Entendido', you: 'Tú', reset: 'Restablecer', sendSettings: 'Enviar estos ajustes', settingsSent: 'Ajustes enviados al diseñador', settingsIntro: 'Prueba los ajustes que compartió el diseñador. Nada cambia para nadie hasta que los envíes.', presets: 'Presets', proposed: 'Ajustes propuestos', off: 'Este enlace está desactivado', offText: 'El diseñador desactivó este enlace o ya no existe. Pídele uno nuevo.', loading: 'Cargando el prototipo…', loadFailed: 'No se pudo cargar el prototipo. Recarga la página.', justNow: 'ahora mismo', minutes: 'hace {n} min', hours: 'hace {n} h', days: 'hace {n} d', on: 'En {screen}' },
    it: { original: 'Originale', prototype: 'Prototipo', previous: 'Schermata precedente', next: 'Schermata successiva', screens: 'Schermate', comment: 'Commenta', comments: 'Commenti', settings: 'Impostazioni', close: 'Chiudi', yourName: 'Il tuo nome', write: 'Scrivi un commento…', cancel: 'Annulla', send: 'Invia', sent: 'Commento inviato al designer', failed: 'Invio non riuscito. Riprova.', empty: 'Ancora nessun commento. Clicca su Commenta, poi in un punto qualsiasi della schermata.', tip: 'Clicca su Commenta, poi in un punto qualsiasi della schermata per lasciare una nota.', gotIt: 'Ho capito', you: 'Tu', reset: 'Ripristina', sendSettings: 'Invia queste impostazioni', settingsSent: 'Impostazioni inviate al designer', settingsIntro: 'Prova le impostazioni condivise dal designer. Per gli altri non cambia nulla finché non le invii.', presets: 'Preset', proposed: 'Impostazioni proposte', off: 'Questo link è disattivato', offText: 'Il designer ha disattivato questo link o non esiste più. Chiedigliene uno nuovo.', loading: 'Caricamento del prototipo…', loadFailed: 'Impossibile caricare il prototipo. Ricarica la pagina.', justNow: 'adesso', minutes: '{n} min fa', hours: '{n} h fa', days: '{n} g fa', on: 'Su {screen}' },
    ja: { original: 'オリジナル', prototype: 'プロトタイプ', previous: '前の画面', next: '次の画面', screens: '画面', comment: 'コメント', comments: 'コメント一覧', settings: '設定', close: '閉じる', yourName: 'お名前', write: 'コメントを入力…', cancel: 'キャンセル', send: '送信', sent: 'デザイナーにコメントを送りました', failed: '送信できませんでした。もう一度お試しください。', empty: 'まだコメントはありません。「コメント」を押して、画面のどこかをクリックしてください。', tip: '「コメント」を押して、画面のどこかをクリックするとメモを残せます。', gotIt: 'わかりました', you: 'あなた', reset: 'リセット', sendSettings: 'この設定を送る', settingsSent: 'デザイナーに設定を送りました', settingsIntro: 'デザイナーが共有した設定を試せます。送信するまで他の人には何も変わりません。', presets: 'プリセット', proposed: '提案された設定', off: 'このリンクは無効です', offText: 'デザイナーがこのリンクを無効にしたか、存在しません。新しいリンクを依頼してください。', loading: 'プロトタイプを読み込み中…', loadFailed: 'プロトタイプを読み込めませんでした。ページを再読み込みしてください。', justNow: 'たった今', minutes: '{n}分前', hours: '{n}時間前', days: '{n}日前', on: '{screen} 上' },
    pl: { original: 'Oryginał', prototype: 'Prototyp', previous: 'Poprzedni ekran', next: 'Następny ekran', screens: 'Ekrany', comment: 'Skomentuj', comments: 'Komentarze', settings: 'Ustawienia', close: 'Zamknij', yourName: 'Twoje imię', write: 'Napisz komentarz…', cancel: 'Anuluj', send: 'Wyślij', sent: 'Komentarz wysłany do projektanta', failed: 'Nie udało się wysłać. Spróbuj ponownie.', empty: 'Brak komentarzy. Kliknij Skomentuj, a potem dowolne miejsce na ekranie.', tip: 'Kliknij Skomentuj, a potem dowolne miejsce na ekranie, aby zostawić uwagę.', gotIt: 'Rozumiem', you: 'Ty', reset: 'Przywróć', sendSettings: 'Wyślij te ustawienia', settingsSent: 'Ustawienia wysłane do projektanta', settingsIntro: 'Wypróbuj ustawienia udostępnione przez projektanta. Dla innych nic się nie zmienia, dopóki ich nie wyślesz.', presets: 'Presety', proposed: 'Proponowane ustawienia', off: 'Ten link jest wyłączony', offText: 'Projektant wyłączył ten link lub już nie istnieje. Poproś o nowy.', loading: 'Ładowanie prototypu…', loadFailed: 'Nie udało się wczytać prototypu. Odśwież stronę.', justNow: 'przed chwilą', minutes: '{n} min temu', hours: '{n} godz. temu', days: '{n} dni temu', on: 'Na ekranie {screen}' },
    ru: { original: 'Оригинал', prototype: 'Прототип', previous: 'Предыдущий экран', next: 'Следующий экран', screens: 'Экраны', comment: 'Комментировать', comments: 'Комментарии', settings: 'Настройки', close: 'Закрыть', yourName: 'Ваше имя', write: 'Напишите комментарий…', cancel: 'Отмена', send: 'Отправить', sent: 'Комментарий отправлен дизайнеру', failed: 'Не удалось отправить. Попробуйте ещё раз.', empty: 'Комментариев пока нет. Нажмите «Комментировать», затем в любое место экрана.', tip: 'Нажмите «Комментировать», затем в любое место экрана, чтобы оставить заметку.', gotIt: 'Понятно', you: 'Вы', reset: 'Сбросить', sendSettings: 'Отправить эти настройки', settingsSent: 'Настройки отправлены дизайнеру', settingsIntro: 'Попробуйте настройки, которыми поделился дизайнер. Для других ничего не изменится, пока вы их не отправите.', presets: 'Пресеты', proposed: 'Предложенные настройки', off: 'Ссылка отключена', offText: 'Дизайнер отключил эту ссылку, или её больше нет. Попросите новую.', loading: 'Загрузка прототипа…', loadFailed: 'Не удалось загрузить прототип. Обновите страницу.', justNow: 'только что', minutes: '{n} мин назад', hours: '{n} ч назад', days: '{n} д назад', on: 'На экране {screen}' },
    'zh-cn': { original: '原始', prototype: '原型', previous: '上一屏', next: '下一屏', screens: '屏幕', comment: '评论', comments: '评论列表', settings: '设置', close: '关闭', yourName: '你的名字', write: '写下评论…', cancel: '取消', send: '发送', sent: '评论已发送给设计师', failed: '发送失败，请重试。', empty: '还没有评论。点击“评论”，再点击屏幕上的任意位置。', tip: '点击“评论”，再点击屏幕上的任意位置即可留言。', gotIt: '知道了', you: '你', reset: '重置', sendSettings: '发送这些设置', settingsSent: '设置已发送给设计师', settingsIntro: '试试设计师共享的设置。发送之前，其他人看到的不会改变。', presets: '预设', proposed: '建议的设置', off: '此链接已关闭', offText: '设计师已关闭此链接，或链接已不存在。请向设计师索取新链接。', loading: '正在加载原型…', loadFailed: '无法加载原型。请刷新页面重试。', justNow: '刚刚', minutes: '{n} 分钟前', hours: '{n} 小时前', days: '{n} 天前', on: '在 {screen}', open: 'Open', updated: 'Updated to the latest version', open: 'Ouvrir', updated: 'Mis à jour avec la dernière version', open: 'Öffnen', updated: 'Auf die neueste Version aktualisiert', open: 'Abrir', updated: 'Actualizado a la última versión', open: 'Apri', updated: 'Aggiornato all’ultima versione', open: '開く', updated: '最新のバージョンに更新しました', open: 'Otwórz', updated: 'Zaktualizowano do najnowszej wersji', open: 'Открыть', updated: 'Обновлено до последней версии', open: '打开', updated: '已更新到最新版本' }
  }
  function language() {
    for (const tag of navigator.languages || [navigator.language || 'en']) {
      const lower = String(tag).toLowerCase()
      if (lower.startsWith('zh')) return 'zh-cn'
      const short = lower.split('-')[0]
      if (WORDS[short]) return short
    }
    return 'en'
  }
  const lang = language()
  document.documentElement.lang = lang
  const words = WORDS[lang]
  const t = (key, values) => String(words[key] ?? WORDS.en[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(values?.[name] ?? ''))

  // ---------- Helpers ----------

  const SVG = 'http://www.w3.org/2000/svg'
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue
      if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value)
      else node.setAttribute(key, value === true ? '' : value)
    }
    for (const child of children.flat(Infinity)) if (child != null && child !== false) node.append(child)
    return node
  }
  /** Stroke icons drawn here, in Hugeicons' style. */
  const ICONS = {
    left: 'M15 6s-6 4.419-6 6 6 6 6 6',
    right: 'M9 6s6 4.419 6 6-6 6-6 6',
    down: 'M18 9s-4.419 6-6 6-6-6-6-6',
    comment: 'M8 13.5h8m-8-5h4M6.099 19A9 9 0 1 1 12 21c-1.5 0-2.9-.37-4.137-1.02L3 21l1.099-3.9',
    sliders: 'M3 7h3m0 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0m4 0h11M3 17h11m0 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0m4 0h3',
    close: 'M18 6 6 18m12 0L6 6',
    list: 'M8 5h13M8 12h13M8 19h13M3.5 5h.01M3.5 12h.01M3.5 19h.01',
    send: 'M21 3 10 14M21 3l-7 18-4-7-7-4 18-7',
    reset: 'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5'
  }
  function icon(name) {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', ICONS[name])
    path.setAttribute('fill', 'none')
    path.setAttribute('stroke', 'currentColor')
    path.setAttribute('stroke-width', '1.6')
    path.setAttribute('stroke-linecap', 'round')
    path.setAttribute('stroke-linejoin', 'round')
    svg.append(path)
    return svg
  }
  function mark() {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('viewBox', '14 14 72 72')
    svg.innerHTML = '<rect x="14" y="14" width="22" height="72" fill="#efefec"/><path d="M40 50 L86 14 L86 50 Z" fill="#efefec"/><path d="M40 50 A46 36 0 0 0 86 86 L86 50 Z" fill="#efefec"/>'
    return el('span', { class: 'cl-mark', 'aria-hidden': 'true' }, svg)
  }
  function stored(key) { try { return localStorage.getItem(key) } catch { return null } }
  function store(key, value) { try { localStorage.setItem(key, value) } catch {} }
  function visitorId() {
    let id = stored(VISITOR_KEY)
    if (!id || !/^[a-z0-9]{16,32}$/.test(id)) {
      const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
      id = [...crypto.getRandomValues(new Uint8Array(24))].map((byte) => chars[byte % 36]).join('')
      store(VISITOR_KEY, id)
    }
    return id
  }
  function ago(time) {
    const minutes = Math.floor((Date.now() - time) / 60000)
    if (minutes < 1) return t('justNow')
    if (minutes < 60) return t('minutes', { n: minutes })
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return t('hours', { n: hours })
    return t('days', { n: Math.floor(hours / 24) })
  }
  let toastTimer = 0
  function toast(text) {
    document.querySelector('.cl-toast')?.remove()
    const node = el('div', { class: 'cl-toast', role: 'status' }, text)
    document.body.append(node)
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => node.remove(), 2600)
  }
  async function getJSON(path) {
    const response = await fetch(base + path, { cache: 'no-store' })
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status })
    return response.json()
  }

  function message(title, text) {
    root.replaceChildren(el('div', { class: 'cl-message' }, mark(), el('h1', {}, title), el('p', {}, text)))
    document.body.style.overflow = 'auto'
    root.style.display = 'flex'
    root.style.height = '100%'
  }

  // ---------- State ----------

  const visitor = visitorId()
  const state = {
    prototype: null,
    screens: new Map(),
    links: new Map(),
    screenId: '',
    history: [],
    comments: [],
    commenting: false,
    panel: null,
    activeComment: null,
    tuning: {},
    preset: null
  }
  const ui = {}

  function screenIndex(id) { return state.prototype.screens.findIndex((screen) => screen.id === id) }
  function numberOf(comment) { return state.comments.indexOf(comment) + 1 }

  // ---------- Layout ----------

  function build() {
    const name = root.dataset.name || ''
    ui.screenName = el('span', { class: 'cl-screen-name' })
    ui.count = el('span', { class: 'cl-count' })
    ui.screenButton = el('button', { class: 'cl-screen', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: t('screens'), onclick: openScreenMenu }, ui.screenName, ui.count, icon('down'))
    ui.previous = el('button', { class: 'cl-icon', 'aria-label': t('previous'), title: `${t('previous')} (←)`, onclick: () => step(-1) }, icon('left'))
    ui.next = el('button', { class: 'cl-icon', 'aria-label': t('next'), title: `${t('next')} (→)`, onclick: () => step(1) }, icon('right'))
    ui.commentBadge = el('span', { class: 'cl-badge' }, '0')
    ui.commentButton = el('button', { class: 'cl-btn', 'aria-pressed': 'false', title: `${t('comment')} (C)`, onclick: () => setCommenting(!state.commenting) }, icon('comment'), el('span', { class: 'cl-label' }, t('comment')), el('span', { class: 'cl-kbd' }, 'C'))
    ui.listButton = el('button', { class: 'cl-btn ghost', 'aria-pressed': 'false', title: t('comments'), onclick: () => togglePanel('comments') }, icon('list'), el('span', { class: 'cl-label' }, t('comments')), ui.commentBadge)
    ui.settingsButton = el('button', { class: 'cl-btn ghost', 'aria-pressed': 'false', hidden: true, title: t('settings'), onclick: () => togglePanel('settings') }, icon('sliders'), el('span', { class: 'cl-label' }, t('settings')))

    const actions = embed
      ? [el('a', { class: 'cl-btn ghost', href: base, target: '_blank', rel: 'noopener' }, el('span', { class: 'cl-label' }, t('open')), icon('right'))]
      : [ui.settingsButton, ui.listButton, ui.commentButton]
    const bar = el('header', { class: 'cl-bar' },
      el('div', { class: 'cl-title' }, mark(), el('span', { class: 'cl-name' }, name), el('span', { class: 'cl-kind' }, t('prototype'))),
      el('nav', { class: 'cl-nav', 'aria-label': t('screens') }, ui.previous, ui.screenButton, ui.next),
      el('div', { class: 'cl-actions' }, ...actions))

    ui.frame = el('iframe', { class: 'cl-frame', sandbox: 'allow-same-origin', title: t('prototype') })
    ui.overlay = el('div', { class: 'cl-overlay', onclick: onOverlayClick })
    ui.device = el('div', { class: 'cl-device' }, ui.frame, ui.overlay)
    ui.stage = el('main', { class: 'cl-stage' }, ui.device)
    ui.side = el('aside', { class: 'cl-side', hidden: true, 'aria-live': 'polite' })
    ui.app = el('div', { class: 'cl-app' }, bar, ui.stage, ui.side)
    root.replaceChildren(ui.app)

    ui.frame.addEventListener('load', onFrameLoad)
    new ResizeObserver(fit).observe(ui.stage)
    document.addEventListener('keydown', onKey)

    if (!embed && !stored(TIP_KEY)) {
      ui.tip = el('div', { class: 'cl-tip' }, el('span', {}, t('tip')), el('button', { class: 'cl-btn', onclick: dismissTip }, t('gotIt')))
      document.body.append(ui.tip)
    }
  }

  function dismissTip() {
    store(TIP_KEY, '1')
    ui.tip?.remove()
    ui.tip = null
  }

  // ---------- Screens ----------

  function show(id, remember = true) {
    const screen = state.screens.get(id)
    if (!screen) return
    if (remember && state.screenId && state.screenId !== id) state.history.push(state.screenId)
    state.screenId = id
    closeComposer()
    const index = screenIndex(id)
    ui.screenName.textContent = screen.name
    ui.count.textContent = `${index + 1} / ${state.prototype.screens.length}`
    ui.previous.disabled = index <= 0
    ui.next.disabled = index >= state.prototype.screens.length - 1
    ui.frame.width = String(screen.width)
    ui.frame.height = String(screen.height)
    ui.frame.srcdoc = screen.html
    document.title = `${screen.name} – ${root.dataset.name || t('prototype')}`
    fit()
    drawPins()
    history.replaceState(null, '', `#${encodeURIComponent(id)}`)
  }

  function step(delta) {
    const screens = state.prototype.screens
    const next = screens[screenIndex(state.screenId) + delta]
    if (next) show(next.id)
  }

  /** The screen drawn at its own size, made smaller to fit the stage, never larger. */
  function fit() {
    const screen = state.screens.get(state.screenId)
    if (!screen) return
    const style = getComputedStyle(ui.stage)
    const room = ui.stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const scale = Math.min(1, room / screen.width)
    state.scale = scale
    ui.frame.style.transform = `scale(${scale})`
    ui.device.style.width = `${screen.width * scale}px`
    ui.device.style.height = `${screen.height * scale}px`
  }

  function onFrameLoad() {
    const doc = ui.frame.contentDocument
    if (!doc) return
    const links = state.links.get(state.screenId) || []
    const style = doc.createElement('style')
    style.id = 'kalka-client'
    const selectors = links.map((link) => `[data-kalka-node-id="${CSS.escape(link.node)}"]`)
    style.textContent = [
      state.prototype.fonts || '',
      'html,body{margin:0}',
      selectors.length ? `${selectors.join(',')}{cursor:pointer}` : '',
      selectors.length ? `html.kalka-hint :is(${selectors.join(',')}){outline:2px solid rgba(47,91,234,.85);outline-offset:-2px;background-color:rgba(47,91,234,.12)}` : ''
    ].join('\n')
    doc.head.append(style)
    applyTuning()
    doc.addEventListener('click', onScreenClick, true)
    doc.addEventListener('submit', (event) => event.preventDefault(), true)
  }

  let hintTimer = 0
  function onScreenClick(event) {
    event.preventDefault()
    const links = state.links.get(state.screenId) || []
    let node = event.target
    while (node && node.nodeType === 1) {
      const id = node.getAttribute('data-kalka-node-id')
      const link = id && links.find((candidate) => candidate.node === id)
      if (link) return follow(link.target)
      node = node.parentElement
    }
    // A click on nothing linked shows where the links are, as Figma's prototypes do.
    const doc = ui.frame.contentDocument
    if (!doc || links.length === 0) return
    doc.documentElement.classList.add('kalka-hint')
    clearTimeout(hintTimer)
    hintTimer = setTimeout(() => doc.documentElement.classList.remove('kalka-hint'), 700)
  }

  function follow(target) {
    if (target.kind === 'screen') show(target.id)
    else if (target.kind === 'back') {
      const previous = state.history.pop()
      if (previous) show(previous, false)
    } else if (target.kind === 'url') window.open(target.url, '_blank', 'noopener,noreferrer')
  }

  function openScreenMenu(event) {
    event.stopPropagation()
    closeMenus()
    const rect = ui.screenButton.getBoundingClientRect()
    const counts = new Map()
    for (const comment of state.comments) counts.set(comment.screenId, (counts.get(comment.screenId) || 0) + 1)
    const menu = el('div', { class: 'cl-menu', role: 'menu', style: `top:${rect.bottom + 6}px;left:${Math.max(8, rect.left + rect.width / 2 - 130)}px` },
      state.prototype.screens.map((screen) =>
        el('button', { role: 'menuitem', 'aria-current': String(screen.id === state.screenId), onclick: () => { closeMenus(); show(screen.id) } },
          el('span', {}, screen.name),
          counts.get(screen.id) ? el('span', { class: 'cl-pins-count' }, String(counts.get(screen.id))) : null)))
    document.body.append(menu)
    ui.screenButton.setAttribute('aria-expanded', 'true')
    menu.querySelector('button')?.focus()
    setTimeout(() => document.addEventListener('click', closeMenus, { once: true }))
  }

  function closeMenus() {
    document.querySelectorAll('.cl-menu').forEach((menu) => menu.remove())
    ui.screenButton?.setAttribute('aria-expanded', 'false')
  }

  // ---------- Comments ----------

  function setCommenting(on) {
    state.commenting = on
    ui.app.classList.toggle('cl-commenting', on)
    ui.commentButton.setAttribute('aria-pressed', String(on))
    if (on) dismissTip()
    else closeComposer()
  }

  function onOverlayClick(event) {
    if (!state.commenting || event.target !== ui.overlay) return
    const rect = ui.overlay.getBoundingClientRect()
    const x = (event.clientX - rect.left) / state.scale
    const y = (event.clientY - rect.top) / state.scale
    openComposer(x, y, event.clientX, event.clientY)
  }

  function openComposer(x, y, clientX, clientY) {
    closeComposer()
    const draft = el('div', { class: 'cl-pin is-draft', style: `left:${x * state.scale}px;top:${y * state.scale}px` }, '+')
    ui.overlay.append(draft)
    const known = stored(NAME_KEY) || ''
    const name = el('input', { class: 'cl-field', placeholder: t('yourName'), 'aria-label': t('yourName'), maxlength: '80', value: known, hidden: Boolean(known), autocomplete: 'name' })
    const text = el('textarea', { class: 'cl-field', placeholder: t('write'), 'aria-label': t('write'), maxlength: '4000' })
    const send = el('button', { class: 'cl-btn primary', disabled: true }, t('send'))
    const check = () => { send.disabled = !text.value.trim() || !name.value.trim() }
    name.addEventListener('input', check)
    text.addEventListener('input', check)
    text.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !send.disabled) submit()
    })
    async function submit() {
      send.disabled = true
      try {
        const comment = await postComment({ name: name.value.trim(), text: text.value.trim(), screenId: state.screenId, x, y })
        store(NAME_KEY, comment.name)
        closeComposer()
        state.activeComment = comment.id
        drawPins()
        renderPanel()
        toast(t('sent'))
      } catch {
        send.disabled = false
        toast(t('failed'))
      }
    }
    send.addEventListener('click', submit)
    const composer = el('div', { class: 'cl-composer', role: 'dialog', 'aria-label': t('comment') },
      name, text,
      el('div', { class: 'cl-row' }, el('span', { class: 'cl-hint' }, '⌘↵'),
        el('div', { class: 'cl-row' }, el('button', { class: 'cl-btn ghost', onclick: closeComposer }, t('cancel')), send)))
    const left = Math.min(clientX + 16, window.innerWidth - 316)
    const top = Math.min(clientY - 10, window.innerHeight - 200)
    composer.style.left = `${Math.max(8, left)}px`
    composer.style.top = `${Math.max(56, top)}px`
    document.body.append(composer)
    ui.composer = composer
    ui.draft = draft
    ;(known ? text : name).focus()
  }

  function closeComposer() {
    ui.composer?.remove()
    ui.draft?.remove()
    ui.composer = null
    ui.draft = null
  }

  async function postComment(fields) {
    const response = await fetch(`${base}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitor, ...fields })
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const comment = await response.json()
    state.comments.push(comment)
    updateBadge()
    return comment
  }

  function drawPins() {
    ui.overlay.querySelectorAll('.cl-pin:not(.is-draft)').forEach((pin) => pin.remove())
    for (const comment of state.comments) {
      if (comment.screenId !== state.screenId) continue
      const pin = el('button', {
        class: `cl-pin${comment.id === state.activeComment ? ' is-active' : ''}`,
        // A pin stays inside the screen even when its point is at an edge.
        style: `left:${Math.min(comment.x * state.scale, ui.overlay.clientWidth - 28)}px;top:${Math.max(28, comment.y * state.scale)}px`,
        'aria-label': `${comment.name}: ${comment.text}`,
        title: `${comment.mine ? t('you') : comment.name}: ${comment.text}`,
        onclick: (event) => { event.stopPropagation(); focusComment(comment) }
      }, String(numberOf(comment)))
      ui.overlay.append(pin)
    }
  }

  function focusComment(comment) {
    state.activeComment = comment.id
    if (comment.screenId !== state.screenId) show(comment.screenId)
    else drawPins()
    if (state.panel !== 'comments') togglePanel('comments')
    else renderPanel()
    ui.side.querySelector('.cl-comment.is-active')?.scrollIntoView({ block: 'nearest' })
  }

  function updateBadge() {
    ui.commentBadge.textContent = String(state.comments.length)
  }

  // ---------- Side panel: comments and settings ----------

  function togglePanel(panel) {
    state.panel = state.panel === panel ? null : panel
    ui.listButton.setAttribute('aria-pressed', String(state.panel === 'comments'))
    ui.settingsButton.setAttribute('aria-pressed', String(state.panel === 'settings'))
    renderPanel()
    fit()
    drawPins()
  }

  function renderPanel() {
    ui.side.hidden = !state.panel
    if (!state.panel) return
    const title = state.panel === 'comments' ? t('comments') : t('settings')
    const head = el('div', { class: 'cl-side-head' },
      el('span', { class: 'cl-side-title' }, title),
      el('button', { class: 'cl-icon', 'aria-label': t('close'), title: t('close'), onclick: () => togglePanel(state.panel) }, icon('close')))
    ui.side.replaceChildren(head, ...(state.panel === 'comments' ? commentsPanel() : settingsPanel()))
  }

  function commentsPanel() {
    if (state.comments.length === 0) return [el('div', { class: 'cl-side-body' }, el('p', { class: 'cl-empty' }, t('empty')))]
    const items = [...state.comments].reverse().map((comment) =>
      el('button', { class: `cl-comment${comment.id === state.activeComment ? ' is-active' : ''}`, onclick: () => focusComment(comment) },
        el('span', { class: 'cl-num', 'aria-hidden': 'true' }, String(numberOf(comment))),
        el('span', {},
          el('span', { class: 'cl-meta' }, el('span', { class: 'cl-author' }, comment.mine ? t('you') : comment.name), el('span', {}, ago(comment.createdAt))),
          el('span', { class: 'cl-text', style: 'display:block' }, comment.text),
          el('span', { class: 'cl-where', style: 'display:block' }, t('on', { screen: state.screens.get(comment.screenId)?.name || '' })))))
    return [el('div', { class: 'cl-side-body' }, items)]
  }

  /** The value a control shows: its own steps when it has a unit-less factor, else as given. */
  function formatValue(control, value) {
    const decimals = control.step > 0 && control.step < 1 ? Math.min(3, String(control.step).split('.')[1]?.length || 2) : 0
    return String(Number(Number(value).toFixed(decimals)))
  }

  /** Where a value sits along a control, from 0 to 100. */
  function percentOf(control, value) {
    const span = control.max - control.min
    return span > 0 ? Math.min(100, Math.max(0, ((value - control.min) / span) * 100)) : 0
  }

  /** The filled part of a slider runs from the design's own value to the chosen one. */
  function paintRange(range, control, value) {
    const origin = percentOf(control, control.value)
    const at = percentOf(control, value)
    range.style.setProperty('--from', `${Math.min(origin, at)}%`)
    range.style.setProperty('--to', `${Math.max(origin, at)}%`)
    range.style.setProperty('--origin', `${origin}%`)
  }

  function isRange(control) {
    return !control.type || control.type === 'range'
  }

  /** After a change by hand: no preset is chosen any more, and the change can be sent. */
  function markChanged(row) {
    state.preset = null
    row.dataset.changed = 'true'
    ui.side.querySelectorAll('.cl-preset').forEach((button) => button.setAttribute('aria-pressed', 'false'))
    ui.side.querySelectorAll('.cl-side-foot button').forEach((button) => { button.disabled = false })
    applyTuning()
  }

  function controlRow(control, output, ...content) {
    return el('div', { class: 'cl-control', 'data-type': control.type || 'range', 'data-changed': String(control.id in state.tuning) },
      el('div', { class: 'cl-control-head' }, el('span', { class: 'cl-control-label' }, control.label), output), ...content)
  }

  function rangeRow(control) {
    const value = state.tuning[control.id] ?? control.value
    const output = el('span', { class: 'cl-control-value' }, formatValue(control, value))
    const range = el('input', { class: `cl-range${control.track === 'hue' ? ' is-hue' : ''}`, type: 'range', min: String(control.min), max: String(control.max), step: String(control.step || 'any'), value: String(value), 'aria-label': control.label })
    const row = controlRow(control, output, range)
    paintRange(range, control, value)
    range.addEventListener('input', () => {
      const next = Number(range.value)
      state.tuning[control.id] = next
      output.textContent = formatValue(control, next)
      paintRange(range, control, next)
      markChanged(row)
    })
    // Double-click puts one slider back to the design's own value.
    range.addEventListener('dblclick', () => {
      delete state.tuning[control.id]
      renderPanel()
      applyTuning()
    })
    return row
  }

  /** Swatches, a switch or a list of choices: one option at a time. */
  function optionRow(control) {
    const chosen = state.tuning[control.id] ?? control.value
    const option = control.options.find((candidate) => candidate.id === chosen) || control.options[0]
    const output = el('span', { class: 'cl-control-value' }, option.label)
    let row
    const choose = (id) => {
      state.tuning[control.id] = id
      if (id === control.value) delete state.tuning[control.id]
      const next = control.options.find((candidate) => candidate.id === id)
      output.textContent = next ? next.label : ''
      row.querySelectorAll('[aria-pressed], [role="switch"]').forEach((button) => {
        if (button.getAttribute('role') === 'switch') button.setAttribute('aria-checked', String(id === control.options[1].id))
        else button.setAttribute('aria-pressed', String(button.dataset.option === id))
      })
      markChanged(row)
      if (!(control.id in state.tuning)) row.dataset.changed = 'false'
    }
    if (control.type === 'toggle') {
      const [off, on] = control.options
      const toggle = el('button', { class: 'cl-switch', role: 'switch', 'aria-checked': String(chosen === on.id), 'aria-label': control.label, onclick: () => choose(toggle.getAttribute('aria-checked') === 'true' ? off.id : on.id) }, el('span', { class: 'cl-switch-thumb' }))
      row = el('div', { class: 'cl-control is-inline', 'data-type': 'toggle', 'data-changed': String(control.id in state.tuning) },
        el('span', { class: 'cl-control-label' }, control.label), el('span', { class: 'cl-inline-end' }, output, toggle))
      return row
    }
    if (control.type === 'swatches') {
      const swatches = el('div', { class: 'cl-swatches', role: 'group', 'aria-label': control.label }, control.options.map((candidate) =>
        el('button', { class: 'cl-swatch', 'data-option': candidate.id, 'aria-pressed': String(candidate.id === option.id), 'aria-label': candidate.label, title: candidate.label, style: `--swatch:${candidate.color || '#888'}`, onclick: () => choose(candidate.id) })))
      row = controlRow(control, output, swatches)
      return row
    }
    const choices = el('div', { class: 'cl-choices', role: 'group', 'aria-label': control.label }, control.options.map((candidate) =>
      el('button', { class: 'cl-choice', 'data-option': candidate.id, 'aria-pressed': String(candidate.id === option.id), onclick: () => choose(candidate.id) }, candidate.label)))
    row = controlRow(control, output, choices)
    return row
  }

  function settingsPanel() {
    const tuning = state.prototype.tuning
    const body = el('div', { class: 'cl-side-body cl-tuning' }, el('p', { class: 'cl-tuning-intro' }, t('settingsIntro')))
    const changed = Object.keys(state.tuning).length > 0
    if (tuning.presets.length > 0) {
      const original = el('button', { class: 'cl-preset', 'aria-pressed': String(!changed), onclick: resetTuning }, t('original'))
      body.append(el('div', { class: 'cl-section' }, t('presets')),
        el('div', { class: 'cl-presets', role: 'group', 'aria-label': t('presets') }, original, tuning.presets.map((preset) =>
          el('button', { class: 'cl-preset', 'aria-pressed': String(state.preset === preset.id), onclick: () => choosePreset(preset) }, preset.name))))
    }
    const controls = el('div', { class: 'cl-controls' })
    for (const control of tuning.controls) controls.append(isRange(control) ? rangeRow(control) : optionRow(control))
    body.append(controls)
    ui.tuningName = stored(NAME_KEY) ? null : el('input', { class: 'cl-field', placeholder: t('yourName'), 'aria-label': t('yourName'), maxlength: '80', autocomplete: 'name' })
    const foot = el('div', { class: 'cl-side-foot' },
      ui.tuningName,
      el('div', { class: 'cl-row' },
        el('button', { class: 'cl-icon cl-reset', disabled: !changed, 'aria-label': t('reset'), title: t('reset'), onclick: resetTuning }, icon('reset')),
        el('button', { class: 'cl-btn primary cl-grow', disabled: !changed, onclick: sendTuning }, icon('send'), t('sendSettings'))))
    return [body, foot]
  }

  function choosePreset(preset) {
    state.preset = preset.id
    state.tuning = { ...preset.values }
    renderPanel()
    applyTuning()
  }

  function resetTuning() {
    state.tuning = {}
    state.preset = null
    renderPanel()
    applyTuning()
  }

  /** The CSS a control's value gives: the nearest of the steps the designer's Kalka worked out. */
  function cssFor(control, value) {
    if (!isRange(control)) return control.options.find((option) => option.id === value)?.css || {}
    let best = control.stops[0]
    for (const stop of control.stops) if (Math.abs(stop.value - value) < Math.abs(best.value - value)) best = stop
    return best.css
  }

  function applyTuning() {
    const doc = ui.frame?.contentDocument
    const tuning = state.prototype?.tuning
    if (!doc || !tuning) return
    let style = doc.getElementById('kalka-client-tuning')
    if (!style) {
      style = doc.createElement('style')
      style.id = 'kalka-client-tuning'
      doc.head.append(style)
    }
    const values = {}
    for (const control of tuning.controls) {
      if (!(control.id in state.tuning)) continue
      Object.assign(values, cssFor(control, state.tuning[control.id]))
    }
    // Names were checked by the server: `--` and letters, digits, dashes; values keep no `}`.
    const declarations = Object.entries(values).map(([name, value]) => `${name}:${String(value).replace(/[{}<]/g, '')}`)
    style.textContent = declarations.length ? `:root{${declarations.join(';')}}` : ''
  }

  async function sendTuning() {
    const tuning = state.prototype.tuning
    const preset = tuning.presets.find((candidate) => candidate.id === state.preset)
    const lines = tuning.controls
      .filter((control) => control.id in state.tuning)
      .map((control) => `${control.label} : ${isRange(control) ? formatValue(control, state.tuning[control.id]) : control.options.find((option) => option.id === state.tuning[control.id])?.label || ''}`)
    const text = `${t('proposed')}${preset ? ` (${preset.name})` : ''}\n${lines.join('\n')}`
    const name = stored(NAME_KEY) || ui.tuningName?.value.trim() || ''
    if (!name) {
      ui.tuningName?.focus()
      return
    }
    try {
      await postComment({ name, text, screenId: state.screenId, x: 0, y: 0 })
      store(NAME_KEY, name)
      drawPins()
      renderPanel()
      toast(t('settingsSent'))
    } catch {
      toast(t('failed'))
    }
  }

  // ---------- Keys ----------

  function onKey(event) {
    const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea')
    if (event.key === 'Escape') {
      if (ui.composer) closeComposer()
      else if (state.commenting) setCommenting(false)
      else closeMenus()
      return
    }
    if (typing || event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === 'ArrowRight') step(1)
    else if (event.key === 'ArrowLeft') step(-1)
    else if (!embed && (event.key === 'c' || event.key === 'C')) setCommenting(!state.commenting)
  }

  /** Takes a prototype in: its screens and where their clicks go. */
  function take(prototype) {
    state.prototype = prototype
    state.screens = new Map(prototype.screens.map((screen) => [screen.id, screen]))
    state.links = new Map()
    for (const link of prototype.links) {
      const list = state.links.get(link.screen) || []
      list.push(link)
      state.links.set(link.screen, list)
    }
    if (prototype.tuning && prototype.tuning.controls.length > 0 && ui.settingsButton) ui.settingsButton.hidden = false
  }

  // ---------- Live ----------

  // The page follows the file: when the designer sends a newer version, by hand or because
  // their Kalka keeps the link up to date, the page draws it where the visitor is.
  let version = 0
  let checking = false
  async function checkVersion() {
    if (checking || document.hidden || ui.composer) return
    checking = true
    try {
      const { updatedAt } = await getJSON('/version')
      if (version && updatedAt > version) {
        const prototype = await getJSON('/prototype')
        take(prototype)
        const keep = state.screens.has(state.screenId) ? state.screenId : prototype.start
        state.screenId = ''
        state.history = state.history.filter((id) => state.screens.has(id))
        show(state.screens.has(keep) ? keep : prototype.screens[0].id, false)
        if (!embed) toast(t('updated'))
      }
      version = updatedAt
    } catch {
      // Offline for a moment, or the link was turned off: the page keeps what it shows.
    } finally {
      checking = false
    }
  }
  function followVersions() {
    void checkVersion()
    setInterval(() => void checkVersion(), CHECK_EVERY_MS)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void checkVersion()
    })
  }

  // ---------- Start ----------

  async function start() {
    if (root.dataset.off === 'true') return message(t('off'), t('offText'))
    root.replaceChildren(el('div', { class: 'cl-message' }, el('p', {}, t('loading'))))
    let prototype
    try {
      ;[prototype, state.comments] = await Promise.all([getJSON('/prototype'), embed ? [] : getJSON(`/comments?visitor=${visitor}`)])
    } catch (error) {
      return error.status === 404 ? message(t('off'), t('offText')) : message(t('loadFailed'), '')
    }
    build()
    take(prototype)
    updateBadge()
    const wanted = decodeURIComponent(location.hash.slice(1))
    show(state.screens.has(wanted) ? wanted : state.screens.has(prototype.start) ? prototype.start : prototype.screens[0].id, false)
    followVersions()
  }

  void start()
})()
