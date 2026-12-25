import type { ProjectKind, ProjectPageInput } from '@kalka/scene-graph'
import type { projectMessages } from '@kalka/vue'

type Words = ReturnType<typeof projectMessages.get>
type PageWord = Extract<keyof Words, `page${Capitalize<string>}`>
type SectionWord = Extract<keyof Words, `section${Capitalize<string>}`>

/** The pages most projects of a kind begin with, in the names the messages give them. */
const TEMPLATES: Record<ProjectKind, readonly (readonly [PageWord, ...SectionWord[]])[]> = {
  website: [
    [
      'pageHome',
      'sectionHeader',
      'sectionHero',
      'sectionServices',
      'sectionTestimonials',
      'sectionCallToAction',
      'sectionFooter'
    ],
    ['pageAbout', 'sectionHeader', 'sectionStory', 'sectionTeam', 'sectionFooter'],
    ['pageContact', 'sectionHeader', 'sectionContactForm', 'sectionFooter']
  ],
  shop: [
    [
      'pageHome',
      'sectionHeader',
      'sectionHero',
      'sectionFeaturedProducts',
      'sectionTestimonials',
      'sectionFooter'
    ],
    ['pageProducts', 'sectionHeader', 'sectionFilters', 'sectionProductGrid', 'sectionFooter'],
    [
      'pageProduct',
      'sectionHeader',
      'sectionGallery',
      'sectionDescription',
      'sectionReviews',
      'sectionFooter'
    ],
    ['pageCart', 'sectionHeader', 'sectionSummary', 'sectionPayment', 'sectionFooter']
  ],
  app: [
    ['pageSignIn', 'sectionSignInForm'],
    ['pageDashboard', 'sectionNavigation', 'sectionKeyFigures', 'sectionRecentActivity'],
    ['pageSettings', 'sectionNavigation', 'sectionProfile', 'sectionPreferences']
  ],
  mobile: [
    ['pageSignIn', 'sectionHero', 'sectionSignInForm'],
    ['pageHome', 'sectionHeader', 'sectionRecentActivity', 'sectionTabBar'],
    ['pageSearch', 'sectionSearchField', 'sectionResults', 'sectionTabBar'],
    ['pageSettings', 'sectionProfile', 'sectionPreferences', 'sectionTabBar']
  ]
}

/** A plan to start from, to change at will. */
export function startingPages(kind: ProjectKind, words: Words): ProjectPageInput[] {
  return TEMPLATES[kind].map(([page, ...sections]) => ({
    name: words[page],
    sections: sections.map((section) => words[section])
  }))
}
