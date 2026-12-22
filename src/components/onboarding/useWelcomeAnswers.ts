import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import {
  appPreferences,
  ONBOARDING_JOBS,
  ONBOARDING_SOURCES,
  ONBOARDING_TEAM_SIZES,
  updateOnboardingProfile,
  type OnboardingJob,
  type OnboardingSource,
  type OnboardingTeamSize
} from '@/app/settings/preferences/store'

/** One question about the person: its possible answers, and the one given. */
export type WelcomeQuestionID = 'about' | 'team' | 'source'

/**
 * The three questions about the person, each with its answers in their language. Every answer is
 * kept as it is picked; none is required.
 */
export function useWelcomeAnswers() {
  const { welcome } = useI18n()
  const profile = computed(() => appPreferences.value.onboarding.profile)

  const jobs = computed(() => {
    const w = welcome.value
    const labels: Record<OnboardingJob, string> = {
      designer: w.jobDesigner,
      developer: w.jobDeveloper,
      product: w.jobProduct,
      founder: w.jobFounder,
      marketing: w.jobMarketing,
      student: w.jobStudent,
      other: w.jobOther
    }
    return ONBOARDING_JOBS.map((id) => ({ id, label: labels[id] }))
  })
  const teamSizes = computed(() => {
    const w = welcome.value
    const labels: Record<OnboardingTeamSize, string> = {
      solo: w.teamSolo,
      small: w.teamSmall,
      medium: w.teamMedium,
      large: w.teamLarge,
      larger: w.teamLarger
    }
    return ONBOARDING_TEAM_SIZES.map((id) => ({ id, label: labels[id] }))
  })
  const sources = computed(() => {
    const w = welcome.value
    const labels: Record<OnboardingSource, string> = {
      search: w.sourceSearch,
      x: w.sourceX,
      linkedin: w.sourceLinkedin,
      youtube: w.sourceYoutube,
      github: w.sourceGithub,
      producthunt: w.sourceProducthunt,
      friend: w.sourceFriend,
      ai: w.sourceAi,
      other: w.sourceOther
    }
    return ONBOARDING_SOURCES.map((id) => ({ id, label: labels[id] }))
  })

  const questions = computed(() => {
    const { job, teamSize, source } = profile.value
    return {
      about: jobs.value.map(({ id, label }) => ({
        id,
        label,
        chosen: job === id,
        pick: () => updateOnboardingProfile({ job: id })
      })),
      team: teamSizes.value.map(({ id, label }) => ({
        id,
        label,
        chosen: teamSize === id,
        pick: () => updateOnboardingProfile({ teamSize: id })
      })),
      source: sources.value.map(({ id, label }) => ({
        id,
        label,
        chosen: source === id,
        pick: () => updateOnboardingProfile({ source: id })
      }))
    }
  })
  /** What was answered to a question, in the person's language, or null. */
  const answer = (question: WelcomeQuestionID) =>
    questions.value[question].find(({ chosen }) => chosen)?.label ?? null

  return { profile, questions, answer }
}
