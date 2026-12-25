import type { ExportHTMLFile } from '../bundle'

/**
 * A site as any framework can write it: its pages, the frame they share, and the components
 * found in them. Nothing in here says which framework it is for.
 */

/** A value that follows a prop of the component: one string, or none, for each of its values. */
export interface ChosenValue {
  by: string
  values: ReadonlyMap<string, string | null>
}

/** What an attribute says: words as they are, a prop of the component, or what a prop chooses. */
export type ProjectValue = string | { prop: string } | ChosenValue

export interface ProjectElement {
  type: 'element'
  tag: string
  attributes: Record<string, ProjectValue>
  children: ProjectNode[]
  /** Whether the spaces and line breaks in it show, so none may change. */
  keepsSpaces?: boolean
  /** The layer it draws, while the project is put together. */
  layer?: string
}

export interface ProjectText {
  type: 'text'
  text: string
}

/** A component in the place of the elements it draws. */
export interface ProjectUse {
  type: 'use'
  component: string
  props: Record<string, ProjectValue>
  /** Markup given to the component, by the prop that takes it. */
  content: Record<string, ProjectNode[]>
}

export type ProjectNode =
  | ProjectElement
  | ProjectText
  | ProjectUse
  | { type: 'comment'; text: string }
  /** The words a prop gives. */
  | { type: 'words'; prop: string }
  /** The markup a prop gives. */
  | { type: 'content'; prop: string }

/** The name of the prop that takes the markup between a component's tags. */
export const CHILDREN = 'children'

export interface ProjectProp {
  name: string
  type: 'text' | 'flag' | 'content' | 'choice'
  /** Whether some uses leave it out. */
  optional: boolean
  /** What a choice is among. */
  options?: string[]
}

export interface ProjectComponent {
  /** A PascalCase identifier, and its file's name. */
  name: string
  props: ProjectProp[]
  tree: ProjectNode[]
}

export interface ProjectPage {
  /** Its screen's name in the document. */
  name: string
  /** Its file's name, without an extension: `index` for the home page. */
  slug: string
  /** Where it is on the site: `/` or `/pricing`. */
  route: string
  title: string
  /** What its head has beyond the layout's. */
  head: ProjectNode[]
  body: ProjectNode[]
  /** Its own rules, which come after the site's. */
  css: string
}

/** What is around every page. */
export interface ProjectLayout {
  /** Attributes of `<html>` and `<body>`; what differs between pages follows the prop `page`. */
  html: Record<string, ProjectValue>
  body: Record<string, ProjectValue>
  head: ProjectNode[]
  /** The body, `content` standing for what a page puts in it. */
  tree: ProjectNode[]
  /** Whether anything in it depends on which page it is around. */
  usesPage: boolean
}

export interface SiteProject {
  name: string
  layout: ProjectLayout
  pages: ProjectPage[]
  components: ProjectComponent[]
  /** The rules every page starts from. */
  css: string
  /**
   * A module that runs the tabs, accordions and other controls of the pages, by listening to the
   * document; empty when they have none that need it.
   */
  script: string
  /** `@font-face` rules, for a stylesheet beside the folder `fonts/`. */
  fontCSS: string
  /** Font files, by their path from that stylesheet. */
  fonts: ExportHTMLFile[]
  /** Images and clips, by their path from the root of the site. */
  assets: ExportHTMLFile[]
  /** Whether that is so of all pages, whatever their elements say. */
  keepsSpaces: boolean
}
