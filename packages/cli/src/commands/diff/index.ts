import { defineCommand } from 'citty'

import apply from './apply'
import files from './files'
import { create, jsx, show } from './layers'
import visual from './visual'

export default defineCommand({
  meta: { description: 'Compare nodes and documents, and apply property patches' },
  subCommands: { create, jsx, show, apply, visual, files }
})
