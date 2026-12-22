// Offers to reload when the app stops loading behind the boot splash. The browser runs the app only
// once every one of its files has arrived, so a single stalled request would leave the splash up
// for good, with no word. Kept apart from the app, which is what may never come.
;(function () {
  // The desktop app reads its files from disk.
  if (!/^https?:$/.test(location.protocol)) return

  /** The least time since the page opened, and since a file last arrived, before saying so. */
  var PATIENCE_MS = 12000
  var QUIET_MS = 5000

  var COPY = {
    en: ['Kalka is taking longer than usual to load.', 'Reload'],
    de: ['Kalka braucht länger als sonst zum Laden.', 'Neu laden'],
    es: ['Kalka está tardando más de lo habitual en cargar.', 'Recargar'],
    fr: ['Kalka met plus de temps que d’habitude à charger.', 'Recharger'],
    it: ['Kalka sta impiegando più del solito a caricarsi.', 'Ricarica'],
    ja: ['Kalka の読み込みに通常より時間がかかっています。', '再読み込み'],
    pl: ['Kalka ładuje się dłużej niż zwykle.', 'Odśwież'],
    ru: ['Kalka загружается дольше обычного.', 'Перезагрузить'],
    zh: ['Kalka 的加载时间比平时长。', '重新加载']
  }

  function copy() {
    var saved = null
    try {
      saved = localStorage.getItem('kalka-locale')
    } catch (error) {
      // Storage can be blocked; the browser's language decides.
    }
    return COPY[(saved || navigator.language || 'en').slice(0, 2)] || COPY.en
  }

  var arrivedAt = 0
  try {
    new PerformanceObserver(function () {
      arrivedAt = performance.now()
    }).observe({ type: 'resource', buffered: true })
  } catch (error) {
    // Without resource timing, only the time since the page opened counts.
  }

  var timer = setInterval(function () {
    var notice = document.getElementById('boot-stall')
    if (!notice) return
    // The splash leaves once the app has mounted or explained why it cannot.
    if (!document.getElementById('boot-splash')) {
      clearInterval(timer)
      notice.remove()
      return
    }
    var now = performance.now()
    if (!notice.hidden || now < PATIENCE_MS || now - arrivedAt < QUIET_MS) return
    var text = copy()
    var button = notice.querySelector('button')
    notice.hidden = false
    notice.querySelector('p').textContent = text[0]
    button.textContent = text[1]
    button.addEventListener('click', function () {
      location.reload()
    })
  }, 1000)
})()
