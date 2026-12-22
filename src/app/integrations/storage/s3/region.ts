const DEFAULT_REGION = 'us-east-1'

/**
 * Hosts that name the region requests are signed for: Backblaze B2, then Amazon with the bucket
 * in the path or in front of the host. Amazon also has `dualstack` and `control` at that place.
 */
const REGION_IN_HOST = [
  /^s3\.([a-z\d-]+)\.backblazeb2\.com$/,
  /^s3[.-](?!(?:dualstack|control)\.)([a-z\d-]+)\.amazonaws\.com$/,
  /\.s3[.-](?!dualstack\.)([a-z\d-]+)\.amazonaws\.com$/
]

const CLOUDFLARE_R2 = /(?:^|\.)r2\.cloudflarestorage\.com$/

/** An address as people type it: with or without a scheme, spaces, or a slash at the end. */
export function endpointURL(typed: string): string {
  const address = typed.trim().replace(/\/+$/, '')
  if (!address) throw new Error('S3 endpoint is required')
  return /^https?:\/\//.test(address) ? address : `https://${address}`
}

/** The region an endpoint is in, so that people rarely have to know it. */
export function regionOfEndpoint(typed: string): string {
  const address = typed.trim() && endpointURL(typed)
  if (!URL.canParse(address)) return DEFAULT_REGION
  const { hostname } = new URL(address)
  if (CLOUDFLARE_R2.test(hostname)) return 'auto'
  for (const pattern of REGION_IN_HOST) {
    const region = pattern.exec(hostname)?.[1]
    if (region) return region
  }
  // A server of one's own signs with any region, as long as there is one.
  return DEFAULT_REGION
}
