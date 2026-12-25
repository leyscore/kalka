import { command, item, SEPARATOR, type AppMenuGroupSchema } from '@/app/shell/menu/item'

/** The Object menu: grouping, transforming, combining and stacking the selected layers, and components. */
export const OBJECT_MENU: AppMenuGroupSchema = {
  label: 'Object',
  paletteIcon: 'layers',
  items: [
    command('selection.group', 'Group Selection'),
    command('selection.frameSelection', 'Frame Selection'),
    command('selection.ungroup', 'Ungroup Selection'),
    command('selection.removeFrame', 'Remove Frame'),
    command('selection.resizeToFit', 'Resize to Fit'),
    SEPARATOR,
    item('insert-icon', 'Insert Icon…', {
      message: 'insertIcon',
      palette: { keywords: ['iconify', 'symbol', 'glyph', 'lucide'] }
    }),
    item('generate-image', 'Generate Image…', {
      message: 'generateImage',
      palette: { keywords: ['ai', 'photo', 'picture', 'illustration', 'recraft', 'banana', 'gpt'] }
    }),
    item('generate-svg', 'Generate SVG…', {
      message: 'generateSVG',
      palette: { keywords: ['ai', 'draw', 'illustration', 'logo', 'vector', 'quiver', 'recraft'] }
    }),
    SEPARATOR,
    command('selection.toggleMask', 'Use as Mask'),
    command('selection.toggleVisibility', 'Show/Hide'),
    command('selection.toggleLock', 'Lock/Unlock'),
    command('selection.hideOtherLayers', 'Hide Other Layers'),
    item('collapse-layers', 'Collapse Layers', { message: 'collapseLayers', shortcut: 'ALT+L' }),
    SEPARATOR,
    command('selection.flipHorizontal', 'Flip Horizontal'),
    command('selection.flipVertical', 'Flip Vertical'),
    command('selection.rotate180', 'Rotate 180°'),
    command('selection.rotateLeft', 'Rotate 90° Left'),
    command('selection.rotateRight', 'Rotate 90° Right'),
    SEPARATOR,
    command('selection.swapFillAndStroke', 'Swap Fill and Stroke'),
    command('selection.removeFill', 'Remove Fill'),
    command('selection.removeStroke', 'Remove Stroke'),
    SEPARATOR,
    command('selection.booleanUnion', 'Union selection'),
    command('selection.booleanSubtract', 'Subtract selection'),
    command('selection.booleanIntersect', 'Intersect selection'),
    command('selection.booleanExclude', 'Exclude selection'),
    command('selection.flatten', 'Flatten'),
    command('selection.outlineText', 'Outline text'),
    command('selection.outlineStroke', 'Outline stroke'),
    item('rasterize-selection', 'Rasterize Selection', { message: 'rasterizeSelection' }),
    item('set-thumbnail', 'Set as Thumbnail', { message: 'setAsThumbnail' }),
    SEPARATOR,
    command('selection.createComponent', 'Create Component'),
    command('selection.createMultipleComponents', 'Create Multiple Components'),
    command('selection.createComponentSet', 'Create Component Set'),
    command('selection.createInstance', 'Create Instance'),
    command('selection.createSlot', 'Create Slot'),
    command('selection.goToMainComponent', 'Go to Main Component'),
    command('selection.resetAllChanges', 'Reset All Changes'),
    command('selection.pushChangesToMainComponent', 'Push Changes to Main Component'),
    command('selection.restoreMainComponent', 'Restore Main Component'),
    command('selection.detachInstance', 'Detach Instance'),
    command('selection.detachIcon', 'Detach Icon'),
    SEPARATOR,
    command('selection.moveToPage', 'Move to Page', { message: 'moveToPage', target: 'browser' }),
    command('selection.bringForward', 'Bring Forward'),
    command('selection.bringToFront', 'Bring to Front'),
    command('selection.sendBackward', 'Send Backward'),
    command('selection.sendToBack', 'Send to Back')
  ]
}
