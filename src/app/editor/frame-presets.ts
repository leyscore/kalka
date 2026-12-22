import type { Editor } from '@kalka/core/editor'

/** The groups that frame sizes are sorted in, each by the message that names it. */
type CategoryLabel =
  | 'framePresetCategoryPhone'
  | 'framePresetCategoryTablet'
  | 'framePresetCategoryDesktop'
  | 'framePresetCategoryPresentation'
  | 'framePresetCategoryWatch'
  | 'framePresetCategoryPaper'
  | 'framePresetCategorySocialMedia'
  | 'framePresetCategoryFigmaCommunity'
  | 'framePresetCategoryArchive'

/**
 * What the Frame tool draws. The name is Figma's, the same in every language, and it also tells one
 * preset from another.
 */
export type FramePreset = Parameters<Editor['createFrameFromPreset']>[0]

export interface FramePresetCategory {
  labelKey: CategoryLabel
  presets: readonly FramePreset[]
}

/** One size per line: its width × its height, then its name. */
function category(labelKey: CategoryLabel, sizes: string): FramePresetCategory {
  const presets = Array.from(sizes.matchAll(/(\d+) × (\d+) +(.+)/g), ([, width, height, name]) => ({
    name,
    width: Number(width),
    height: Number(height)
  }))
  return { labelKey, presets }
}

/** The sizes the Frame tool offers, the ones Figma has. */
export const FRAME_PRESET_CATEGORIES: readonly FramePresetCategory[] = [
  category(
    'framePresetCategoryPhone',
    `
     402 × 874   iPhone 17
     402 × 874   iPhone 16 & 17 Pro
     393 × 852   iPhone 16
     440 × 956   iPhone 16 & 17 Pro Max
     430 × 932   iPhone 16 Plus
     420 × 912   iPhone Air
     430 × 932   iPhone 14 & 15 Pro Max
     393 × 852   iPhone 14 & 15 Pro
     390 × 844   iPhone 13 & 14
     428 × 926   iPhone 14 Plus
     412 × 917   Android Compact
     700 × 840   Android Medium
    `
  ),
  category(
    'framePresetCategoryTablet',
    `
     744 × 1133  iPad mini 8.3
    1440 × 960   Surface Pro 8
     834 × 1194  iPad Pro 11"
    1024 × 1366  iPad Pro 12.9"
    1280 × 800   Android Expanded
    `
  ),
  category(
    'framePresetCategoryDesktop',
    `
    1280 × 832   MacBook Air
    1512 × 982   MacBook Pro 14"
    1728 × 1117  MacBook Pro 16"
    1440 × 1024  Desktop
    1440 × 1024  Wireframe
    1280 × 720   TV
    `
  ),
  category(
    'framePresetCategoryPresentation',
    `
    1920 × 1080  Slide 16:9
    1024 × 768   Slide 4:3
    `
  ),
  category(
    'framePresetCategoryWatch',
    `
     187 × 223   Apple Watch Series 10 42mm
     208 × 248   Apple Watch Series 10 46mm
     176 × 215   Apple Watch 41mm
     198 × 242   Apple Watch 45mm
     184 × 224   Apple Watch 44mm
     162 × 197   Apple Watch 40mm
    `
  ),
  category(
    'framePresetCategoryPaper',
    `
     595 × 842   A4
     420 × 595   A5
     297 × 420   A6
     612 × 792   Letter
     792 × 1224  Tabloid
    `
  ),
  category(
    'framePresetCategorySocialMedia',
    `
    1200 × 675   Twitter post
    1500 × 500   Twitter header
    1200 × 630   Facebook post
     820 × 312   Facebook cover
    1080 × 1350  Instagram post
    1080 × 1920  Instagram story
     400 × 300   Dribbble shot
     800 × 600   Dribbble shot HD
    1584 × 396   LinkedIn cover
    `
  ),
  category(
    'framePresetCategoryFigmaCommunity',
    `
     128 × 128   Plugin icon
    1680 × 240   Profile banner
    1920 × 1080  Plugin / file cover
    `
  ),
  category(
    'framePresetCategoryArchive',
    `
     375 × 812   iPhone 13 mini
     320 × 568   iPhone SE
     428 × 926   iPhone 13 Pro Max
     390 × 844   iPhone 13 / 13 Pro
     414 × 896   iPhone 11 Pro Max
     375 × 812   iPhone 11 Pro / X
     414 × 736   iPhone 8 Plus
     375 × 667   iPhone 8
     360 × 640   Android Small
     360 × 800   Android Large
     411 × 731   Google Pixel 2
     411 × 823   Google Pixel 2 XL
     768 × 1024  iPad mini 5
    1368 × 912   Surface Pro 4
    1152 × 700   MacBook
    1440 × 900   MacBook Pro
    1500 × 1000  Surface Book
     156 × 195   Apple Watch 42mm
     136 × 170   Apple Watch 38mm
    1280 × 720   iMac
     512 × 342   Macintosh 128k
    `
  )
]

const sizeOf = ({ width, height }: Omit<FramePreset, 'name'>) => `${width} × ${height}`

/** The first preset of each size, which a frame of that size is said to have. */
const PRESET_BY_SIZE = new Map(
  FRAME_PRESET_CATEGORIES.flatMap(({ presets }) => presets)
    .toReversed()
    .map((preset) => [sizeOf(preset), preset])
)

/** The preset sizes a frame can be given, each offered once. */
export const FRAME_SIZE_CATEGORIES: readonly FramePresetCategory[] = FRAME_PRESET_CATEGORIES.map(
  ({ labelKey, presets }) => ({
    labelKey,
    presets: presets.filter((preset) => presetOfSize(preset) === preset)
  })
).filter(({ presets }) => presets.length > 0)

/** The preset a frame of this size has, if any. */
export function presetOfSize(size: Omit<FramePreset, 'name'>): FramePreset | undefined {
  return PRESET_BY_SIZE.get(sizeOf(size))
}
