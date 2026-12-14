import ts from 'typescript'
import { ENTRY as app } from '../../project-contract.mjs'
// Only change a validator when its success convention and the consuming state agree.
function validatorRepair(program, diagnostics, source) {
  const checker = program.getTypeChecker(),
    file = program.getSourceFile(app)
  const edits = new Map()
  for (const d of diagnostics) {
    if (
      d.file !== file ||
      d.code !== 2345 ||
      !ts.flattenDiagnosticMessageText(d.messageText, ' ').includes('SetStateAction<string>')
    )
      continue
    let node = ts.getTokenAtPosition(file, d.start)
    while (node.parent && !ts.isCallExpression(node.parent)) node = node.parent
    const setter = node.parent
    if (!setter || !ts.isCallExpression(setter) || setter.arguments[0] !== node) continue
    let call = node
    if (ts.isIdentifier(call)) {
      const decl = checker.getSymbolAtLocation(call)?.valueDeclaration
      if (!decl || !ts.isVariableDeclaration(decl) || !decl.initializer) continue
      call = decl.initializer
    }
    if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) continue
    const fn = checker.getSymbolAtLocation(call.expression)?.valueDeclaration
    if (
      !fn ||
      !ts.isFunctionDeclaration(fn) ||
      !fn.body ||
      fn.type ||
      !/^validate/i.test(fn.name?.text || '')
    )
      continue
    const returns = []
    function visit(n) {
      if (ts.isFunctionLike(n)) return
      if (ts.isReturnStatement(n)) returns.push(n.expression)
      else ts.forEachChild(n, visit)
    }
    visit(fn.body)
    if (!returns.every((x) => x && (ts.isStringLiteral(x) || x.kind === ts.SyntaxKind.TrueKeyword))) continue
    const last = fn.body.statements.at(-1)
    if (
      !last ||
      !ts.isReturnStatement(last) ||
      !last.expression ||
      !ts.isStringLiteral(last.expression) ||
      last.expression.text !== '' ||
      !returns.some((x) => ts.isStringLiteral(x) && x.text)
    )
      continue
    for (const x of returns) if (x.kind === ts.SyntaxKind.TrueKeyword) edits.set(x.getStart(file), x.end)
  }
  if (!edits.size) return
  for (const [start, end] of [...edits].sort((a, b) => b[0] - a[0]))
    source = source.slice(0, start) + "''" + source.slice(end)
  return source
}
// Only TypeScript type positions are eligible. Never rewrite runtime bindings.
const reactTypes = new Set([
  'ReactNode',
  'ReactElement',
  'CSSProperties',
  'PropsWithChildren',
  'ComponentProps',
  'FC',
  'Dispatch',
  'SetStateAction',
  'RefObject',
  'MutableRefObject',
])
function repairTypes(sources, diagnostics) {
  const fixes = {}
  for (const [name, source] of Object.entries(sources)) {
    const edits = new Map()
    for (const d of diagnostics) {
      if (d.file?.fileName !== name || ![2304, 2305, 2459, 2724].includes(d.code)) continue
      const n = ts.getTokenAtPosition(d.file, d.start)
      if (!ts.isIdentifier(n) || !reactTypes.has(n.text)) continue
      if (d.code === 2304 && ts.isTypeReferenceNode(n.parent) && n.parent.typeName === n) {
        edits.set(n.getStart(), [n.end, 'React.' + n.text])
      } else if (ts.isImportSpecifier(n.parent)) {
        const spec = n.parent,
          bindings = spec.parent,
          clause = bindings.parent
        if ((!clause.isTypeOnly && !spec.isTypeOnly) || spec.propertyName || clause.name) continue
        const decl = clause.parent
        const remaining = bindings.elements.filter((x) => x !== spec).map((x) => x.getText())
        const keep = remaining.length
          ? 'import ' +
            (clause.isTypeOnly ? 'type ' : '') +
            '{' +
            remaining.join(', ') +
            '} from ' +
            decl.moduleSpecifier.getText() +
            ';'
          : ''
        if (!edits.has(decl.getStart()))
          edits.set(decl.getStart(), [decl.end, keep + 'type ' + n.text + ' = React.' + n.text + ';'])
      }
    }
    let next = source
    for (const [i, [end, replacement]] of [...edits].sort((a, b) => b[0] - a[0]))
      next = next.slice(0, i) + replacement + next.slice(end)
    if (next !== source) fixes[name] = next
  }
  return Object.keys(fixes).length ? fixes : null
}
// TS2367 仅在同一对象有唯一匹配的必填字符串枚举字段时修正。
// 不处理控制流收窄、宽字符串、可选字段、访问器或多义匹配。
function repairComparisons(program, diagnostics, sources) {
  const checker = program.getTypeChecker()
  const edits = new Map()
  const values = (type) =>
    type.isUnion() && type.types.every((t) => t.flags === ts.TypeFlags.StringLiteral)
      ? type.types.map((t) => t.value)
      : null
  for (const d of diagnostics) {
    if (d.code !== 2367 || !d.file || !Object.hasOwn(sources, d.file.fileName)) continue
    let node = ts.getTokenAtPosition(d.file, d.start)
    while (node && !ts.isBinaryExpression(node)) node = node.parent
    if (
      !node ||
      ![ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(
        node.operatorToken.kind,
      )
    )
      continue
    const [prop, literal] = ts.isStringLiteral(node.left) ? [node.right, node.left] : [node.left, node.right]
    if (
      !ts.isStringLiteral(literal) ||
      !ts.isPropertyAccessExpression(prop) ||
      prop.questionDotToken ||
      !ts.isIdentifier(prop.expression)
    )
      continue
    const obj = checker.getTypeAtLocation(prop.expression)
    if (!obj.isClassOrInterface() && !(obj.flags & ts.TypeFlags.Object)) continue
    const fields = checker.getPropertiesOfType(obj)
    const current = fields.find((f) => f.name === prop.name.text)
    const fieldValues = (f) => {
      const decl = f?.valueDeclaration
      if (
        !decl ||
        !ts.isPropertySignature(decl) ||
        !ts.isIdentifier(decl.name) ||
        decl.questionToken ||
        !decl.type
      )
        return null
      return values(checker.getTypeFromTypeNode(decl.type))
    }
    const original = fieldValues(current)
    const actual = values(checker.getTypeAtLocation(prop))
    if (
      !original ||
      !actual ||
      original.includes(literal.text) ||
      original.length !== actual.length ||
      !original.every((x) => actual.includes(x))
    )
      continue
    const matches = fields.filter((f) => fieldValues(f)?.includes(literal.text))
    if (matches.length !== 1) continue
    const file = d.file.fileName
    if (!edits.has(file)) edits.set(file, new Map())
    edits.get(file).set(prop.name.getStart(), [prop.name.end, matches[0].name])
  }
  if (!edits.size) return
  const fixes = {}
  for (const [name, changes] of edits) {
    let code = sources[name]
    for (const [start, [end, text]] of [...changes].sort((a, b) => b[0] - a[0]))
      code = code.slice(0, start) + text + code.slice(end)
    fixes[name] = code
  }
  return fixes
}
// 只接受直接转发同名 React 类型的别名。禁止把任意命名空间、运行时代码或外部导入视为类型。
const bridgeTypes = new Set([
  ...reactTypes,
  'FormEvent',
  'ChangeEvent',
  'MouseEvent',
  'KeyboardEvent',
  'FocusEvent',
  'SyntheticEvent',
  'PointerEvent',
  'DragEvent',
])
function isReactAlias(node) {
  if (
    !ts.isTypeAliasDeclaration(node) ||
    !bridgeTypes.has(node.name.text) ||
    node.modifiers?.length !== 1 ||
    node.modifiers[0].kind !== ts.SyntaxKind.ExportKeyword
  )
    return false
  const type = node.type
  if (
    !ts.isImportTypeNode(type) ||
    type.isTypeOf ||
    type.attributes ||
    !ts.isLiteralTypeNode(type.argument) ||
    !ts.isStringLiteral(type.argument.literal) ||
    type.argument.literal.text !== 'react' ||
    !type.qualifier ||
    !ts.isIdentifier(type.qualifier) ||
    type.qualifier.text !== node.name.text
  )
    return false
  const params = node.typeParameters ?? []
  const args = type.typeArguments ?? []
  return (
    params.length === args.length &&
    params.every(
      (p, i) =>
        !p.constraint &&
        !p.modifiers &&
        (!p.default || /^(?:Element|HTMLElement|HTML\w+Element)$/.test(p.default.getText())) &&
        ts.isTypeReferenceNode(args[i]) &&
        ts.isIdentifier(args[i].typeName) &&
        args[i].typeName.text === p.name.text &&
        !args[i].typeArguments,
    )
  )
}
// 仅识别纯 React 转发文件。整份文件必须匹配允许的别名与 Hook，其他动态导入仍拒绝。
function normalizeReactBridge(ast) {
  if (ast.parseDiagnostics.length || !ast.text.includes('import')) return
  const lines = ["import * as React from 'react'"]
  const first = ast.statements[0]
  if (
    ast.statements.length === 1 &&
    ts.isModuleDeclaration(first) &&
    first.flags & ts.NodeFlags.Namespace &&
    first.name.getText() === 'React' &&
    first.modifiers?.length === 1 &&
    first.modifiers[0].kind === ts.SyntaxKind.ExportKeyword &&
    first.body &&
    ts.isModuleBlock(first.body) &&
    first.body.statements.length &&
    first.body.statements.every(isReactAlias)
  ) {
    // 保留原文件和导出名，所有引用方继续使用本地沙箱已有的 React。
    return lines[0] + '\nexport { React }'
  }
  let bridge = false
  for (const node of ast.statements) {
    if (!node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return
    if (ts.isTypeAliasDeclaration(node)) {
      if (isReactAlias(node)) {
        lines.push(
          node.getText().slice(0, node.type.getStart() - node.getStart()) +
            'React.' +
            node.type.qualifier.getText() +
            node.getText().slice(node.type.qualifier.end - node.getStart()),
        )
        continue
      }
      const alias = node.getText()
      if (
        !/^export\s+type\s+\w+(?:<[^<>]+>)?\s*=\s*import\((?:'react'|"react")\)\.(?:ReactNode|CSSProperties|FormEvent|ChangeEvent|MouseEvent|ReactElement)(?:<\w+>)?;?$/.test(
          alias,
        )
      )
        return
      lines.push(alias.replace(/import\((?:'react'|"react")\)/, 'React'))
      continue
    }
    if (
      !ts.isVariableStatement(node) ||
      bridge ||
      node.declarationList.declarations.length !== 1 ||
      !(node.declarationList.flags & ts.NodeFlags.Const)
    )
      return
    const decl = node.declarationList.declarations[0]
    const obj = decl.initializer
    if (
      decl.name.getText() !== 'React' ||
      decl.type ||
      !obj ||
      !ts.isObjectLiteralExpression(obj) ||
      !obj.properties.length
    )
      return
    for (const item of obj.properties) {
      if (
        !ts.isPropertyAssignment(item) ||
        !/^use(State|Memo|Effect|Callback|Ref|Reducer|Context|Id)$/.test(item.name.getText())
      )
        return
      const init = item.initializer.getText()
      if (init !== "import('react')." + item.name.text && init !== 'import("react").' + item.name.text) return
    }
    bridge = true
    lines.push('export { React }')
  }
  if (bridge || (ast.statements.length && ast.statements.every(isReactAlias))) return lines.join('\n')
}

// 表单包装器的 children 可以为空或为文本；仅在已有空字符串回退时加元素检查。
function repairChildId(program, diagnostics, sources) {
  const checker = program.getTypeChecker()
  for (const d of diagnostics) {
    if (d.code !== 2339 || !d.file || !Object.hasOwn(sources, d.file.fileName)) continue
    const token = ts.getTokenAtPosition(d.file, d.start)
    const props = token.parent
    if (
      token.getText() !== 'props' ||
      !ts.isPropertyAccessExpression(props) ||
      !ts.isIdentifier(props.expression) ||
      props.expression.text !== 'children'
    )
      continue
    const id = props.parent
    if (!ts.isPropertyAccessExpression(id) || id.name.text !== 'id') continue
    const fallback = id.parent
    if (
      !ts.isBinaryExpression(fallback) ||
      fallback.left !== id ||
      fallback.operatorToken.kind !== ts.SyntaxKind.BarBarToken ||
      !ts.isStringLiteral(fallback.right) ||
      fallback.right.text !== ''
    )
      continue
    const type = checker.getTypeAtLocation(props.expression)
    if (
      type.aliasSymbol?.name !== 'ReactNode' ||
      !type.isUnion() ||
      !type.types.some((t) => t.symbol?.name === 'ReactElement')
    )
      continue
    const name = d.file.fileName
    const next =
      sources[name].slice(0, id.getStart()) +
      "(React.isValidElement<{id?: unknown}>(children) ? children.props.id : '')" +
      sources[name].slice(id.end)
    return { [name]: next }
  }
}

export { validatorRepair, reactTypes, repairTypes, repairComparisons, normalizeReactBridge, repairChildId }
