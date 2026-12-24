export {}

const { engineAvailable, sha1, inflateRaw, deflateRaw } = await import('../dist/index.js')

const digest = sha1(new TextEncoder().encode('abc'))
const hex = digest ? Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('') : ''
const text = new TextEncoder().encode('kalka '.repeat(50))
const deflated = deflateRaw(text)
const inflated = deflated && inflateRaw(deflated)
if (
  !engineAvailable() ||
  hex !== 'a9993e364706816aba3e25717850c26c9cd0d89d' ||
  !inflated ||
  new TextDecoder().decode(inflated) !== 'kalka '.repeat(50)
) {
  throw new Error('Expected the built engine package to hash and round-trip DEFLATE')
}
