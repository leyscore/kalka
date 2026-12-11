// Applies the saved theme before the first paint, so the boot splash shows the day or the night
// sky the app will open in. The app applies it again once it runs (src/app/shell/theme.ts).
;(function () {
  try {
    var saved = localStorage.getItem('kalka:theme') || 'dark'
    var dark = saved === 'auto' ? matchMedia('(prefers-color-scheme: dark)').matches : saved !== 'light'
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  } catch (error) {
    // Storage can be blocked; the splash then follows the system's colour scheme.
  }
  // A fresh install opens on the welcome's film: the splash is then only the film's first night.
  try {
    var preferences = localStorage.getItem('kalka:preferences:v1')
    var welcome = preferences ? (JSON.parse(preferences).onboarding || {}).welcome : 'pending'
    if (welcome === undefined || welcome === 'pending') document.documentElement.dataset.firstRun = ''
  } catch (error) {
    // Unreadable preferences: the usual splash.
  }
})()
