// OpenRouter sends this window here once the person has signed in. The editor that opened it is
// waiting for the answer: it checks it and gets the key.
const channel = new BroadcastChannel('kalka:openrouter-oauth')
channel.postMessage(window.location.search)
channel.close()
window.close()
// Seen only when the browser keeps the window open.
if (!new URLSearchParams(window.location.search).get('code'))
  document.body.dataset.state = 'stopped'
