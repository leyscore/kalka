// Lists the interface's texts and fails when one has no French, or when French is kept for a text
// that is gone. A text is what `t(…)` and `plural(…)` are given, directly, in a `?:` or through a
// table of texts: `t(ACTIONS[name])` counts every value of ACTIONS.
import { readFile, readdir } from 'node:fs/promises'
import ts from 'typescript'

/** Every text the script hands to `t` and `plural`. */
function textsOf(source) {
  const file = ts.createSourceFile('page.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const tables = new Map()
  const texts = new Set()
  const visit = (node, each) => { each(node); ts.forEachChild(node, (child) => visit(child, each)) }
  visit(file, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isObjectLiteralExpression(node.initializer)) tables.set(node.name.text, node.initializer)
  })
  const values = (table) => { for (const property of table.properties) if (ts.isPropertyAssignment(property)) collect(property.initializer) }
  function collect(node) {
    if (ts.isStringLiteralLike(node)) texts.add(node.text)
    else if (ts.isParenthesizedExpression(node)) collect(node.expression)
    else if (ts.isConditionalExpression(node)) { collect(node.whenTrue); collect(node.whenFalse) }
    else if (ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.BarBarToken || node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) { collect(node.left); collect(node.right) }
    else if (ts.isElementAccessExpression(node)) {
      if (ts.isObjectLiteralExpression(node.expression)) values(node.expression)
      else if (ts.isIdentifier(node.expression) && tables.has(node.expression.text)) values(tables.get(node.expression.text))
    }
  }
  visit(file, (node) => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return
    if (node.expression.text === 't') collect(node.arguments[0])
    if (node.expression.text === 'plural') { collect(node.arguments[1]); collect(node.arguments[2]) }
  })
  return texts
}

const at = (path) => readFile(new URL(path, import.meta.url), 'utf8')
const { page, server } = JSON.parse(await at('../src/console/fr.json'))
const texts = new Set()
for (const name of ['kit.js', 'console.js', 'authorize.js']) for (const text of textsOf(await at('../src/console/' + name))) texts.add(text)

/** What the server answers with, wherever its code says it. */
async function serverSources() {
  const names = await readdir(new URL('../src/', import.meta.url), { recursive: true })
  const code = names.filter((name) => name.endsWith('.ts') && !name.startsWith('console'))
  return (await Promise.all(code.map((name) => at('../src/' + name)))).join('\n')
}
const answers = await serverSources()

const holes = (text) => [...new Set(text.match(/\{\d\}/g) ?? [])].sort().join()
const problems = [
  ['No French for', [...texts].filter((text) => !(text in page))],
  ['French for a text that is gone', [...Object.keys(page).filter((text) => !texts.has(text)), ...Object.keys(server).filter((text) => !answers.includes(text))]],
  ['Not the same {0} in French', Object.entries({ ...page, ...server }).filter(([text, french]) => holes(text) !== holes(french)).map(([text]) => text)]
].filter(([, list]) => list.length)
for (const [title, list] of problems) console.error(`${title}:\n${list.map((text) => '  ' + JSON.stringify(text)).join('\n')}`)
if (problems.length) process.exit(1)
console.log(`french: ${texts.size} texts of the console, all in French`)
