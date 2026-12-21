import { lockNodeWrites } from '@kalka/scene-graph'

/**
 * Test preload: layers are locked, so a test fails where code writes a layer field or changes
 * an array inside a layer without going through the graph (`updateNode`, `setNodeFieldsRaw`).
 * The graph of scene nodes is moving to storage outside JavaScript, where such a write would be
 * lost; see `packages/scene-graph/src/node-lock.ts`.
 */
lockNodeWrites()
