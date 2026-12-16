import { describe, expect, it } from 'bun:test'

import { draftFontFaces } from '@/app/ai/preview/fonts'

describe('draftFontFaces', () => {
  it('asks for Regular and Bold of each named family, plus the weights the CSS uses', () => {
    const css = `.page{font-family:Fraunces,serif}
      .nav{font-family: "Inter", sans-serif; font-weight: 500}
      h1{font-weight:bold}`
    expect(draftFontFaces(css)).toEqual([
      { family: 'Fraunces', style: 'Regular' },
      { family: 'Fraunces', style: 'Bold' },
      { family: 'Fraunces', style: 'Medium' },
      { family: 'Inter', style: 'Regular' },
      { family: 'Inter', style: 'Bold' },
      { family: 'Inter', style: 'Medium' }
    ])
  })

  it('skips a declaration the stream has not finished', () => {
    expect(draftFontFaces("p{font-family:'Space Grotesk'; color:red}\nh2{font-family:Lo")).toEqual([
      { family: 'Space Grotesk', style: 'Regular' },
      { family: 'Space Grotesk', style: 'Bold' }
    ])
  })

  it('loads nothing for generic families, system stacks and variables', () => {
    expect(
      draftFontFaces(
        'a{font-family:system-ui,sans-serif}b{font-family:var(--font)}i{font-family:ui-serif}'
      )
    ).toEqual([])
  })
})
