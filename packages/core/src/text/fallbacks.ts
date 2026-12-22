type CJKScript = 'cjk-sc' | 'cjk-tc' | 'cjk-jp' | 'cjk-kr'

/** The writing systems text falls back to other fonts for; `cjk` is any of its four. */
export type FontFallbackScript = 'cjk' | CJKScript | 'arabic' | 'symbols'

/**
 * Arrows, technical and geometric symbols, dingbats and box drawing, which text fonts often
 * lack. Figma draws them in Noto Sans Symbols 2 (a ◆ at 1.109 em, a ✕ at 0.864 em), so Kalka falls
 * back to it as well. Emoji are drawn as emoji, not here.
 */
export const SYMBOL_CHAR_RE = /[\u2190-\u21ff\u2300-\u23ff\u2500-\u27bf\u27f0-\u297f\u2b00-\u2bff]/u

const TRADITIONAL_CHINESE = new Set(['hant', 'tw', 'hk', 'mo'])

/** The script Han characters are drawn in for a language such as `zh-Hant` or `ja_JP`. */
export function cjkFallbackScriptForLanguage(
  language: string | null | undefined
): CJKScript | null {
  const [primary, ...subtags] = (language ?? '').toLowerCase().split(/[-_]/)
  if (primary === 'ja') return 'cjk-jp'
  if (primary === 'ko') return 'cjk-kr'
  if (primary !== 'zh') return null
  return subtags.some((subtag) => TRADITIONAL_CHINESE.has(subtag)) ? 'cjk-tc' : 'cjk-sc'
}

type System = 'mac' | 'windows' | 'linux'

/** The families that draw a script: those a system comes with, and those to download. */
type ScriptFamilies = Record<System | 'online', readonly string[]>

const onEverySystem = (installed: string[], online: string[]): ScriptFamilies => ({
  mac: installed,
  windows: installed,
  linux: installed,
  online
})

/** The best family of each script first, then ones that draw its characters another way. */
const FAMILIES: Record<FontFallbackScript, ScriptFamilies> = {
  cjk: {
    mac: [
      'PingFang SC',
      'PingFang TC',
      'Hiragino Sans',
      'Apple SD Gothic Neo',
      'Heiti SC',
      'Heiti TC'
    ],
    windows: [
      'Microsoft YaHei',
      'Microsoft YaHei UI',
      'Microsoft JhengHei',
      'Yu Gothic',
      'Malgun Gothic',
      'SimHei',
      'SimSun'
    ],
    linux: [
      'Noto Sans CJK SC',
      'Noto Sans CJK TC',
      'Noto Sans CJK JP',
      'Noto Sans CJK KR',
      'WenQuanYi Micro Hei',
      'Droid Sans Fallback'
    ],
    online: ['Noto Sans SC', 'Noto Sans TC', 'Noto Sans JP', 'Noto Sans KR']
  },
  'cjk-sc': {
    mac: ['PingFang SC', 'Heiti SC', 'PingFang TC', 'Hiragino Sans'],
    windows: ['Microsoft YaHei', 'Microsoft YaHei UI', 'SimHei', 'SimSun'],
    linux: ['Noto Sans CJK SC', 'WenQuanYi Micro Hei', 'Droid Sans Fallback'],
    online: ['Noto Sans SC']
  },
  'cjk-tc': {
    mac: ['PingFang TC', 'Heiti TC', 'PingFang SC', 'Hiragino Sans'],
    windows: ['Microsoft JhengHei', 'Microsoft YaHei', 'Microsoft YaHei UI', 'SimSun'],
    linux: ['Noto Sans CJK TC', 'Noto Sans CJK SC', 'Droid Sans Fallback'],
    online: ['Noto Sans TC', 'Noto Sans SC']
  },
  'cjk-jp': {
    mac: ['Hiragino Sans', 'PingFang SC', 'PingFang TC'],
    windows: ['Yu Gothic', 'Microsoft YaHei', 'Microsoft JhengHei'],
    linux: ['Noto Sans CJK JP', 'Noto Sans CJK SC', 'Droid Sans Fallback'],
    online: ['Noto Sans JP', 'Noto Sans SC']
  },
  'cjk-kr': {
    mac: ['Apple SD Gothic Neo', 'PingFang SC', 'Hiragino Sans'],
    windows: ['Malgun Gothic', 'Microsoft YaHei', 'Yu Gothic'],
    linux: ['Noto Sans CJK KR', 'Noto Sans CJK SC', 'Droid Sans Fallback'],
    online: ['Noto Sans KR', 'Noto Sans SC']
  },
  arabic: onEverySystem(
    ['Noto Naskh Arabic', 'Noto Sans Arabic', 'Geeza Pro', 'Arial', 'Tahoma', 'Amiri'],
    ['Noto Naskh Arabic', 'Noto Sans Arabic']
  ),
  symbols: onEverySystem(['Noto Sans Symbols 2'], ['Noto Sans Symbols 2'])
}

function systemOf(userAgent = ''): System {
  if (userAgent.includes('Mac')) return 'mac'
  return userAgent.includes('Windows') ? 'windows' : 'linux'
}

/** The families to try for a script, installed ones and then downloads, by the user agent. */
export function fontFallbackEntry(script: FontFallbackScript, userAgent?: string) {
  const families = FAMILIES[script]
  return { localFamilies: families[systemOf(userAgent)], remoteFamilies: families.online }
}
