// What a compiler in development mode imports in place of `./runtime`. It passes where each tag is
// in its file as well, which a design has no use for.
export * from './runtime'
export { jsx as jsxDEV } from './runtime'
