// Everything here also runs in a browser: what needs a CSS runtime is exported elsewhere.
export {
  sceneGraphToDesignDocument,
  layerProjection,
  sceneNodeToDesignDocument,
  type EngineDrawing,
  type ProjectionOptions,
  type SceneGraphToDesignOptions,
  type VectorElementRenderer
} from './projection'
export type { HairlineScale } from './hairlines'
export { canTakeHTMLTag, defaultTagForNode, imageSourceURL, tagForNode } from './tags'
export { exportHTMLBundle } from './bundle'
export { drawnPages } from './page/standalone'
export {
  siteProject,
  readPageAbout,
  type PageAbout,
  type SiteAbout,
  type SitePageSource,
  type SiteProject,
  type SiteSource
} from './project'
export { astroProject } from './project/astro'
export { reactProject } from './project/react'
export { shopifyTheme } from './project/shopify'
export { paintLayers } from './paint-layers'
export {
  canBe,
  ControlClasses,
  CONTROLS_CSS,
  controlsAround,
  controlsScript,
  liveScreen,
  onValue,
  overlayElement,
  TOUCHES,
  withOpeners,
  type ArtboardDrawings,
  type DrawnState,
  type OverlayOpener,
  type StateDrawing
} from './live'
export { wordpressTheme } from './project/wordpress'
export { encodedImageDataURL, imageDataURL, mediaURL } from './data-url'
export { answerColorScheme, colorSchemeCSS, type ColorScheme } from '../runtime/color-scheme'
export { offlineCSS, takeOffline } from '../runtime/offline'
export { SOURCE_ID_ATTR } from './tidy/attributes'
export { FontFaceRequests } from './page/fonts'
export { escapeAttribute } from './markup-text'
export { hideOpened, isElementOpen, openElement } from '../runtime/open'
export { EMBED_TAGS, embedSheet, heldTag, isLoadingAttribute } from '../runtime/embeds'
export { isSafeAttribute, UNSAFE_OR_HIDDEN_TAGS } from '../runtime/sanitize'
export {
  replaceDataImages,
  replaceHTMLDataImages,
  rewriteHTMLImageSources,
  type DataImageReplacer
} from './images'
export { HTML_DRAFT_DEFAULTS_CSS, HTML_TAG_RESET_CSS } from './tag-reset'
export {
  ARTBOARD_CSP,
  ARTBOARD_CSS,
  ARTBOARD_SANDBOX,
  LAYER_ID_ATTR,
  artboardAttributes,
  artboardMarkup,
  artboardSrcdoc,
  elementAttributes,
  styleText
} from './canvas/markup'
export { measureLayerBoxes, type MeasuredGeometry } from './canvas/measure'
export {
  CLIP_CSS,
  createWrittenPages,
  FRAME_CSS,
  giveRoom,
  layersByElement,
  measureTextsBesideElements,
  STILL_CSS,
  textsInside,
  UNTRANSFORMED_CSS,
  writtenPageSize
} from './canvas/written'
export {
  createDocumentLayout,
  createPageLayout,
  type PageArtboard,
  type PageFontFace,
  type PageLayoutRequest,
  type PageLayoutResult
} from './canvas/page'
export { isResponsiveRoot, withResponsiveStyles, type ArtboardProjector } from './responsive'
export {
  classRuleStyle,
  cssClassDeclarations,
  cssClassStylesheet,
  inlineStyleOverClasses,
  withClassRules
} from './classes'
export {
  designDocumentToTailwindJSX,
  sceneNodesToTailwindJSX,
  sceneNodesToTailwindJSXWithLayers
} from './tailwind-jsx'
export { writtenLayerDocument, type WrittenLayerOptions } from './utilities/layer'
export {
  ALL_ANIMATION_KEYFRAMES_CSS,
  animationEasing,
  animationKeyframesCSS,
  animationPresetKeyframes,
  animationSettings,
  CASCADE_STEP_MS,
  defaultLayerAnimation,
  hasCustomAnimation,
  LAYER_ANIMATION_PRESETS,
  layerAnimationOf,
  layerAnimationReplay,
  layerAnimationStyles,
  SLIDE_DIRECTIONS,
  type AnimationKeyframe,
  type AnimationReplayTiming,
  type LayerAnimation,
  type LayerAnimationPreset,
  type SlideDirection
} from './animations'
export { MOTION_EASINGS, type MotionEasing } from './motion/easing'
export {
  layerEffects,
  layerKeyframesCSS,
  layerMotionOf,
  layerMotionSpan,
  layerMotionStyles,
  motionOfPreset,
  type LayerEffect
} from './motion/layer'
export {
  MOTION_PROPERTIES,
  motionRest,
  motionTrackEffect,
  motionValueAt,
  orderedKeys,
  type MotionKey,
  type MotionProperty,
  type MotionTrack
} from './motion/track'
export {
  HOVER_EFFECTS,
  layerInteractionClasses,
  layerInteractionOf,
  PRESS_EFFECTS,
  type HoverEffect,
  type LayerInteraction,
  type PressEffect
} from './interactions'
export { serializeHTML, serializeNode } from './html'
export { characterStyleToCSS, LIST_INDENT, textRunChildren } from './text-runs'
export * from '../tokens'
export * from '../behaviours'
export type { ExportHTMLBundle, ExportHTMLBundleOptions, ExportHTMLFile } from './bundle'
export type { WebFontFaceAsset, WebFontFaceRequest, WebFontFaceResolver } from './page/fonts'
export type { DesignDocument, DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
