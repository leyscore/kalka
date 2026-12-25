import { computed, type Component } from 'vue'
import AppIcon from '~icons/hugeicons/browser'
import WebsiteIcon from '~icons/hugeicons/globe-02'
import ShopIcon from '~icons/hugeicons/shopping-bag-01'
import MobileIcon from '~icons/hugeicons/smart-phone-01'

import { PROJECT_KINDS, type ProjectKind } from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

const ICONS: Record<ProjectKind, Component> = {
  website: WebsiteIcon,
  shop: ShopIcon,
  app: AppIcon,
  mobile: MobileIcon
}

/** The kinds of project, with their names and icons, in the order they are offered. */
export function useProjectKinds() {
  const m = useProjectMessages()
  return computed(() => {
    const names: Record<ProjectKind, string> = {
      website: m.value.kindWebsite,
      shop: m.value.kindShop,
      app: m.value.kindApp,
      mobile: m.value.kindMobile
    }
    return PROJECT_KINDS.map((value) => ({ value, label: names[value], icon: ICONS[value] }))
  })
}
