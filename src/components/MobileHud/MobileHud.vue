<script setup lang="ts">
import MobileActionToast from '@/components/MobileHud/MobileActionToast.vue'
import MobileActiveToolBadge from '@/components/MobileHud/MobileActiveToolBadge.vue'
import MobileFileMenu from '@/components/MobileHud/MobileFileMenu.vue'
import MobilePresencePopover from '@/components/MobileHud/MobilePresencePopover.vue'
import MobileShareButton from '@/components/MobileHud/MobileShareButton.vue'
import MobileUndoRedo from '@/components/MobileHud/MobileUndoRedo.vue'
</script>

<template>
  <!-- Only its controls take a touch: the canvas stays reachable between them. -->
  <header
    class="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start px-3 pt-3 *:pointer-events-auto"
    @touchstart.stop
  >
    <div class="flex flex-col items-start gap-1.5">
      <MobileUndoRedo />
      <MobileActiveToolBadge />
    </div>
    <div class="relative mx-auto flex flex-col items-center gap-1.5">
      <MobilePresencePopover />
      <MobileActionToast />
    </div>
    <div class="flex items-center gap-1.5">
      <MobileShareButton />
      <MobileFileMenu />
    </div>
  </header>
</template>
