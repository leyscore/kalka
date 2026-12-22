import type { useComponentPropertyAuthoring } from '@kalka/vue'

/** An instance inside a main component, and whether its properties show on the outer instances. */
export type NestedInstance = ReturnType<
  typeof useComponentPropertyAuthoring
>['nestedInstances']['value'][number]
