/** How long the browser is given to start a download before its data is let go. */
const START_MS = 100

/** Hands bytes to the browser as a file to download. */
export function downloadBlob(data: Uint8Array, filename: string, mime: string): void {
  const href = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: mime }))
  const link = Object.assign(document.createElement('a'), { href, download: filename })
  link.style.display = 'none'
  // Firefox follows only a link that is in the page.
  document.body.append(link)
  link.click()
  setTimeout(() => {
    link.remove()
    URL.revokeObjectURL(href)
  }, START_MS)
}
