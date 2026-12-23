// OpenRouter sends the browser here once the person has signed in. The answer goes on to the
// desktop app, which checks it and gets the key. Seeing it here gives nothing away: only the app
// has the verifier that goes with the code.
const appLink = new URL('kalka://oauth/openrouter')
appLink.search = location.search
location.replace(appLink)
// Browsers may ask before they open an app; the link is there for who said no.
const link = document.getElementById('return')
if (link) link.href = appLink.href
