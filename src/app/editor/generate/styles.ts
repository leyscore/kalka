import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'

/** One look an image can have, as the guides of the image models advise to describe it. */
interface StyleBase {
  /** Said first: a model settles on the medium before it reads the scene. */
  medium: string
  /** What the writer of the prompt decides, with the choices that suit the look. */
  brief: string
  /** The usual choices, for words sent as the person typed them. */
  look: string
}

/**
 * Camera, lens and film are cues of a look to these models, not optics. Everything is said as
 * what to show: several of them ignore what is asked to be left out.
 */
const STYLES = {
  lifestyle: {
    medium: 'A real candid lifestyle photograph',
    brief:
      'Someone caught in the middle of an ordinary gesture, in a place that is lived in. Say who, what their hands and eyes are on, and two or three worn, true objects around them. Medium or wide shot at eye level on a 35mm or 50mm lens at f/2 to f/2.8. One natural source with its direction and hour, such as morning sun through a side window. Natural skin with visible pores, creased cloth, true colors, slightly off-center framing.',
    look: 'a candid moment at eye level, 35mm lens at f/2.8, soft natural light from one side, natural skin and fabric texture, true-to-life colors, slightly off-center framing.'
  },
  portrait: {
    medium: 'A real portrait photograph',
    brief:
      'One person: age, features, hair, clothing with its fabric, expression, and where they look. Head and shoulders or waist up on an 85mm lens at f/1.8 to f/2.8, focus on the eyes. Name the light and its side: a large softbox at 45 degrees, window light with a gentle falloff, or open shade. A simple backdrop with its color, far enough to blur. Real skin with pores and fine lines, and a catchlight in the eyes.',
    look: 'waist up, 85mm lens at f/2, sharp focus on the eyes, large soft key light at 45 degrees with a gentle falloff, simple softly blurred backdrop, real skin texture.'
  },
  product: {
    medium: 'A high-resolution studio product photograph',
    brief:
      'One product as the hero: its form, materials and finish, and the surface it rests on. Choose the angle that shows its best feature: three-quarter, straight on, or from above. 85mm or 100mm macro lens at f/8 so that all of it is sharp. Studio light by its setup and purpose, such as a large softbox from the upper left for a clean highlight and a white card opposite to open the shadow. A seamless backdrop in a color of the design, a soft contact shadow, generous margins.',
    look: 'the product alone as the hero, three-quarter angle, 100mm lens at f/8, large softbox from the upper left, soft contact shadow, seamless backdrop, crisp material detail, generous margins.'
  },
  food: {
    medium: 'A real editorial food photograph',
    brief:
      'One dish as the hero, with its ingredients, textures and one sign of freshness: steam, a drip, crumbs, a cut that shows the inside. The plate and the table by their materials. From above for a flat, laid-out dish, or at 45 degrees or lower for height, on a 50mm to 100mm lens at f/2.8 to f/4. Soft window light from behind or from the side so that textures shine. A few props that tell the place, in a short palette.',
    look: 'one dish as the hero at 45 degrees, 90mm lens at f/3.5, soft window light from behind and to the side, glistening fresh texture, natural plate and table materials, a few simple props.'
  },
  interior: {
    medium: 'A real architectural photograph',
    brief:
      'The room or building with its volumes, materials and one focal piece. A 24mm lens at f/8 to f/11 on a tripod at chest height, verticals straight, either one-point perspective facing a wall or a corner view with depth. The hour and the way daylight enters, with the lamps that balance it, and the sky or view outside. Signs of use in the right places. For a building, blue hour or low side sun that draws the relief.',
    look: '24mm lens at f/8 from chest height, straight verticals, balanced one-point perspective, soft daylight entering from one side, precise natural materials, everything in focus.'
  },
  landscape: {
    medium: 'A real landscape photograph',
    brief:
      'One place with its region, season and weather, built in planes: something close, a middle ground, a far horizon. A 16mm to 24mm lens at f/11 for scale, or a 200mm lens that stacks distant ridges. The hour, where the sun stands, and what the air holds: mist, dust, rain, clear cold. A small person, road or cabin when scale matters. Colors as they are at that hour.',
    look: 'a clear foreground, middle ground and horizon, 24mm lens at f/11, low sun from the side at golden hour, light mist in the distance, natural colors, sharp from front to back.'
  },
  cinematic: {
    medium: 'A cinematic film still',
    brief:
      'One moment of a story: who, where, and what is about to happen. A named shot, such as a wide establishing shot, a low angle or an over-the-shoulder close-up, on a 35mm or 40mm anamorphic lens with a shallow depth of field. Light from sources seen in the scene, a key and a contrasting rim, haze or rain that catches it. A graded palette of two named colors, and fine film grain. Say the scale, the air and the colors rather than the word epic.',
    look: 'a widescreen film frame, 40mm anamorphic lens, shallow depth of field, light from sources within the scene with a contrasting rim light, light haze, a graded palette of two colors, fine film grain.'
  },
  film: {
    medium: 'A real photograph shot on 35mm film',
    brief:
      'An unposed moment with the look of a given time. Name the film for its palette: Kodak Portra 400 for warm skin and soft pastels, Kodak Gold 200 for golden daylight, CineStill 800T for night with red halos around lamps, Ilford HP5 for black and white. A 35mm or 50mm lens at eye level, daylight or direct flash. Visible grain, soft highlights, slight color shift, casual framing.',
    look: 'shot on Kodak Portra 400 with a 50mm lens, natural grain, soft highlights, gentle warm colors, casual unposed framing.'
  },
  render: {
    medium: 'A polished 3D render',
    brief:
      'One object or a small group of simple, rounded forms, each with its material: matte clay, soft-touch plastic, frosted glass, brushed metal, vinyl. Three-quarter or isometric view with a long lens so that the forms stay regular. Studio lighting as in a render engine: a large soft key, a fill, a rim that outlines the edges, soft global illumination and ambient occlusion. A seamless backdrop, and a palette of three colors taken from the design.',
    look: 'simple rounded forms in matte and frosted materials, three-quarter view, large soft key light with a gentle rim, soft global illumination and contact shadows, seamless backdrop, a palette of three colors.'
  },
  flat: {
    medium: 'A flat vector-style illustration',
    brief:
      'One clear idea told by a few large, simple shapes. Say how lines behave, none or one constant weight, and how fills are made: solid, with at most two tones for a shadow. A palette of three to five named colors taken from the design. Figures with simple proportions and clear silhouettes, an even view from the front or isometric, and wide empty areas in a plain color.',
    look: 'large simple geometric shapes, solid fills with two tones at most, clean silhouettes, a palette of four colors, wide plain areas.'
  },
  drawn: {
    medium: 'A hand-made illustration on paper',
    brief:
      'Choose the tool and say what it leaves on the paper: loose watercolor washes with blooms and white paper showing through, ink lines of varying weight, grainy colored pencil, gouache in opaque strokes, or a linocut with carved marks. The paper and its grain. What is finished and what fades out at the edges. A muted palette of a few named pigments, and the feeling of a given use, such as a picture book or a field notebook.',
    look: 'loose watercolor washes with ink lines of varying weight, visible paper grain, a muted palette, edges that fade into the paper.'
  },
  background: {
    medium: 'A minimalist abstract background',
    brief:
      'A calm image to set words on. One material or phenomenon: a soft gradient mesh, folded paper, silk, ripples, light through ribbed glass, fine sand. Two or three close colors taken from the design, and where each one sits. Light from one side, low contrast, a slow change from one side to the other. Say which part holds the detail and which large part stays smooth and empty for the text.',
    look: 'one soft material in two or three close colors, low contrast, gentle light from one side, detail gathered in one corner and the rest smooth and empty.'
  }
} satisfies Record<string, StyleBase>

export type ImageStyle = keyof typeof STYLES
/** Left to Kalka when it writes the prompt, and to the words when the person does. */
export type StyleChoice = ImageStyle | 'auto'

const isStyle = (id: string): id is ImageStyle => Object.hasOwn(STYLES, id)

const remembered = useLocalStorage<string>('kalka:generate-image:style', 'auto')

export const chosenStyle = computed<StyleChoice, string>({
  get: () => (isStyle(remembered.value) ? remembered.value : 'auto'),
  set: (style) => (remembered.value = style)
})

const baseOf = ({ medium, brief }: StyleBase) => `${medium}. ${brief}`

/** What the writer of a prompt is told of the style, or of all of them to pick from. */
export function styleInstructions(style: StyleChoice): string {
  if (style !== 'auto') return `The style is chosen. Work from this base:\n${baseOf(STYLES[style])}`
  const bases = Object.values(STYLES).map((base) => `- ${baseOf(base)}`)
  return `Pick the one base below that suits best, and work from it alone:\n${bases.join('\n')}`
}

/** The person's own words with the usual choices of a style, which never override them. */
export function inStyle(style: StyleChoice, prompt: string): string {
  if (style === 'auto') return prompt
  const { medium, look } = STYLES[style]
  return `${medium}. ${prompt}\n\nWhere this leaves it open: ${look}`
}
