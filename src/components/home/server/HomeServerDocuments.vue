<script setup lang="ts">
import { useIntervalFn } from '@vueuse/core'
import { DropdownMenuItem } from 'reka-ui'
import { computed, onMounted, shallowRef } from 'vue'

import { useI18n } from '@kalka/vue'

import { serverAccount, serverSessionExpired } from '@/app/collab/server/account'
import { groupServerBranches, type ServerDocument } from '@/app/collab/server/api'
import {
  openServerDocument,
  refreshServerDocuments,
  serverDocuments,
  serverDocumentsLoading,
  trashServerDocument
} from '@/app/collab/server/documents'
import { serverProblem, type ServerProblem } from '@/app/collab/server/problem'
import { errorFacts } from '@/app/runtime/error'
import { openSettings } from '@/app/settings/open'
import { toast } from '@/app/shell/ui'
import DocumentEntry from '@/components/home/document/DocumentEntry.vue'
import FileMenu from '@/components/home/files/FileMenu.vue'
import { useFileList } from '@/components/home/files/useFileList'
import { serverProblemText } from '@/components/settings/server/problemText'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { menuItem } from '@/components/ui/menu/menu'
import { filesLayout, filesNote } from '@/theme/home/start'

import { SERVER_DATE } from './dates'

/** The files on the signed-in Kalka server; opening one joins its room in a tab of its own. */
const { query, view } = defineProps<{ query: string; view: 'grid' | 'list' }>()

const { collaboration, files } = useI18n()
const { search, matches, dateOf } = useFileList(() => query)
const row = menuItem()

const signedIn = computed(() => serverAccount.value !== null && !serverSessionExpired.value)
/** Viewers cannot delete; editors and administrators move files to the trash. */
const canDelete = computed(() => serverAccount.value?.user.role !== 'viewer')

const problem = shallowRef<ServerProblem | null>(null)
const problemText = computed(
  () => problem.value && serverProblemText(collaboration.value, problem.value)
)

async function refresh(): Promise<void> {
  if (!signedIn.value) return
  problem.value = null
  await refreshServerDocuments().catch((error: unknown) => {
    problem.value = serverProblem(error)
  })
}
onMounted(refresh)
useIntervalFn(refresh, 60_000)
defineExpose({ refresh })

/** Each main file with its branches; a search also finds a file by one of them. */
const shown = computed(() => {
  const { files: mains, branches } = groupServerBranches(serverDocuments.value)
  return mains
    .map((file) => ({ file, branches: branches.get(file.id) ?? [] }))
    .filter((entry) => [entry.file, ...entry.branches].some(({ name }) => matches(name)))
})

/** What stands under an error, or in the list's place, the first that holds. */
const state = computed(() => {
  if (!signedIn.value) return 'signed-out'
  if (serverDocumentsLoading.value && serverDocuments.value.length === 0) return 'loading'
  if (shown.value.length > 0) return 'files'
  if (search.value && serverDocuments.value.length > 0) return 'nothing-found'
  return serverDocumentsLoading.value || problem.value ? 'waiting' : 'empty'
})

function branchCount(branches: ServerDocument[]): string | undefined {
  return branches.length > 0
    ? collaboration.value.serverBranchBadge({ count: branches.length })
    : undefined
}

async function moveToTrash({ id, name }: ServerDocument): Promise<void> {
  try {
    await trashServerDocument(id)
    toast.info(files.value.movedToTrash({ name }))
  } catch (error) {
    toast.error(errorFacts(error).message)
  }
}
</script>

<template>
  <AppAlert
    v-if="signedIn && problemText"
    tone="error"
    data-test-id="home-server-error"
    :heading="problemText"
  />

  <div v-if="state === 'signed-out'" :class="filesNote({ kind: 'setup' })">
    <p>
      {{
        serverSessionExpired ? collaboration.serverSessionExpired : collaboration.serverNotSignedIn
      }}
    </p>
    <AppButton variant="outline" @click="openSettings('server')">{{
      collaboration.serverSignIn
    }}</AppButton>
  </div>

  <div v-else-if="state === 'loading'" role="status" :class="filesNote({ kind: 'place' })">
    {{ collaboration.serverLoadingFiles }}
  </div>

  <div
    v-else-if="state === 'files'"
    data-test-id="home-server-files"
    :class="filesLayout({ view })"
  >
    <DocumentEntry
      v-for="{ file, branches } in shown"
      :key="file.id"
      :view="view"
      :name="file.name"
      :badge="branchCount(branches)"
      :metadata="dateOf(file.updatedAt, SERVER_DATE)"
      :data-branches="branches.length || undefined"
      @open="openServerDocument(file)"
    >
      <template v-if="canDelete || branches.length" #actions>
        <FileMenu :name="file.name">
          <DropdownMenuItem
            v-for="branch in branches"
            :key="branch.id"
            data-test-id="home-server-branch"
            :class="row"
            @select="openServerDocument(branch)"
          >
            <icon-hugeicons-git-branch class="size-3.5 text-muted" aria-hidden="true" />
            {{ collaboration.serverOpenBranch({ name: branch.name }) }}
          </DropdownMenuItem>
          <DropdownMenuItem v-if="canDelete" :class="row" @select="moveToTrash(file)">
            {{ files.moveToTrash }}
          </DropdownMenuItem>
        </FileMenu>
      </template>
    </DocumentEntry>
  </div>

  <p v-else-if="state === 'nothing-found'" :class="filesNote({ kind: 'nothing' })">
    {{ files.noMatchingFiles({ query: query.trim() }) }}
  </p>

  <div v-else-if="state === 'empty'" :class="filesNote({ kind: 'place' })">
    {{ collaboration.serverNoDocuments({ server: serverAccount?.serverName ?? '' }) }}
  </div>
</template>
