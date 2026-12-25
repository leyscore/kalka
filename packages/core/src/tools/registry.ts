import * as motion from '#core/tools/motion'

import * as analyze from './analyze'
import * as calc from './calc'
import * as codegen from './codegen'
import * as comments from './comments'
import * as create from './create'
import * as describe from './describe'
import * as html from './html'
import * as launch from './launch'
import * as modify from './modify'
import * as presence from './presence'
import * as project from './project'
import * as prototype from './prototype'
import * as read from './read'
import * as references from './references'
import type { ToolDef } from './schema'
import * as screenArrows from './screen-arrows'
import * as photos from './stock-photo'
import * as structure from './structure'
import * as variables from './variables'
import * as vector from './vector'

/**
 * The tools offered in every chat. They cover nearly all of a design session, so the rest stay out
 * of the prompt until someone turns them on.
 */
export const CORE_TOOLS: ToolDef[] = [
  // Read
  read.getSelection,
  read.getNode,
  read.findNodes,
  read.getJSX,
  html.getHTML,
  html.getScreenshot,
  html.getComputedStyles,
  // Create
  create.render,
  html.writeHTML,
  html.editHTML,
  // Modify
  modify.updateNode,
  html.updateStyles,
  html.setHTMLElement,
  html.getCSSClasses,
  html.updateCSSClass,
  html.editCSSClass,
  html.addBreakpoint,
  screenArrows.linkScreens,
  modify.setLayout,
  modify.setLayoutChild,
  modify.setRadius,
  modify.setFill,
  modify.setStroke,
  modify.setText,
  modify.setTextProperties,
  // Structure
  structure.deleteNode,
  structure.reparentNode,
  structure.nodeResize,
  structure.batchUpdate,
  // Stock photos
  photos.stockPhoto,
  // Fonts
  read.searchFonts,
  read.addFont,
  // Inspect & utility
  describe.describe,
  analyze.diffChanges,
  analyze.diffCreate,
  read.diffJSX,
  analyze.diffVisual,
  calc.calc,
  analyze.evalCode,
  vector.viewportZoomToFit,
  // Presence
  presence.finishWorkingOnNodes,
  presence.setStatus,
  presence.planSections,
  presence.getDesignGuide,
  presence.readStyle,
  references.findReferences,
  presence.askUser,
  // Comments
  comments.getComments,
  comments.replyToComment,
  comments.resolveComment,
  comments.getFrameReviews,
  comments.setFrameReview,
  // Project memory
  project.getProjectMemory,
  project.updateProjectMemory
]

/** Everything else, for callers that can afford the whole list. */
export const EXTENDED_TOOLS: ToolDef[] = [
  // Read (advanced)
  read.getPageTree,
  read.getMetadata,
  read.searchDesignSystem,
  read.getCurrentPage,
  read.listPages,
  read.selectNodes,
  read.queryNodes,
  read.getComponents,
  read.listLibraries,
  read.searchLibraryComponents,
  read.insertLibraryComponent,
  read.switchPage,
  read.pageBounds,
  read.getFontStatus,
  read.listFonts,
  read.listAvailableFonts,
  // Create (advanced)
  create.createShape,
  create.searchIconsTool,
  create.insertIcon,
  create.fetchIconsTool,
  create.combineAsVariants,
  create.createComponent,
  create.createInstance,
  create.exposeInstanceSwap,
  create.createSlot,
  create.getBehaviour,
  create.setBehaviour,
  create.createPage,
  create.createVector,
  create.createSlice,
  create.importSVG,
  // Modify (advanced)
  modify.setEffects,
  modify.setOpacity,
  modify.setFont,
  modify.setVisible,
  modify.setConstraints,
  modify.setRotation,
  modify.setMinMax,
  modify.setFontRange,
  modify.setTextResize,
  modify.setBlend,
  modify.setLocked,
  modify.setStrokeAlign,
  modify.setStrokeDraw,
  modify.setImageFill,
  // Prototype
  prototype.getInteractions,
  prototype.setInteractions,
  prototype.setPrototypeFlows,
  screenArrows.getScreenLinks,
  motion.getAnimations,
  motion.animateLayers,
  // Launch
  launch.getLaunchDetails,
  launch.setLaunchDetails,
  // Structure (advanced)
  structure.cloneNode,
  structure.nodeMove,
  structure.renameNode,
  structure.groupNodes,
  structure.ungroupNode,
  structure.flattenNodes,
  structure.nodeToComponent,
  structure.nodeBounds,
  structure.nodeAncestors,
  structure.nodeChildren,
  structure.nodeTree,
  structure.nodeBindings,
  structure.nodeReplaceWith,
  structure.arrangeNodes,
  // Variables
  variables.getVariableDefs,
  variables.listVariables,
  variables.listCollections,
  variables.getVariable,
  variables.findVariables,
  variables.createVariable,
  variables.setVariable,
  variables.deleteVariable,
  variables.bindVariable,
  variables.unbindVariable,
  variables.getCollection,
  variables.createCollection,
  variables.deleteCollection,
  // Vector & export
  vector.booleanUnion,
  vector.booleanSubtract,
  vector.booleanIntersect,
  vector.booleanExclude,
  vector.pathGet,
  vector.pathSet,
  vector.pathScale,
  vector.pathFlip,
  vector.pathMove,
  vector.viewportGet,
  vector.viewportSet,
  vector.exportSVG,
  vector.exportPDF,
  vector.exportImage,
  // Analyze & diff
  analyze.analyzeColors,
  analyze.analyzeTypography,
  analyze.lint,
  analyze.lintFix,
  analyze.analyzeSpacing,
  analyze.analyzeClusters,
  analyze.analyzeOverlaps,
  analyze.diffShow,
  analyze.diffApply,
  // Figma Plugin API scripts, as Figma's MCP server takes them
  analyze.useFigma,
  // Codegen
  codegen.designToTokens,
  codegen.importDesignTokens,
  codegen.designToComponentMap,
  // Design review, for an agent asked to review
  comments.addReviewNote,
  comments.finishReview
]

export const ALL_TOOLS: ToolDef[] = CORE_TOOLS.concat(EXTENDED_TOOLS)
