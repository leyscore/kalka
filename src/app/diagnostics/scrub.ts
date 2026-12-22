export const REDACTED = '[redacted]'

type Rule = [pattern: RegExp, by: string | ((match: string) => string)]

/** It ends where text can go on: at a blank, a quote or a closing bracket. */
const ADDRESS = /\b(?:https?|tauri|file):\/\/[^\s'")]+/g

/** Keys, tokens and document names travel in an address after its path. */
const ADDRESS_RULES: Rule[] = [
  [ADDRESS, (address) => address.split(/[?#]/, 1)[0]],
  // The same on a bare path, such as `/Designs/app.fig?token=…`. What follows the `?` has to be
  // `name=`, as `a.b?.c` is code.
  [/(?<=[/.][^\s?#'")]*)\?[\w.~%-]+=[^\s'")]*/g, ''],
  [/(?<=\/\/)[^/\s:@]+:[^/\s@]+@/g, `${REDACTED}@`]
]

const pemEdge = (edge: 'BEGIN' | 'END') =>
  `-----${edge}[ A-Z\\d_-]{0,100}PRIVATE KEY(?: BLOCK)?-----`

/** `name=value`, for names that hold a secret; the value may be quoted. */
function assignment(names: string, sign: string): RegExp {
  return new RegExp(`(\\b(?:${names})\\s*${sign}\\s*)["']?[^\\s&,"']+["']?`, 'gi')
}

const SECRET_NAMES = [
  'api[_-]?key',
  '(?:access|refresh)[_-]?token',
  '(?:client[_-]?)?secret',
  'passw(?:or)?d'
].join('|')

/** A folder or file name that looks like a key: endless, or long and mixing letters and digits. */
function looksLikeKey(name: string): boolean {
  const mixed = [/\d/, /[a-z]/, /[A-Z]/].every((kind) => kind.test(name))
  return name.length >= (mixed ? 16 : 40)
}

/** A long run of characters is a key or encoded content, unless it is a path, as in a stack. */
function withoutKeys(run: string): string {
  const names = run.split('/')
  if (names.length === 1) return REDACTED
  return names.map((name) => (looksLikeKey(name) ? REDACTED : name)).join('/')
}

/**
 * Secrets by their looks, some after gitleaks (MIT, https://github.com/gitleaks/gitleaks). An AWS
 * key ID is too short to stand out as a long run, and dots cut a JWT, which can name its user,
 * into short ones.
 */
const SECRET_RULES: Rule[] = [
  [new RegExp(`${pemEdge('BEGIN')}[^]*?${pemEdge('END')}`, 'g'), REDACTED],
  [/\beyJ[\w-]{10,}(?:\.[\w-]{10,}){2}/g, REDACTED],
  [/\bA(?:3T[A-Z\d]|KIA|SIA|BIA|CCA)[A-Z2-7]{16}\b/g, REDACTED],
  [
    /(\bauthorization["']?\s*[:=]\s*["']?\s*(?:(?:basic|bearer|token)\b\s*)?)[^\s"',]+/gi,
    `$1${REDACTED}`
  ],
  [/(?<=\bbearer\s+)(?!\[redacted\])\S+/gi, REDACTED],
  [assignment(SECRET_NAMES, '[=:]'), `$1${REDACTED}`],
  // `Missing key: fills` speaks of code, so these two need an equals sign.
  [assignment('key|token', '='), `$1${REDACTED}`],
  // Services put what a key is for in front of it, as in `sk-proj-…` and `rk_live_…`.
  [/\b(?:[spr]k|key|token|secret)[-_][\w-]{8,}/gi, REDACTED],
  [/[\w+/-]{40,}={0,2}/g, withoutKeys]
]

/**
 * The name of a person's home folder. It may have spaces in it when the path goes on after it;
 * otherwise it ends at the first one, as the message may go on instead.
 */
function homeFolderIn(parents: string, slash: string): RegExp {
  return new RegExp(`(?<=${parents})(?:[\\w .-]{1,64}?(?=${slash})|[^${slash}\\s]+)`, 'g')
}

const PERSONAL_RULES: Rule[] = [
  // The last part of a domain is letters, which `vue@3.5.41` has none of.
  [/[\w.+-]+@(?:[\w-]+\.)+[A-Za-z]{2,}\b/g, REDACTED],
  [homeFolderIn('/(?:Users|home)/', '/'), '~'],
  [homeFolderIn('[A-Za-z]:\\\\Users\\\\', '\\\\'), '~']
]

/** Addresses first, or `user:pass@host` would be taken for an email and half of it stay. */
const RULES = [...ADDRESS_RULES, ...SECRET_RULES, ...PERSONAL_RULES]

/**
 * An error's message or stack without what could open an account or tell who someone is: what an
 * address carries, keys and tokens, emails, and the name in a home folder's path.
 */
export function scrubDiagnosticText(text: string): string {
  let clean = text
  for (const [pattern, by] of RULES) {
    clean = typeof by === 'string' ? clean.replace(pattern, by) : clean.replace(pattern, by)
  }
  return clean
}
