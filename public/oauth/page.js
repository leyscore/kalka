// Says how the sign-in ended (`data-state` on the body) in the reader's language: the one chosen
// in Kalka when this page shares its storage, else the browser's. The page itself is in English.
;(function () {
  var TEXTS = {
    de: {
      done: ['Angemeldet', 'Du kannst diesen Tab schließen und zu Kalka zurückkehren.'],
      stopped: ['Anmeldung abgebrochen', 'Kehre zu Kalka zurück, um es erneut zu versuchen.'],
      opening: [
        'Zurück zu Kalka',
        'Dein Browser fragt vielleicht, bevor er die App öffnet.',
        'Kalka öffnen'
      ]
    },
    es: {
      done: ['Sesión iniciada', 'Puedes cerrar esta pestaña y volver a Kalka.'],
      stopped: ['Inicio de sesión interrumpido', 'Vuelve a Kalka para intentarlo de nuevo.'],
      opening: [
        'De vuelta a Kalka',
        'Tu navegador puede preguntarte antes de abrir la aplicación.',
        'Abrir Kalka'
      ]
    },
    fr: {
      done: ['Connexion réussie', 'Vous pouvez fermer cet onglet et revenir dans Kalka.'],
      stopped: ['Connexion interrompue', 'Revenez dans Kalka pour réessayer.'],
      opening: [
        'Retour dans Kalka',
        'Votre navigateur peut demander avant d’ouvrir l’app.',
        'Ouvrir Kalka'
      ]
    },
    it: {
      done: ['Accesso effettuato', 'Puoi chiudere questa scheda e tornare a Kalka.'],
      stopped: ['Accesso interrotto', 'Torna a Kalka per riprovare.'],
      opening: [
        'Ritorno a Kalka',
        'Il browser potrebbe chiederti conferma prima di aprire l’app.',
        'Apri Kalka'
      ]
    },
    ja: {
      done: ['サインインしました', 'このタブを閉じて Kalka に戻ってください。'],
      stopped: ['サインインが中断されました', 'Kalka に戻ってもう一度お試しください。'],
      opening: [
        'Kalka に戻ります',
        'アプリを開く前に、ブラウザが確認を求めることがあります。',
        'Kalka を開く'
      ]
    },
    pl: {
      done: ['Zalogowano', 'Możesz zamknąć tę kartę i wrócić do Kalki.'],
      stopped: ['Logowanie przerwane', 'Wróć do Kalki, aby spróbować ponownie.'],
      opening: [
        'Powrót do Kalki',
        'Przeglądarka może zapytać, zanim otworzy aplikację.',
        'Otwórz Kalkę'
      ]
    },
    ru: {
      done: ['Вход выполнен', 'Можно закрыть эту вкладку и вернуться в Kalka.'],
      stopped: ['Вход прерван', 'Вернитесь в Kalka, чтобы попробовать снова.'],
      opening: [
        'Возвращаемся в Kalka',
        'Браузер может спросить разрешение, прежде чем открыть приложение.',
        'Открыть Kalka'
      ]
    },
    zh: {
      done: ['已登录', '你可以关闭此标签页并返回 Kalka。'],
      stopped: ['登录已中断', '请返回 Kalka 重试。'],
      opening: ['正在返回 Kalka', '浏览器在打开应用前可能会先询问你。', '打开 Kalka']
    }
  }
  var ENGLISH_STOPPED = ['Sign-in stopped', 'Go back to Kalka to try again.']
  var chosen = null
  try {
    chosen = localStorage.getItem('kalka-locale')
  } catch (error) {
    // Storage can be blocked; the browser's language then decides.
  }
  var tags = (chosen ? [chosen] : []).concat(navigator.languages || [navigator.language || 'en'])
  var language = tags
    .map(function (tag) {
      return tag.slice(0, 2).toLowerCase()
    })
    .find(function (tag) {
      return tag === 'en' || TEXTS[tag]
    })
  var state = document.body.dataset.state
  var translated = TEXTS[language]
  // English is in the page, but for a sign-in that a page's own script found stopped.
  var words = translated ? translated[state] : state === 'stopped' ? ENGLISH_STOPPED : null
  if (!words) return
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : translated ? language : 'en'
  ;['title', 'text', 'return'].forEach(function (id, index) {
    var element = document.getElementById(id)
    if (element && words[index]) element.textContent = words[index]
  })
})()
