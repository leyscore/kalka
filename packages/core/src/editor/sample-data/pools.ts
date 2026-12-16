// The words examples are made of. Names, companies and cities read naturally in any language;
// sentences exist in English and French, the languages a design is detected in, and every other
// language takes the English ones. Numbers, dates and times are formatted per locale elsewhere.

/** The languages example sentences are written in. */
export type SampleLanguage = 'en' | 'fr'

export const FIRST_NAMES = [
  'Amara',
  'Léa',
  'Noah',
  'Sofia',
  'Mateo',
  'Yuki',
  'Hugo',
  'Inès',
  'Liam',
  'Chloé',
  'Arjun',
  'Maya',
  'Lucas',
  'Zoé',
  'Ethan',
  'Nina',
  'Omar',
  'Clara',
  'Theo',
  'Aisha',
  'Felix',
  'Elena',
  'Malik',
  'Jade',
  'Leo',
  'Camille',
  'Daniel',
  'Hana',
  'Victor',
  'Lina',
  'Samuel',
  'Ava',
  'Gabriel',
  'Mia',
  'Jonas',
  'Emma',
  'Rafael',
  'Alice',
  'Kenji',
  'Sara'
] as const

export const LAST_NAMES = [
  'Okafor',
  'Martin',
  'Bennett',
  'Rossi',
  'García',
  'Tanaka',
  'Dubois',
  'Haddad',
  'Novak',
  'Laurent',
  'Patel',
  'Johansson',
  'Moreau',
  'Kowalski',
  'Fischer',
  'Silva',
  'Nguyen',
  'Petit',
  'Andersen',
  'Costa',
  'Schmidt',
  'Bernard',
  'Kim',
  'Lefèvre',
  'Romero',
  'Walsh',
  'Mercier',
  'Ivanova',
  'Fontaine',
  'Sato'
] as const

/** First names common enough that a text starting with one is taken for a person's name. */
export const KNOWN_FIRST_NAMES = new Set<string>([
  ...FIRST_NAMES.map((name) => name.toLowerCase()),
  'john',
  'jane',
  'james',
  'mary',
  'michael',
  'sarah',
  'david',
  'emily',
  'chris',
  'alex',
  'anna',
  'paul',
  'marie',
  'pierre',
  'jean',
  'sophie',
  'thomas',
  'julie',
  'nicolas',
  'laura',
  'mark',
  'lisa',
  'robert',
  'olivia',
  'william',
  'isabella',
  'max',
  'tom',
  'kate',
  'ben',
  'lucy',
  'adam',
  'eva',
  'ivan',
  'olga',
  'li',
  'wei',
  'carlos',
  'maria',
  'jose',
  'ana',
  'luca',
  'giulia',
  'jan',
  'piotr',
  'hans'
])

export const COMPANIES = [
  'Northwind Studio',
  'Lumen Labs',
  'Brightpath',
  'Atelier Nova',
  'Copperleaf',
  'Fieldstone',
  'Orbit & Co',
  'Bluepine',
  'Marble Works',
  'Kitesail',
  'Harbor Analytics',
  'Tidewell',
  'Cedar & Finch',
  'Polaris Health',
  'Quillmark'
] as const

export const CITIES = [
  'Lisbon',
  'Montréal',
  'Berlin',
  'Lyon',
  'Austin',
  'Kyoto',
  'Barcelona',
  'Nairobi',
  'Melbourne',
  'Copenhagen',
  'Toronto',
  'Milan',
  'Seoul',
  'Bordeaux',
  'Cape Town'
] as const

export const EMAIL_DOMAINS = ['gmail.com', 'outlook.com', 'proton.me', 'icloud.com'] as const

/** Words a status pill shows, per language. */
export const STATUSES: Record<SampleLanguage, readonly string[]> = {
  en: ['Active', 'Pending', 'Paid', 'Shipped', 'In review', 'Draft', 'Completed', 'Overdue'],
  fr: ['Actif', 'En attente', 'Payé', 'Expédié', 'En revue', 'Brouillon', 'Terminé', 'En retard']
}

export const JOB_TITLES: Record<SampleLanguage, readonly string[]> = {
  en: [
    'Product Designer',
    'Head of Marketing',
    'Software Engineer',
    'Founder & CEO',
    'Customer Success Lead',
    'Data Analyst',
    'Art Director',
    'Operations Manager'
  ],
  fr: [
    'Designer produit',
    'Directrice marketing',
    'Ingénieur logiciel',
    'Fondatrice',
    'Responsable relation client',
    'Analyste de données',
    'Directeur artistique',
    'Responsable des opérations'
  ]
}

export const PRODUCT_NAMES: Record<SampleLanguage, readonly string[]> = {
  en: [
    'Linen Overshirt',
    'Ceramic Pour-Over Set',
    'Wireless Earbuds Pro',
    'Merino Crew Sweater',
    'Walnut Desk Organizer',
    'Trail Running Shoes',
    'Cold Brew Coffee Kit',
    'Leather Card Holder',
    'Smart Desk Lamp',
    'Organic Cotton Tee',
    'Travel Backpack 28L',
    'Stoneware Dinner Plate'
  ],
  fr: [
    'Surchemise en lin',
    'Set de café filtre en céramique',
    'Écouteurs sans fil Pro',
    'Pull col rond en mérinos',
    'Organiseur de bureau en noyer',
    'Chaussures de trail',
    'Kit café infusé à froid',
    'Porte-cartes en cuir',
    'Lampe de bureau connectée',
    'T-shirt en coton bio',
    'Sac à dos de voyage 28 L',
    'Assiette en grès'
  ]
}

export const ARTICLE_TITLES: Record<SampleLanguage, readonly string[]> = {
  en: [
    'How we cut onboarding time in half',
    'A practical guide to design tokens',
    'What we learned shipping weekly for a year',
    'Five habits of calm product teams',
    'Designing empty states people remember',
    'The real cost of a slow checkout',
    'Notes from our first user interviews',
    'Why we rewrote our pricing page'
  ],
  fr: [
    'Comment nous avons divisé par deux l’onboarding',
    'Guide pratique des design tokens',
    'Un an de mises en ligne chaque semaine',
    'Cinq habitudes des équipes produit sereines',
    'Concevoir des états vides mémorables',
    'Le vrai coût d’un paiement trop lent',
    'Ce que nos premiers entretiens nous ont appris',
    'Pourquoi nous avons refait notre page de tarifs'
  ]
}

/** Names of tasks, projects or files, for items that are neither products nor articles. */
export const ITEM_TITLES: Record<SampleLanguage, readonly string[]> = {
  en: [
    'Website redesign',
    'Q3 marketing plan',
    'Mobile app launch',
    'Customer survey results',
    'Brand guidelines v2',
    'Onboarding flow',
    'Pricing experiment',
    'Annual report',
    'Partner newsletter',
    'Support center refresh'
  ],
  fr: [
    'Refonte du site',
    'Plan marketing T3',
    'Lancement de l’app mobile',
    'Résultats de l’enquête clients',
    'Charte graphique v2',
    'Parcours d’inscription',
    'Test de tarification',
    'Rapport annuel',
    'Newsletter partenaires',
    'Nouveau centre d’aide'
  ]
}

export const REVIEWS: Record<SampleLanguage, readonly string[]> = {
  en: [
    'Arrived two days early and looks even better in person. I would order again without thinking twice.',
    'Setup took five minutes and the support team answered my one question within the hour.',
    'Solid quality for the price. The color is slightly darker than the photos, which I actually prefer.',
    'We switched our whole team over last month and nobody wants to go back.',
    'Does exactly what it promises. Simple, quiet and well made.',
    'Good overall, but I wish it came in a smaller size.'
  ],
  fr: [
    'Arrivé avec deux jours d’avance et encore plus beau en vrai. Je recommanderai sans hésiter.',
    'Installation en cinq minutes, et le support a répondu à ma question dans l’heure.',
    'Très bonne qualité pour le prix. La couleur est un peu plus foncée que sur les photos, je préfère.',
    'Toute l’équipe est passée dessus le mois dernier et personne ne veut revenir en arrière.',
    'Fait exactement ce qui est promis. Simple, silencieux et bien fini.',
    'Bien dans l’ensemble, mais j’aurais aimé une taille plus petite.'
  ]
}

export const DESCRIPTIONS: Record<SampleLanguage, readonly string[]> = {
  en: [
    'A lightweight everyday essential, made from responsibly sourced materials and built to last for years.',
    'Everything your team needs to plan, track and ship work in one place, without the busywork.',
    'Thoughtfully designed for small spaces, with a soft finish and a footprint that fits any desk.',
    'Track spending, split bills and see where your money goes, all from a single dashboard.',
    'Clear weekly reports that show what changed, what needs attention and what to do next.',
    'Handmade in small batches by a family workshop that has been refining its craft since 1987.'
  ],
  fr: [
    'Un essentiel léger du quotidien, fabriqué à partir de matériaux responsables et conçu pour durer.',
    'Tout ce dont votre équipe a besoin pour planifier, suivre et livrer, au même endroit.',
    'Pensé pour les petits espaces, avec une finition douce et un encombrement réduit.',
    'Suivez vos dépenses, partagez les additions et voyez où va votre argent, depuis un seul tableau de bord.',
    'Des rapports hebdomadaires clairs : ce qui a changé, ce qui demande votre attention et la suite.',
    'Fabriqué à la main en petites séries par un atelier familial depuis 1987.'
  ]
}

/** What the "hard cases" put in place of a name: as long as real names get. */
export const LONG_NAMES = [
  'Maximilian Alexander von Hohenzollern-Sigmaringen',
  'Anne-Charlotte Delacroix-Beauchamp de la Tour',
  'Oluwaseun Adebayo-Ogunleye Fashola'
] as const

/** And the shortest. */
export const SHORT_NAMES = ['Li', 'Bo', 'Al'] as const

/** Words that say a design's text is written in a language, for the examples to follow it. */
export const STOP_WORDS: Record<SampleLanguage, ReadonlySet<string>> = {
  en: new Set(['the', 'and', 'for', 'with', 'you', 'your', 'our', 'is', 'of', 'to', 'in', 'on']),
  fr: new Set([
    'le',
    'la',
    'les',
    'des',
    'du',
    'et',
    'pour',
    'avec',
    'vous',
    'votre',
    'une',
    'est',
    'sur',
    'dans',
    'nos'
  ])
}
