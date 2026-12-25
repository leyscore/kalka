import { params } from '@nanostores/i18n'

export const media = {
  vectorization: 'Image vectorization',
  vectorizationDescription:
    'Recraft, fal.ai or Quiver turns an image layer into vectors you can edit. They may charge for it.',
  vectorizeProvider: 'Vectorization service',
  svgGeneration: 'SVG generation',
  svgGenerationDescription:
    'A model draws an SVG from your words, as layers you can edit. The service bills your own key.',
  model: 'Drawing model',
  generateSVG: 'Generate SVG',
  prompt: 'What to draw',
  svgPromptExample: 'A paper boat on calm water, flat colors, no outline',
  generate: 'Generate',
  svgPrice: params('{provider} bills about {price} a drawing.'),
  modelNeedsKey: params('This model needs your {provider} API key.'),
  addKey: 'Add a key',
  modelFinest: 'The finest detail. Can take a few minutes.',
  svgModelBalanced: 'Icons and illustrations, at a lower price.',
  svgModelFlat: 'Flat illustrations and icons.',
  svgModelRich: 'More detail than V4.1 Vector.',
  svgModelLogo: 'Logos and lettering.',
  imageGeneration: 'Image generation',
  imageGenerationDescription:
    'A model makes an image from your words. The service bills your own key.',
  generateImage: 'Generate image',
  imagePromptExample: 'A paper boat on calm water at sunrise, soft light, film photo',
  imagePrice: params('{provider} bills about {price} an image.'),
  imageShape: 'Shape',
  imageSquare: 'Square 1:1',
  imageLandscape: 'Landscape 4:3',
  imagePortrait: 'Portrait 3:4',
  imageWide: 'Wide 16:9',
  imageTall: 'Tall 9:16',
  imageModelVersatile: 'Photos, illustrations and text in the image.',
  imageModelText: 'Posters and layouts with a lot of text.',
  imageModelStyle: 'Illustrations and photos with a designed look.',
  imageModelDraft: 'Quick drafts at a low price.',
  imageModelInstant: 'Drafts in about a second, for less than a cent.',
  agentReferences: 'Pictures in agent questions',
  agentReferencesDescription:
    'When Kalka AI asks about the look of a design, it shows photos from the service above so you pick by eye. Needs a Pexels or Unsplash key.'
} as const
