import { randomHex } from '@kalka/scene-graph/random'

/**
 * A random UUID, version 4. `crypto.randomUUID` is missing where Kalka is served over plain HTTP,
 * which is how it runs on a team's own network.
 */
export function randomUUID(): string {
  const hex = randomHex(16)
  const variant = '89ab'.charAt(Number.parseInt(hex.charAt(16), 16) % 4)
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    variant + hex.slice(17, 20),
    hex.slice(20)
  ].join('-')
}
