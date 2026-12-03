/** Which server and person the app is signed in as, or null when it is signed out. */
export interface SignedInAs {
  url: string
  userId: string
}

/**
 * Whether going from `previous` to `next` is a sign-in: an account where there was none, or
 * another server or person. The same account read again, as at startup, is not one.
 */
export function isSignIn(previous: SignedInAs | null, next: SignedInAs | null): boolean {
  if (!next) return false
  return !previous || previous.url !== next.url || previous.userId !== next.userId
}
