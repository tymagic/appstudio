// 编译与源码边界检查只接受虚拟文件，不启动浏览器。
import { posix } from 'node:path'
import ts from 'typescript'
import { ENTRY as app, validateFiles, blockedGlobals } from '../../project-contract.mjs'
import {
  validatorRepair,
  reactTypes,
  repairTypes,
  repairComparisons,
  normalizeReactBridge,
  repairChildId,
} from './repairs.mjs'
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

export { compile, detachedHosts }
