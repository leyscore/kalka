import { computed, ref, type Ref } from 'vue'

import { removeOwnSkill, saveOwnSkill, skillLibrary, skillSlug } from '../library'

export type SkillNameProblem = 'missing' | 'taken'

/** The draft of one of the person's own skills: a new one, or `name`'s. */
export function useSkillEditor(name: string | null) {
  const { own } = skillLibrary.value
  const saved = { name: name ?? '', text: name === null ? '' : (own[name] ?? '') }
  const draft = { name: ref(saved.name), text: ref(saved.text) }
  const problem: Ref<SkillNameProblem | null> = ref(null)

  /** What a skill is called follows what is typed after the slash. Returns whether it was kept. */
  function save(): boolean {
    const slug = skillSlug(draft.name.value)
    if (!slug) problem.value = 'missing'
    else if (slug !== name && Object.hasOwn(skillLibrary.value.own, slug)) problem.value = 'taken'
    else problem.value = null
    if (problem.value) return false
    saveOwnSkill(slug, draft.text.value)
    if (name !== null && slug !== name) removeOwnSkill(name)
    return true
  }

  return {
    name: draft.name,
    text: draft.text,
    problem,
    dirty: computed(() => draft.name.value !== saved.name || draft.text.value !== saved.text),
    save,
    remove(): void {
      if (name !== null) removeOwnSkill(name)
    }
  }
}
