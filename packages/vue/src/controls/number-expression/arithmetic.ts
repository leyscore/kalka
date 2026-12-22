type Operator = '+' | '-' | '*' | '/'
type Token = number | Operator | '(' | ')'

/** A number or a sign, after any spaces. */
const TOKEN = /\s*(?:((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|([-+*/()]))/iy

/** How tightly each operator holds its operands. */
const BINDING: Partial<Record<Token, number>> = { '+': 1, '-': 1, '*': 2, '/': 2 }

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < source.length) {
    const [match, number, sign] = TOKEN.exec(source) ?? []
    if (!match) throw new SyntaxError('Neither a number nor a sign')
    tokens.push(number ? Number(number) : (sign as Token))
  }
  return tokens
}

function calculate(left: number, operator: Token | undefined, right: number): number {
  if (operator === '+') return left + right
  if (operator === '-') return left - right
  return operator === '*' ? left * right : left / right
}

/** Works out sums, products, signs and parentheses. Throws a SyntaxError for anything else. */
export function calculateArithmetic(source: string): number {
  const tokens = tokenize(source.trimEnd())
  let next = 0

  function operand(): number {
    const token = tokens.at(next++)
    if (typeof token === 'number') return token
    if (token === '+') return operand()
    if (token === '-') return -operand()
    if (token !== '(') throw new SyntaxError('A number is missing')
    const value = operation(0)
    if (tokens.at(next++) !== ')') throw new SyntaxError('A parenthesis is not closed')
    return value
  }

  /** Reads on while operators hold tighter than the one on the left of what is being read. */
  function operation(outer: number): number {
    let value = operand()
    for (;;) {
      const operator = tokens.at(next)
      const binding = operator === undefined ? 0 : (BINDING[operator] ?? 0)
      if (binding <= outer) return value
      next++
      value = calculate(value, operator, operation(binding))
    }
  }

  const value = operation(0)
  if (next < tokens.length) throw new SyntaxError('There is more after the end')
  return value
}
