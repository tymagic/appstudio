// 对不可信工程先检查模块边界，再执行类型检查、编译与隔离浏览器验收。
import http from 'node:http'
import { posix } from 'node:path'
import ts from 'typescript'
import { chromium } from 'playwright-core'
import { parseActions } from './acceptance.mjs'
import { shell } from './frame-html.mjs'
import { rmSync } from 'node:fs'
const socket = process.env.CHECK_SOCKET
import { ENTRY as app, validateFiles, blockedGlobals } from './project-contract.mjs'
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
// 只改写数组遍历、补齐长度等形态。保留原判断、更新与 continue 语义，超限显式失败。
function boundedIterations(ast) {
  const edits = []
  let guard = '__studioIterations'
  let suffix = 0
  while (ast.text.includes(guard)) guard = '__studioIterations' + ++suffix
  function lengthOf(node) {
    return (
      ts.isPropertyAccessExpression(node) && node.name.text === 'length' && ts.isIdentifier(node.expression)
    )
  }
  function inspect(node) {
    if (
      ts.isWhileStatement(node) &&
      (ts.isBlock(node.statement) || ts.isExpressionStatement(node.statement))
    ) {
      const expr = node.expression
      if (
        ts.isBinaryExpression(expr) &&
        expr.operatorToken.kind === ts.SyntaxKind.LessThanToken &&
        ((ts.isIdentifier(expr.left) && lengthOf(expr.right)) ||
          (lengthOf(expr.left) && (ts.isIdentifier(expr.right) || ts.isNumericLiteral(expr.right))))
      ) {
        // 单语句也必须包入循环体，避免误移到循环外或破坏外层 else。
        const block = ts.isBlock(node.statement)
        edits.push({
          start: node.getStart(),
          end: node.statement.getStart() + (block ? 1 : 0),
          text:
            'for (let ' +
            guard +
            ' = 0; ' +
            expr.getText() +
            '; ' +
            guard +
            '++) { if (' +
            guard +
            ' >= 100000) throw new Error("迭代次数超限");',
        })
        if (!block) edits.push({ start: node.statement.end, end: node.statement.end, text: '}' })
      }
    }
    ts.forEachChild(node, inspect)
  }
  inspect(ast)
  if (!edits.length) return
  let text = ast.text
  for (const edit of edits.reverse()) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  return text
}
// 仅检查实际语法节点与浏览器全局绑定。文案、注释、业务字段和同名局部函数不参与关键字匹配。
function checkBrowserAccess(program, names) {
  const checker = program.getTypeChecker()
  const blocked = new Set(blockedGlobals)
  for (const name of names) {
    const file = program.getSourceFile(name)
    function stop(node, reason) {
      const pos = file.getLineAndCharacterOfPosition(node.getStart())
      throw Error(name + ':' + (pos.line + 1) + ':' + (pos.character + 1) + ' · ' + reason)
    }
    function inspect(node) {
      if (ts.isTypeNode(node)) return
      if (ts.isWhileStatement(node) || ts.isDoStatement(node)) stop(node, '请使用有界迭代')
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText()
        if (/^(iframe|script|object|embed|link|meta|base)$/.test(tag)) stop(node, '沙箱不支持元素 ' + tag)
        for (const attr of node.attributes.properties) {
          if (!ts.isJsxAttribute(attr)) continue
          if (attr.name.getText() === 'dangerouslySetInnerHTML') stop(attr, '请使用 React 文本节点')
          if (
            tag === 'a' &&
            attr.name.getText() === 'href' &&
            !(
              attr.initializer &&
              ts.isStringLiteral(attr.initializer) &&
              attr.initializer.text.startsWith('#')
            )
          )
            stop(attr, '链接仅支持页内锚点')
        }
      }
      if (ts.isIdentifier(node) && blocked.has(node.text)) {
        const symbol = ts.isShorthandPropertyAssignment(node.parent)
          ? checker.getShorthandAssignmentValueSymbol(node.parent)
          : checker.getSymbolAtLocation(node)
        if (symbol?.declarations?.some((d) => program.isSourceFileDefaultLibrary(d.getSourceFile())))
          stop(node, '沙箱不支持浏览器接口 ' + node.text + '，请改用本地状态')
      }
      ts.forEachChild(node, inspect)
    }
    inspect(file)
  }
}
// 先按真实 AST 建图。仅隔离入口不可达、且明确属于宿主挂载的文件，不按名称删除业务模块。
function detachedHosts(files) {
  const sources = { ...files }
  for (const field of ['preflight', 'smoke', 'autoRepair', 'steps', 'inputs']) delete sources[field]
  validateFiles(sources)
  const names = Object.keys(sources).filter((n) => n !== 'style.css')
  const modules = new Map(names.map((n) => ['./' + n.split('.')[0], n]))
  // 仅重写静态导入语法节点，保留注释与字符串。解析范围严格限于本次输入中的虚拟文件。
  const paths = new Map(files.preflight.paths)
  const originals = new Map([...paths].map(([path, name]) => [name, path]))
  const rewrites = {}
  function resolveImport(name, spec) {
    if (!/^(?:\.{1,2}|@)\//.test(spec)) return spec
    const dir = posix.dirname(originals.get(name) || name)
    const path = spec.startsWith('@/') ? posix.join('src', spec.slice(2)) : posix.join(dir, spec)
    if (path === '..' || path.startsWith('../') || posix.isAbsolute(path)) return spec
    const direct = paths.get(path)
    if (direct === 'style.css') return './style.css'
    const base = path.replace(/\.[jt]sx?$/i, '')
    const choices = [base, base + '/index']
      .flatMap((p) => ['.ts', '.tsx', '.js', '.jsx'].map((ext) => paths.get(p + ext)))
      .filter(Boolean)
    const target = direct || (choices.length === 1 ? choices[0] : null)
    return target ? './' + target.split('.')[0] : spec
  }
  const graph = new Map()
  const hosts = new Set()
  for (const name of names) {
    const ast = ts.createSourceFile(name, sources[name], ts.ScriptTarget.Latest, true)
    const deps = []
    const edits = []
    for (const stmt of ast.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue
      const path = resolveImport(name, stmt.moduleSpecifier.text)
      if (path !== stmt.moduleSpecifier.text)
        edits.push({ start: stmt.moduleSpecifier.getStart() + 1, end: stmt.moduleSpecifier.end - 1, path })
      const target = modules.get(path)
      if (target) deps.push(target)
      if (target === app || /^react-dom(?:\/client)?$/.test(path)) hosts.add(name)
    }
    if (
      /^(main|index|bootstrap|entry|client|root)\.tsx?$/i.test(name) &&
      /\b(?:createRoot|hydrateRoot|ReactDOM)\b/.test(sources[name])
    )
      hosts.add(name)
    if (edits.length) {
      let text = sources[name]
      for (const { start, end, path } of edits.reverse()) text = text.slice(0, start) + path + text.slice(end)
      rewrites[name] = text
    }
    graph.set(name, deps)
  }
  const live = new Set()
  function visit(name) {
    if (live.has(name)) return
    live.add(name)
    graph.get(name).forEach(visit)
  }
  visit(app)
  return { detached: [...hosts].filter((n) => !live.has(n)), rewrites }
}
function compile(files) {
  const source = files[app],
    css = files['style.css']
  // 验证参数与源码通过同一条消息送达，先剥离元数据再校验文件名。
  const sources = { ...files }
  const autoRepair = sources.autoRepair
  delete sources.smoke
  delete sources.autoRepair
  delete sources.steps
  delete sources.inputs
  const names = Object.keys(sources).filter((n) => n !== 'style.css')
  const multi = names.length > 1
  validateFiles(sources)
  const empty = Object.keys(sources).find((name) => !sources[name].trim())
  if (empty) throw Error(empty + ' 文件内容为空，请保留完整模块')
  const modules = new Map(names.map((n) => ['./' + n.split('.')[0], n]))
  const graph = new Map()
  // 同一轮收集各文件互不依赖的导入修正，避免模块数量消耗本地复验轮数。
  const importFixes = {}
  const kinds = new Set()
  for (const name of names) {
    const text = sources[name]
    const ast = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true)
    // 编译指令必须在创建 TypeScript Program 前拦截，避免解析外部声明。
    if (
      ast.referencedFiles.length ||
      ast.typeReferenceDirectives.length ||
      ast.libReferenceDirectives.length ||
      ast.hasNoDefaultLib ||
      ast.commentDirectives?.length ||
      ast.checkJsDirective?.enabled === false
    )
      throw Error(name + ' 禁止引用外部声明或关闭类型检查')
    if (autoRepair) {
      // 沙箱已单独注入本工程的 style.css，仅移除同一文件的重复副作用导入。
      const styles = ast.statements.filter(
        (n) =>
          ts.isImportDeclaration(n) &&
          !n.importClause &&
          !n.attributes &&
          n.moduleSpecifier.text === './style.css',
      )
      if (styles.length) {
        let next = text
        for (const item of styles.reverse()) next = next.slice(0, item.getStart()) + next.slice(item.end)
        if (!next.trim()) throw Error(name + ' 仅含重复样式导入，请保留有效模块')
        importFixes[name] = next
        kinds.add('重复样式引入')
        continue
      }
      const bounded = boundedIterations(ast)
      if (bounded) {
        importFixes[name] = bounded
        kinds.add('有界数组迭代')
        continue
      }
      const bridge = normalizeReactBridge(ast)
      if (bridge) {
        importFixes[name] = bridge
        kinds.add('React 静态引用')
        continue
      }
      const imports = ast.statements.filter(
        (n) =>
          ts.isImportDeclaration(n) &&
          n.moduleSpecifier.text === 'react' &&
          n.importClause?.isTypeOnly &&
          !n.importClause.name &&
          ts.isNamedImports(n.importClause.namedBindings) &&
          n.importClause.namedBindings.elements.every((e) => !e.propertyName && reactTypes.has(e.name.text)),
      )
      if (imports.length) {
        let next = text
        for (const decl of imports.reverse()) {
          const aliases = decl.importClause.namedBindings.elements
            .map((e) => 'type ' + e.name.text + ' = React.' + e.name.text + ';')
            .join('\n')
          next = next.slice(0, decl.getStart()) + aliases + next.slice(decl.end)
        }
        importFixes[name] = next
        kinds.add('React 类型引用')
        continue
      }
    }
    const deps = []
    function inspect(node) {
      if (ts.isImportDeclaration(node)) {
        if (node.moduleSpecifier.text === 'react' && node.importClause && !node.attributes) return
        const target = modules.get(node.moduleSpecifier.text)
        if (!target || !node.importClause || node.attributes) throw Error(name + ' 只允许静态导入工程内模块')
        deps.push(target)
      }
      if (
        ts.isImportEqualsDeclaration(node) ||
        ts.isImportTypeNode(node) ||
        node.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isExportDeclaration(node) && node.moduleSpecifier) ||
        ts.isModuleDeclaration(node) ||
        node.kind === ts.SyntaxKind.DeclareKeyword
      )
        throw Error(name + ' 禁止动态加载、外部引用或环境声明')
      if (multi && node.kind === ts.SyntaxKind.AnyKeyword) throw Error(name + ' 请使用明确类型，禁止 any')
      ts.forEachChild(node, inspect)
    }
    inspect(ast)
    graph.set(name, deps)
  }
  if (kinds.size) return { typeFixes: importFixes, fixKind: [...kinds].join('、') }
  const order = [],
    stack = new Set()
  function visit(n) {
    if (stack.has(n)) throw Error(n + ' 存在循环引用')
    if (order.includes(n)) return
    stack.add(n)
    graph.get(n).forEach(visit)
    stack.delete(n)
    order.push(n)
  }
  visit(app)
  if (order.length !== names.length)
    throw Error(
      names.filter((n) => !order.includes(n)).join('、') +
        ' 未从 App.tsx 引用，请在业务调用方导入并使用对应功能，禁止挂载第二入口',
    )
  const opts = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.React,
    types: ['react'],
    skipLibCheck: true,
    noEmitOnError: true,
    strict: multi,
    allowUmdGlobalAccess: true,
    esModuleInterop: true,
  }
  const host = ts.createCompilerHost(opts),
    read = host.readFile
  host.readFile = (name) => (names.includes(name) ? sources[name] : read(name))
  host.resolveModuleNames = (list) =>
    list.map((spec) => {
      if (spec === 'react')
        return ts.resolveModuleName('react', process.cwd() + '/App.tsx', opts, host).resolvedModule
      const file = modules.get(spec)
      return file
        ? { resolvedFileName: file, extension: file.endsWith('tsx') ? ts.Extension.Tsx : ts.Extension.Ts }
        : undefined
    })
  const program = ts.createProgram(names, opts, host)
  checkBrowserAccess(program, names)
  const output = new Map()
  const result = program.emit(undefined, (filename, code) => {
    if (filename.endsWith('.js')) output.set('./' + filename.slice(0, -3), code)
  })
  if (!output.size || result.emitSkipped) {
    const diagnostics = ts.getPreEmitDiagnostics(program)
    const typeFixes = autoRepair && repairTypes(sources, diagnostics)
    if (typeFixes) return { typeFixes }
    const comparisons = autoRepair && repairComparisons(program, diagnostics, sources)
    if (comparisons) return { typeFixes: comparisons, fixKind: 'TS2367 枚举字段比较' }
    const child = autoRepair && repairChildId(program, diagnostics, sources)
    if (child) return { typeFixes: child, fixKind: 'React 子元素类型保护' }
    const fixed = files.autoRepair && validatorRepair(program, diagnostics, source)
    if (fixed) {
      const next = compile({ ...files, [app]: fixed, autoRepair: false })
      return { ...next, corrected: fixed }
    }
    throw Error(
      diagnostics
        .slice(0, 5)
        .map((d) => {
          const pos = d.file?.getLineAndCharacterOfPosition(d.start)
          return (
            'TS' +
            d.code +
            (pos ? ' ' + d.file.fileName + ':' + (pos.line + 1) + ':' + (pos.character + 1) : '') +
            ' ' +
            ts.flattenDiagnosticMessageText(d.messageText, ' ')
          )
        })
        .join('; ')
        .slice(0, 600) || '无法生成 JS',
    )
  }
  const parts = [
    'const localModules=Object.create(null);localModules.react=React;const loadLocal=id=>localModules[id];',
  ]
  for (const name of order) {
    const key = './' + name.split('.')[0],
      code = output.get(key)
    if (!code) throw Error(name + ' 编译结果缺失')
    const entry = name === app
    const prefix = entry ? 'const App=' : 'localModules[' + JSON.stringify(key) + ']='
    parts.push(
      prefix +
        '((exports,require)=>{\n' +
        code +
        '\nreturn ' +
        (entry ? 'App' : 'exports') +
        ';})({},loadLocal);',
    )
  }
  return { js: parts.join('\n'), css }
}
// 优先点击可访问名称完全匹配的按钮，避免把同名标题或说明当成可操作控件。
async function control(frame, name) {
  const button = frame.getByRole('button', { name, exact: true }).first()
  if (await button.isVisible()) return button
  const exact = frame.getByText(name, { exact: true }).first()
  return (await exact.isVisible()) ? exact : frame.getByText(name).first()
}

// 仅匹配可见且唯一的控件。旧协议允许通过“填写”选择下拉选项。
async function fieldFor(scope, label) {
  const visible = scope.locator('input:visible,textarea:visible,select:visible')
  // 包裹 select 的 label 可能拼入所有选项文字。按浏览器可访问名称合并候选，重复字段仍须报错。
  const labelled = (name) => {
    const match = { name, exact: true }
    return scope
      .getByLabel(name, { exact: true })
      .or(scope.getByRole('combobox', match))
      .or(scope.getByRole('listbox', match))
      .and(visible)
  }
  const exact = labelled(label)
  if (await exact.count()) return exact
  const escaped = label.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')
  return labelled(new RegExp('^' + escaped + '(?:\\s|\\*|必填|$)'))
}
async function fillControl(frame, action) {
  const { name, value, kind } = action
  const field = await fieldFor(frame, name)
  const timeout = 1800
  const tag = await field.evaluate((el) => el.tagName, undefined, { timeout })
  if (tag !== 'SELECT') {
    if (kind === '选择') throw Error('目标不是下拉框')
    return field.fill(value, { timeout })
  }
  const options = await field.locator('option').evaluateAll((list) =>
    list.map((o) => ({
      label: o.label.trim(),
      value: o.value,
      disabled: o.matches(':disabled'),
      index: o.index,
    })),
  )
  const exact = options.filter((o) => o.label === value)
  const matches = exact.length ? exact : options.filter((o) => o.value === value)
  if (matches.length !== 1 || matches[0].disabled) throw Error('选项缺失或不唯一')
  await field.selectOption({ index: matches[0].index }, { timeout })
  if ((await field.inputValue({ timeout })) !== matches[0].value) throw Error('选项未生效')
  return matches[0].label
}

// 只有后续字段及提交按钮唯一、同属一个可见表单时才认为首屏已经处于目标状态。
// 缺失字段、重复名称、隐藏的入口或普通业务按钮均不可自动跳过。
async function formReady(frame, actions) {
  const entry = actions[0].name
  if (
    (await frame.getByRole('button', { name: entry, exact: true, includeHidden: true }).count()) ||
    (await frame.getByText(entry, { exact: true }).count())
  )
    return false
  const submit = frame.getByRole('button', { name: actions.at(-1).name, exact: true })
  if ((await submit.count()) !== 1 || !(await submit.evaluate((el) => el.type === 'submit'))) return false
  const form = submit.locator('xpath=ancestor::form[1]')
  if ((await form.count()) !== 1) return false
  for (const action of actions.slice(1, -1)) {
    const field = await fieldFor(frame, action.name)
    if ((await field.count()) !== 1 || (await (await fieldFor(form, action.name)).count()) !== 1) return false
    if (action.kind === '选择' && !(await field.evaluate((el) => el.tagName === 'SELECT'))) return false
  }
  return true
}

// 只从当前提交表单的必填、空白数值控件推导演示输入，不覆盖模型已给定的值。
async function missingNumbers(target, actions) {
  const form = target.locator('xpath=ancestor::form[1]')
  const missing = await form.locator('input[type=number]:visible:enabled').evaluateAll((nodes) =>
    nodes.flatMap((el) => {
      const label = el.labels?.[0]
      const caption = label?.querySelector('span')?.innerText || label?.innerText || ''
      const name = (el.getAttribute('aria-label') || caption.split(/必填|\*|\n/)[0]).trim()
      if (
        el.value ||
        el.readOnly ||
        !name ||
        !(el.required || el.getAttribute('aria-required') === 'true' || /必填|\*/.test(caption))
      )
        return []
      const value = el.min || '1'
      const probe = el.cloneNode()
      probe.value = value
      return probe.value && probe.validity.valid ? [{ name, value }] : []
    }),
  )
  const extra = []
  for (const { name, value } of missing) {
    if (actions.some((a) => a.name === name) || /[=＝:：>|｜\r\n]/.test(name)) continue
    const text = '填写:' + name + '=' + value
    if (text.length <= 40 && (await (await fieldFor(form, name)).count()) === 1)
      extra.push({ name, value, text, kind: '填写' })
  }
  return extra
}

// 旧计划可能遗漏必填标题。仅复用同一表单首个已选示例，不读取预期结果作为输入。
async function completeTitle(target, sample) {
  if (!sample || sample.length > 24) return false
  const form = target.locator('xpath=ancestor::form[1]')
  const title = form.locator('input[name="title"]:visible')
  if ((await title.count()) !== 1 || (await title.inputValue())) return false
  const required = await title.evaluate(
    (el) =>
      el.required ||
      el.getAttribute('aria-required') === 'true' ||
      Array.from(el.labels || []).some((l) => l.querySelector('[aria-label="必填"]')),
  )
  if (!required) return false
  await title.fill(sample, { timeout: 1200 })
  return true
}
// 兼容旧的单步表单验收。仅在发现同一动作的提交按钮时补齐可识别的演示字段。
async function finishLegacyForm(frame, action, expected) {
  if (!expected.includes('成功') || (await frame.getByText(expected).first().isVisible())) return
  const submit = frame.getByRole('button', { name: '提交' + action, exact: true })
  if ((await submit.count()) !== 1 || !(await submit.isVisible())) return
  const name = frame.getByRole('textbox', { name: /昵称|姓名/ }).first()
  const quantity = frame.getByLabel(/数量/).and(frame.locator('input')).first()
  if (!(await name.isVisible()) && !(await quantity.isVisible())) return
  for (const [field, value] of [
    [name, '演示用户'],
    [quantity, '1'],
  ]) {
    if ((await field.isVisible()) && !(await field.inputValue({ timeout: 800 }))) {
      await field.fill(value, { timeout: 1000 })
    }
  }
  await submit.click({ timeout: 1500 })
}

// 只返回可见控件的标签，不采集输入值、页面源码或浏览器存储。
async function controlsHint(frame) {
  const names = await frame
    .locator('button:visible,input:visible,textarea:visible,select:visible,[role=button]:visible')
    .evaluateAll((nodes) =>
      nodes
        .slice(0, 16)
        .map((node) => {
          const isField = node.matches('input,textarea,select')
          const related = node.labels?.[0]?.cloneNode(true)
          related?.querySelectorAll('input,textarea,select,small').forEach((n) => n.remove())
          const label = node.getAttribute('aria-label') || (isField ? related?.textContent : node.textContent)
          return (
            label &&
            (node.tagName === 'SELECT' ? '选择:' : isField ? '填写:' : '点击:') +
              label.replace(/\s+/g, ' ').trim().slice(0, 32)
          )
        })
        .filter(Boolean),
    )
  return names.length ? ' · 可见控件 ' + names.join('、').slice(0, 350) : ''
}

// 交互诊断与构建错误分开传递，避免依据应用生成的报错文案放行。
class InteractionMismatch extends Error {}
// 只观察业务区域，焦点、滚动和页面外的提示文字都不能代替操作结果。
function surface(frame) {
  return frame.locator('[data-interactive]:visible, [role="grid"]:visible').first()
}
async function snapshotSurface(area) {
  if (!(await area.isVisible())) throw new InteractionMismatch('没有可见的交互区域')
  return area.evaluate(
    (el) =>
      JSON.stringify([
        el.innerText,
        Array.from(
          el.querySelectorAll(
            '[aria-selected],[aria-checked],[aria-valuenow],input,select,img,[role=gridcell]',
          ),
        )
          .slice(0, 300)
          .map((n) => [
            n.getAttribute('aria-selected'),
            n.getAttribute('aria-checked'),
            n.getAttribute('aria-valuenow'),
            n.value,
            n.checked,
            n.getAttribute('src'),
            n.getAttribute('aria-label'),
          ]),
      ]),
    undefined,
    { timeout: 900 },
  )
}
// 触控通过 Chromium 发出真实触点，浏览器自行决定触发 pointer、touch 或页面滚动。
async function performMotion(frame, action) {
  const page = frame.page()
  if (action.kind === '按键') {
    await page.keyboard.press('Arrow' + action.name)
  } else {
    const area = surface(frame)
    await area.scrollIntoViewIfNeeded({ timeout: 1100 })
    const box = await area.boundingBox({ timeout: 900 })
    if (!box) throw new InteractionMismatch('触控区域不可见')
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    const dx = ({ Right: 1, Left: -1 }[action.name] || 0) * Math.min(box.width * 0.32, 90)
    const dy = ({ Down: 1, Up: -1 }[action.name] || 0) * Math.min(box.height * 0.32, 90)
    const session = await page.context().newCDPSession(page)
    try {
      for (const t of [0, 0.45, 1])
        await session.send('Input.dispatchTouchEvent', {
          type: t ? 'touchMove' : 'touchStart',
          touchPoints: [{ x: x + t * dx, y: y + t * dy }],
        })
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally {
      await session.detach()
    }
  }
  await page.waitForTimeout(100)
}
// 从用户需求和实际界面独立获得输入承诺，避免模型只验证重置按钮。各输入方式单独判定。
async function auditInputs(frame, inputs) {
  const area = surface(frame)
  const visible = await frame.locator('body').innerText({ timeout: 1000 })
  const required = new Set(inputs)
  if (/方向键|箭头键/.test(visible)) required.add('按键')
  if (/滑动|滑屏|轻扫|左右滑/.test(visible)) required.add('滑动')
  if (!required.size) return
  if (!(await area.isVisible())) throw new InteractionMismatch('未找到可验证的交互区域，请手动确认输入方式')
  const results = []
  for (const kind of required) {
    let changed = false
    for (const name of ['Left', 'Right', 'Up', 'Down']) {
      const before = await snapshotSurface(area)
      await performMotion(frame, { kind, name })
      if (before !== (await snapshotSurface(area))) {
        changed = true
        break
      }
    }
    results.push({ kind, changed })
  }
  return results
}
async function checkInteraction(frame, files, compiled) {
  if (files.smoke) {
    const [path, expected] = files.smoke
    const actions = parseActions(path)
    if (!actions) throw new InteractionMismatch('验收路径无效')
    if (files.smoke[2] === 'form-entry' && (await formReady(frame, actions))) actions.shift()
    const click = actions[0].name
    const executed = []
    const heading =
      files.smoke[2] === 'heading'
        ? frame.getByRole('heading', { name: expected, level: 1, exact: true })
        : null
    if (heading && (await heading.first().isVisible()))
      throw new InteractionMismatch('目标标题在导航前已存在')
    const trigger = heading
      ? frame.getByRole('button', { name: click, exact: true })
      : await control(frame, click)
    if (
      actions[0].kind === '点击' &&
      !(await trigger.isVisible()) &&
      /^(去结算|确认订单|立即结算)$/.test(click)
    ) {
      // A checkout action needs a populated cart. Only interact with the isolated demo.
      const product = frame
        .locator(
          'button.productCard,button.product-card,[data-product-id],button:has-text("选规格"),button:has-text("选购")',
        )
        .first()
      if (await product.isVisible()) await product.click({ timeout: 1600 })
      const add = frame.getByRole('button', { name: /加入购物|加购|^加入\s*[·¥]|放入购物/ }).first()
      await add.click({ timeout: 1700 }).catch(() => {
        throw new InteractionMismatch('未能完成商品加购')
      })
      if (!(await trigger.isVisible())) {
        const cart = frame.getByRole('button', { name: /购物袋|购物车/ }).first()
        await cart.click({ timeout: 1500 }).catch(() => {
          throw new InteractionMismatch('未能打开购物车')
        })
      }
    }
    // 前后使用同一组可见候选。否则包含成功文案的常驻说明也会被当作新增结果。
    const outcome = (
      heading ??
      (/^(订单确认|确认订单)$/.test(expected)
        ? frame.getByText(/^(确认订单|订单确认)$/)
        : frame.getByText(expected))
    ).filter({ visible: true })
    const compareRegion = expected === '区域变化'
    let beforeRegion,
      groupChanged = false
    let baseline = await outcome.count()
    let sample
    if (
      baseline &&
      actions.length === 1 &&
      (await frame.getByText(expected, { exact: true }).filter({ visible: true }).count())
    )
      throw new InteractionMismatch('验收结果在操作前已存在，请使用操作后新增的状态')
    for (const [i, action] of actions.entries()) {
      try {
        const motion = action.kind === '按键' || action.kind === '滑动'
        if (compareRegion && (motion || i === actions.length - 1)) {
          if (!motion || actions[i - 1]?.kind !== action.kind) groupChanged = false
          beforeRegion = await snapshotSurface(surface(frame))
        }
        if (action.kind === '按键' || action.kind === '滑动') {
          await performMotion(frame, action)
        } else if (action.kind !== '点击') {
          const selected = await fillControl(frame, action)
          if (selected && !sample) sample = selected
        } else {
          const target = i === 0 ? trigger : await control(frame, action.name)
          if (!heading && i === actions.length - 1 && i > 0) {
            if (await completeTitle(target, sample)) compiled.completedTitle = true
            if (files.autoRepair && actions.some((a) => a.kind !== '点击')) {
              for (const extra of await missingNumbers(target, actions)) {
                await fillControl(frame, extra)
                executed.push(extra.text)
              }
            }
            baseline = await outcome.count()
          }
          await target.click({ timeout: 2000 })
        }
        if (compareRegion && (motion || i === actions.length - 1)) {
          // 连续反向操作可能回到起点，记录中间变化。点击允许异步更新后再判定。
          if (!motion) await frame.page().waitForTimeout(180)
          if (beforeRegion !== (await snapshotSurface(surface(frame)))) groupChanged = true
          if (!groupChanged && (!motion || actions[i + 1]?.kind !== action.kind)) {
            if (action.kind === '点击') compiled.actionFailure = '点击后交互区域未变化'
            throw new InteractionMismatch(action.kind + '后交互区域未变化')
          }
        }
        executed.push(action.text)
      } catch (error) {
        if (error instanceof InteractionMismatch) throw error
        throw new InteractionMismatch(
          '未能操作 ' + action.name + '（第 ' + (i + 1) + ' 步）' + (await controlsHint(frame)),
        )
      }
    }
    if (executed.join('>') !== path) compiled.executedPath = executed.join('>')
    if (compareRegion) return
    if (!heading && actions.length === 1 && actions[0].kind === '点击')
      await finishLegacyForm(frame, click, expected)
    await outcome
      .nth(baseline)
      .waitFor({ timeout: 2400 })
      .catch(async () => {
        throw new InteractionMismatch('操作后未出现 ' + expected + (await controlsHint(frame)))
      })
  } else {
    const b = frame.getByRole('button').first()
    if ((await b.count()) && (await b.isEnabled())) await b.click({ timeout: 1800 })
  }
}

async function verify(files) {
  if (files.preflight) return detachedHosts(files)
  const compiled = compile(files)
  if (compiled.typeFixes) return compiled
  const linux = process.platform === 'linux'
  const binary = linux ? (await import('@sparticuz/chromium')).default : null
  const browser = await chromium.launch({
    executablePath: linux
      ? await binary.executablePath()
      : process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    args: linux
      ? ['--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', '--disable-software-rasterizer']
      : [],
    timeout: 9000,
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      offline: true,
      hasTouch: true,
    })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message.slice(0, 160)))
    await page.route('**/*', (route) => route.abort())
    async function mount() {
      await page.setContent('<iframe sandbox="allow-scripts" style="width:390px;height:844px"></iframe>')
      await page.evaluate(
        ({ html, compiled }) =>
          new Promise((resolve) => {
            const f = document.querySelector('iframe')
            f.onload = () => {
              const c = new MessageChannel()
              f.contentWindow.postMessage(compiled, '*', [c.port2])
              resolve()
            }
            f.srcdoc = html
          }),
        { html: shell(), compiled },
      )
      const frame = page.frames()[1]
      await frame
        .locator('#root > *')
        .first()
        .waitFor({ timeout: 3000 })
        .catch(() => {
          throw Error(errors[0] || 'App 未渲染')
        })
      if (/\b(?:keydown|keyup|onKeyDown|onKeyUp)\b/.test(compiled.js)) await page.locator('iframe').focus()
      return frame
    }
    const frame = await mount()
    if (files.steps?.length) {
      for (const [action, text] of files.steps) {
        const el = frame.getByText(text, { exact: action !== 'prefix' }).first()
        if (action === 'see') await el.waitFor({ timeout: 1900 })
        else await el.click({ timeout: 1900 })
      }
    } else {
      try {
        await checkInteraction(frame, files, compiled)
      } catch (err) {
        // 只豁免自动操作或断言不匹配。页面异常、空白输出以及验证器故障仍然阻断交付。
        if (err instanceof InteractionMismatch) compiled.interactionWarning = err.message.slice(0, 500)
        else if (err.name === 'TimeoutError') compiled.interactionWarning = '等待页面控件超时'
        else if (/strict mode violation/.test(err.message))
          compiled.interactionWarning = '无法唯一定位页面控件'
        else throw err
      }
    }
    await page.waitForTimeout(200)
    if (errors.length) throw Error(errors[0])
    if (
      !(await frame.locator('#root').innerText({ timeout: 1200 })) &&
      !(await frame.locator('canvas,svg').count())
    )
      throw Error('页面为空')
    // 副路径在新 iframe 验证，主路径点击或重置不能替它制造成功结果。
    if (
      !files.steps &&
      (files.inputs?.length ||
        Object.values(files).some(
          (src) => typeof src === 'string' && /方向键|箭头键|滑动|滑屏|轻扫|左右滑/.test(src),
        ))
    ) {
      try {
        const results = await auditInputs(await mount(), files.inputs || [])
        if (results) {
          compiled.inputResults = results
          const missing = results.filter((x) => !x.changed).map((x) => x.kind)
          if (missing.length)
            compiled.interactionWarning = [missing.join('、') + '未改变交互区域', compiled.interactionWarning]
              .filter(Boolean)
              .join(' · ')
        }
      } catch (error) {
        if (!(error instanceof InteractionMismatch) && error.name !== 'TimeoutError') throw error
        compiled.interactionWarning ||=
          error instanceof InteractionMismatch ? error.message : '未能完成输入方式复验'
      }
      if (errors.length) throw Error(errors[0])
    }
    return compiled
  } finally {
    await browser.close()
  }
}
if (socket) {
  rmSync(socket, { force: true })
  let busy = false
  http
    .createServer(async (req, res) => {
      if (busy) {
        res.writeHead(429)
        return res.end('{}')
      }
      busy = true
      const timer = setTimeout(() => process.exit(1), 24000)
      try {
        let raw = ''
        req.setEncoding('utf8')
        for await (const c of req) {
          raw += c
          if (raw.length > 90000) throw Error('请求过大')
        }
        res.end(JSON.stringify(await verify(JSON.parse(raw))))
      } catch (err) {
        res.end(JSON.stringify({ error: err.message.slice(0, 600) }))
      } finally {
        clearTimeout(timer)
        busy = false
      }
    })
    .listen(socket)
} else {
  try {
    // Windows 管道的大输入可能分块到达，不能同步等待发送端关闭。
    process.stdin.setEncoding('utf8')
    let raw = ''
    for await (const chunk of process.stdin) raw += chunk
    console.log(JSON.stringify(await verify(JSON.parse(raw))))
  } catch (e) {
    console.log(JSON.stringify({ error: e.message }))
  }
}
