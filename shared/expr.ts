/**
 * 解题模型里的公式求值。自己解析，不用 eval：公式来自大模型，只允许
 * 数字、变量、+ - * / ^、括号和下面这几个函数。三角函数按"度"计算（中小学都用度）。
 */
export type Expr =
  | { t: 'num'; v: number }
  | { t: 'var'; k: string }
  | { t: 'neg'; a: Expr }
  | { t: 'bin'; op: '+' | '-' | '*' | '/' | '^'; a: Expr; b: Expr }
  | { t: 'fn'; f: string; args: Expr[] }

const RAD = Math.PI / 180
export const FUNCS: Record<string, { n: [number, number]; f: (...x: number[]) => number }> = {
  sqrt: { n: [1, 1], f: Math.sqrt }, abs: { n: [1, 1], f: Math.abs },
  sin: { n: [1, 1], f: (x) => Math.sin(x * RAD) }, cos: { n: [1, 1], f: (x) => Math.cos(x * RAD) }, tan: { n: [1, 1], f: (x) => Math.tan(x * RAD) },
  asin: { n: [1, 1], f: (x) => Math.asin(x) / RAD }, acos: { n: [1, 1], f: (x) => Math.acos(x) / RAD }, atan: { n: [1, 1], f: (x) => Math.atan(x) / RAD },
  ln: { n: [1, 1], f: Math.log }, log10: { n: [1, 1], f: Math.log10 }, round: { n: [1, 1], f: Math.round },
  min: { n: [2, 6], f: Math.min }, max: { n: [2, 6], f: Math.max },
}
const CONSTS: Record<string, number> = { pi: Math.PI }
/** 只认自己定义的名字，constructor、toString 这类继承来的属性一律不认。 */
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

/** 变量名：字母开头，最多 16 个字符。 */
export const VAR_KEY = /^[A-Za-z][A-Za-z0-9_]{0,15}$/

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string }

function lex(src: string): Tok[] {
  if (src.length > 240) throw new Error('公式太长')
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) { i++; continue }
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i))
    if (num) { out.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue }
    const id = /^[A-Za-z][A-Za-z0-9_]*/.exec(src.slice(i))
    if (id) { out.push({ t: 'id', v: id[0] }); i += id[0].length; continue }
    // 常见的书写习惯：× ÷ · 也认
    const op = ({ '×': '*', '÷': '/', '·': '*', '−': '-' } as Record<string, string>)[c] ?? c
    if ('+-*/^(),'.includes(op)) { out.push({ t: 'op', v: op }); i++; continue }
    throw new Error(`公式里有不认识的符号「${c}」`)
  }
  return out
}

export function parse(src: string): Expr {
  const toks = lex(src)
  let p = 0
  let depth = 0
  const peek = () => toks[p]
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v
  const take = (v: string) => {
    if (!isOp(v)) throw new Error(`公式缺少「${v}」`)
    p++
  }
  function expr(): Expr {
    if (++depth > 40) throw new Error('公式嵌套太深')
    let a = term()
    while (isOp('+') || isOp('-')) {
      const op = (toks[p++] as { v: '+' | '-' }).v
      a = { t: 'bin', op, a, b: term() }
    }
    depth--
    return a
  }
  function term(): Expr {
    let a = unary()
    while (isOp('*') || isOp('/')) {
      const op = (toks[p++] as { v: '*' | '/' }).v
      a = { t: 'bin', op, a, b: unary() }
    }
    return a
  }
  function unary(): Expr {
    if (isOp('-')) { p++; return { t: 'neg', a: unary() } }
    if (isOp('+')) { p++; return unary() }
    return power()
  }
  function power(): Expr {
    const a = atom()
    // 乘方右结合：2^3^2 = 2^9；-2^2 = -(2^2)
    if (isOp('^')) { p++; return { t: 'bin', op: '^', a, b: unary() } }
    return a
  }
  function atom(): Expr {
    const k = peek()
    if (!k) throw new Error('公式不完整')
    if (k.t === 'num') { p++; return { t: 'num', v: k.v } }
    if (k.t === 'id') {
      p++
      if (isOp('(')) {
        const fn = own(FUNCS, k.v) ? FUNCS[k.v] : null
        if (!fn) throw new Error(`不支持函数「${k.v}」`)
        p++
        const args: Expr[] = [expr()]
        while (isOp(',')) { p++; args.push(expr()) }
        take(')')
        if (args.length < fn.n[0] || args.length > fn.n[1]) throw new Error(`函数「${k.v}」的参数个数不对`)
        return { t: 'fn', f: k.v, args }
      }
      if (own(CONSTS, k.v)) return { t: 'num', v: CONSTS[k.v] }
      return { t: 'var', k: k.v }
    }
    if (k.v === '(') { p++; const e = expr(); take(')'); return e }
    throw new Error(`公式在「${k.v}」附近写错了`)
  }
  const e = expr()
  if (p < toks.length) throw new Error(`公式在「${(toks[p] as { v: unknown }).v}」附近写错了`)
  return e
}

/** 公式里用到的变量名。 */
export function varsOf(e: Expr, out = new Set<string>()): Set<string> {
  if (e.t === 'var') out.add(e.k)
  else if (e.t === 'neg') varsOf(e.a, out)
  else if (e.t === 'bin') { varsOf(e.a, out); varsOf(e.b, out) }
  else if (e.t === 'fn') e.args.forEach((a) => varsOf(a, out))
  return out
}

export function evaluate(e: Expr, env: Record<string, number>): number {
  switch (e.t) {
    case 'num': return e.v
    case 'var': {
      // 只认自己的、数值类型的变量：constructor、toString 这类继承来的属性不算
      const v = own(env, e.k) ? env[e.k] : undefined
      if (typeof v !== 'number') throw new Error(`公式里的「${e.k}」没有定义`)
      return v
    }
    case 'neg': return -evaluate(e.a, env)
    case 'fn': return FUNCS[e.f].f(...e.args.map((a) => evaluate(a, env)))
    case 'bin': {
      const a = evaluate(e.a, env), b = evaluate(e.b, env)
      return e.op === '+' ? a + b : e.op === '-' ? a - b : e.op === '*' ? a * b : e.op === '/' ? a / b : Math.pow(a, b)
    }
  }
}

/** 把变量换成数值后的写法，给学生看"代进去是什么样"：s / t → 60 / 10。 */
export function substitute(src: string, env: Record<string, number>, fmt: (n: number) => string): string {
  return lex(src).map((k) => {
    if (k.t === 'num') return fmt(k.v)
    if (k.t === 'id') return own(env, k.v) ? (env[k.v] < 0 ? `(${fmt(env[k.v])})` : fmt(env[k.v])) : k.v
    return { '*': ' × ', '/': ' ÷ ', '+': ' + ', '-': ' − ', ',': ', ' }[k.v] ?? k.v
  }).join('').replace(/\s+/g, ' ').trim()
}

/** 数字显示：最多 digits 位小数，去掉末尾的 0；很大或很小的用科学计数法。 */
export function fmtNum(n: number, digits = 3): string {
  if (!Number.isFinite(n)) return '—'
  const a = Math.abs(n)
  if (a !== 0 && (a >= 1e7 || a < 1e-4)) return n.toExponential(2).replace('e+', '×10^').replace('e-', '×10^-')
  return String(Number(n.toFixed(digits)))
}
