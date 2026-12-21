import type { ComputedRef, Ref } from 'vue'

import type { Editor, EditorToolDef, Tool } from '@kalka/core/editor'

import { createContext } from '#vue/internal/create-context'

export interface ToolbarActions {
  /** Switches to a tool and closes any open flyout. */
  setTool: (tool: Tool) => void
  /** Opens the flyout of a tool's button, or closes it when it is the open one. */
  toggleFlyout: (tool: Tool) => void
  closeFlyout: () => void
}

export interface ToolbarContext extends ToolbarActions {
  editor: Editor
  tools: EditorToolDef[]
  activeTool: ComputedRef<Tool>
  /** The tool each button with a flyout last gave, which the button keeps showing. */
  flyoutSelections: ReadonlyMap<Tool, Tool>
  /** The button whose flyout is open. */
  expandedFlyout: Ref<Tool | null>
}

export const [useToolbar, provideToolbar] = createContext<ToolbarContext>('Toolbar')
