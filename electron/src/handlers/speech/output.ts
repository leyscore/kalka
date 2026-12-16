/** The words of `parakeet-cli`'s output, without the timestamps it puts before them. */
export function parakeetText(output: string): string {
  return output
    .split('\n')
    .map((line) => line.replace(/^\s*\[[^\]]*\]\s*/u, '').trim())
    .filter((line) => line !== '')
    .join(' ')
    .replaceAll(/\s+/gu, ' ')
}
