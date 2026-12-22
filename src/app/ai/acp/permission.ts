import type { RequestPermissionRequest, RequestPermissionResponse } from '@agentclientprotocol/sdk'
import { computed, shallowRef } from 'vue'

import { createDeferred } from '@/app/runtime/deferred'
import { ACP_PERMISSION_TIMEOUT_MS } from '@/constants'

interface PendingPermission {
  request: RequestPermissionRequest
  resolve: (response: RequestPermissionResponse) => void
  /** Says no when nobody answers in time. */
  timer: ReturnType<typeof setTimeout>
}

/** What agents are waiting to be allowed, oldest first; the dialog shows one at a time. */
export const permissionQueue = shallowRef<PendingPermission[]>([])
export const currentPermission = computed(() => permissionQueue.value.at(0) ?? null)

/** The answer that refuses, or the first one offered when the agent has no such answer. */
function refusal({ options }: RequestPermissionRequest): string {
  const answer = options.find(({ kind }) => kind.startsWith('reject')) ?? options.at(0)
  return answer?.optionId ?? ''
}

function answer(pending: PendingPermission, optionId: string): void {
  clearTimeout(pending.timer)
  permissionQueue.value = permissionQueue.value.filter((other) => other !== pending)
  pending.resolve({ outcome: { outcome: 'selected', optionId } })
}

export function requestPermissionFromUser(
  request: RequestPermissionRequest
): Promise<RequestPermissionResponse> {
  const { promise, resolve } = createDeferred<RequestPermissionResponse>()
  const pending: PendingPermission = {
    request,
    resolve,
    timer: setTimeout(() => answer(pending, refusal(request)), ACP_PERMISSION_TIMEOUT_MS)
  }
  permissionQueue.value = [...permissionQueue.value, pending]
  return promise
}

export function respondToPermission(optionId: string): void {
  if (currentPermission.value) answer(currentPermission.value, optionId)
}

export function rejectCurrentPermission(): void {
  const pending = currentPermission.value
  if (pending) answer(pending, refusal(pending.request))
}
