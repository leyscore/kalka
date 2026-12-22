/** A secret as it sits on disk. Both fields are read back from databases already out there. */
export interface SealedSecret {
  iv: ArrayBuffer
  ciphertext: ArrayBuffer
}

/** The size AES-GCM expects of its initialization vector. */
const IV_BYTES = 12

/** The secret is bound to the name it is stored under, so one cannot be passed off as another. */
function algorithm(iv: ArrayBuffer, storedAs: string): AesGcmParams {
  return { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(storedAs) }
}

/** A key the browser keeps to itself: it can be stored and used, never read out. */
export function createSealingKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function sealSecret(
  key: CryptoKey,
  storedAs: string,
  secret: string
): Promise<SealedSecret> {
  const { buffer: iv } = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const plaintext = new TextEncoder().encode(secret)
  return { iv, ciphertext: await crypto.subtle.encrypt(algorithm(iv, storedAs), key, plaintext) }
}

export async function openSecret(
  key: CryptoKey,
  storedAs: string,
  { iv, ciphertext }: SealedSecret
): Promise<string> {
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(algorithm(iv, storedAs), key, ciphertext)
  )
}
