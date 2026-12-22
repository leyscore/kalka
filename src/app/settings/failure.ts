/** What went wrong, as whoever failed put it. Never for a credential store, whose words may leak. */
export function failureText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
