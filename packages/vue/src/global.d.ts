declare module '*?raw' {
  const content: string
  export default content
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue'

  // With `Record<string, unknown>` in place of `object`, Storybook can no longer infer a story's
  // args.
  const component: DefineComponent<object, object, unknown>
  export default component
}
