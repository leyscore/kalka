// Relays a Kalka server's sign-in redirect (?code= or ?error=) to the editor that started it,
// which trades the one-time code for a session, then closes this window.
const channel = new BroadcastChannel('kalka:server-oauth')
channel.postMessage(window.location.search)
channel.close()
window.close()
// Seen only when the browser keeps the window open.
if (!new URLSearchParams(window.location.search).get('code'))
  document.body.dataset.state = 'stopped'
