import { params } from '@nanostores/i18n'

export const media = {
  vectorization: 'Image vectorization',
  vectorizationDescription:
    'Recraft, fal.ai or Quiver turns an image layer into vectors you can edit. They may charge for it.',
  vectorizeProvider: 'Vectorization service',
  svgGeneration: 'SVG generation',
  svgGenerationDescription:
    'A model draws an SVG from your words, as layers you can edit. The service bills your own key.',
  svgModel: 'Drawing model',
  generateSVG: 'Generate SVG',
  svgPrompt: 'What to draw',
  svgPromptExample: 'A paper boat on calm water, flat colors, no outline',
  svgGenerate: 'Generate',
  svgPrice: params('{provider} bills about {price} a drawing.'),
  svgNeedsKey: params('This model needs your {provider} API key.'),
  svgAddKey: 'Add a key',
  svgModelFinest: 'The finest detail. Can take a few minutes.',
  svgModelBalanced: 'Icons and illustrations, at a lower price.',
  svgModelFlat: 'Flat illustrations and icons.',
  svgModelRich: 'More detail than V4.1 Vector.',
  svgModelLogo: 'Logos and lettering.',
  agentReferences: 'Pictures in agent questions',
  agentReferencesDescription:
    'When Kalka AI asks about the look of a design, it shows photos from the service above so you pick by eye. Needs a Pexels or Unsplash key.'
} as const
