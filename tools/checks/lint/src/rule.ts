import type { Context, ESTree, Rule, SourceCode, Visitor } from '@oxlint/plugins'

import type { PathTest } from './paths.ts'

/** What a rule sees of the file it inspects. */
export interface Inspection {
  /** The file's path, with forward slashes on every platform. */
  path: string
  code: SourceCode
  /** The rule's first option, as written in `oxlint.json`. */
  option: unknown
  /** Reports `node` with the rule's own message, or with a more specific one. */
  flag(node: ESTree.Node | ESTree.Comment, message?: string): void
}

export interface RuleSpec {
  /** The convention, as one sentence for whoever reads the rule list. */
  about: string
  /** What the author should do instead. */
  message: string
  /** The files the rule looks at; every linted file when left out. */
  files?: PathTest
  optionSchema?: Record<string, unknown>
  visit(file: Inspection): Visitor
}

export type RuleSet = Record<string, Rule>

const forwardSlashes = (path: string): string => path.replaceAll('\\', '/')

/** The path on disk, which differs from the reported one for a processed part of a file. */
export const pathOf = (context: Pick<Context, 'filename' | 'physicalFilename'>): string =>
  forwardSlashes(context.physicalFilename || context.filename)

/** Turns a specification into an Oxlint rule that only wakes up in the files it applies to. */
export function rule({ about, message, files, optionSchema, visit }: RuleSpec): Rule {
  return {
    meta: { docs: { description: about }, ...(optionSchema && { schema: [optionSchema] }) },
    create(context) {
      const path = pathOf(context)
      if (files && !files(path)) return {}
      return visit({
        path,
        code: context.sourceCode,
        option: context.options[0],
        flag: (node, specific = message) => context.report({ node, message: specific })
      })
    }
  }
}

interface PathRuleSpec {
  about: string
  /** The complaint about a badly placed or badly named file, or nothing when it is fine. */
  complaint(path: string): string | undefined
}

/** A rule about where a file lives or what it is called, whatever it contains. */
export function pathRule({ about, complaint }: PathRuleSpec): Rule {
  return rule({
    about,
    message: about,
    visit: ({ path, flag }) => ({
      Program(program) {
        const found = complaint(path)
        if (found) flag(program, found)
      }
    })
  })
}

interface ImportRuleSpec {
  about: string
  files?: PathTest
  complaint(specifier: string): string | undefined
}

/** A rule about which modules a file may import statically. */
export function importRule({ about, files, complaint }: ImportRuleSpec): Rule {
  return rule({
    about,
    message: about,
    files,
    visit: ({ flag }) => ({
      ImportDeclaration(declaration) {
        const found = complaint(declaration.source.value)
        if (found) flag(declaration, found)
      }
    })
  })
}
