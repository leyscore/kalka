import type { SceneGraph } from '.'
import * as HitTest from './hit-test'
import * as Instances from './instances'
import { VariableMethods, type Asked } from './variables/methods'

/** The graph's methods that find layers at a point and that keep instances like their components. */
export abstract class LayerMethods extends VariableMethods {
  hitTest(this: SceneGraph, ...asked: Asked<typeof HitTest.hitTest>) {
    return HitTest.hitTest(this, ...asked)
  }

  hitTestDeep(this: SceneGraph, ...asked: Asked<typeof HitTest.hitTestDeep>) {
    return HitTest.hitTestDeep(this, ...asked)
  }

  hitTestSelectable(this: SceneGraph, ...asked: Asked<typeof HitTest.hitTestSelectable>) {
    return HitTest.hitTestSelectable(this, ...asked)
  }

  hitTestOpenContainer(this: SceneGraph, ...asked: Asked<typeof HitTest.hitTestOpenContainer>) {
    return HitTest.hitTestOpenContainer(this, ...asked)
  }

  isOpenContainer(this: SceneGraph, ...asked: Asked<typeof HitTest.isOpenContainer>) {
    return HitTest.isOpenContainer(this, ...asked)
  }

  isPointInNode(this: SceneGraph, ...asked: Asked<typeof HitTest.isPointInNode>) {
    return HitTest.isPointInNode(this, ...asked)
  }

  hitTestDropTarget(this: SceneGraph, ...asked: Asked<typeof HitTest.hitTestDropTarget>) {
    return HitTest.hitTestDropTarget(this, ...asked)
  }

  createInstance(this: SceneGraph, ...asked: Asked<typeof Instances.createInstance>) {
    return Instances.createInstance(this, ...asked)
  }

  getMainComponent(this: SceneGraph, ...asked: Asked<typeof Instances.getMainComponent>) {
    return Instances.getMainComponent(this, ...asked)
  }

  getInstances(this: SceneGraph, ...asked: Asked<typeof Instances.getInstances>) {
    return Instances.getInstances(this, ...asked)
  }

  populateInstanceChildren(
    this: SceneGraph,
    ...asked: Asked<typeof Instances.populateInstanceChildren>
  ) {
    Instances.populateInstanceChildren(this, ...asked)
  }

  swapInstanceComponent(this: SceneGraph, ...asked: Asked<typeof Instances.swapInstanceComponent>) {
    Instances.swapInstanceComponent(this, ...asked)
  }

  syncInstance(this: SceneGraph, ...asked: Asked<typeof Instances.syncInstance>) {
    Instances.syncInstance(this, ...asked)
  }

  syncInstances(this: SceneGraph, ...asked: Asked<typeof Instances.syncInstances>) {
    Instances.syncInstances(this, ...asked)
  }

  syncInstancesTogether(this: SceneGraph, ...asked: Asked<typeof Instances.syncInstancesTogether>) {
    Instances.syncInstancesTogether(this, ...asked)
  }

  detachInstance(this: SceneGraph, ...asked: Asked<typeof Instances.detachInstance>) {
    Instances.detachInstance(this, ...asked)
  }
}
