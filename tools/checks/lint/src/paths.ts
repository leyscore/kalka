export type PathTest = (path: string) => boolean

/** Files below any of these folders, wherever the repository is checked out. */
export const under =
  (...folders: string[]): PathTest =>
  (path) =>
    folders.some((folder) => path.includes(`/${folder}/`))

/** Exactly these files, given by their repository path. */
export const files =
  (...repositoryPaths: string[]): PathTest =>
  (path) =>
    repositoryPaths.some((file) => path.endsWith(`/${file}`))

export const matching =
  (pattern: RegExp): PathTest =>
  (path) =>
    pattern.test(path)

export const not =
  (test: PathTest): PathTest =>
  (path) =>
    !test(path)

export const both =
  (first: PathTest, second: PathTest): PathTest =>
  (path) =>
    first(path) && second(path)

export const either =
  (first: PathTest, second: PathTest): PathTest =>
  (path) =>
    first(path) || second(path)

export const isComponent: PathTest = (path) => path.endsWith('.vue')

/** Components of the app and the Vue SDK, by absolute or repository path. */
export const isShippedComponent = both(isComponent, matching(/(?:^|\/)src\//))

/** Where composables and app services live. */
export const isReactiveCode = under('src/app', 'packages/vue/src')

/** The `use.ts` or `create.ts` that wires a domain's composables together. */
export const isCompositionRoot = both(isReactiveCode, matching(/\/(?:create|use)\.ts$/))
