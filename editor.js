// 每个文件独立维护 Monaco 模型。程序写入与用户编辑必须区分，避免触发重复保存。
import 'monaco-editor/esm/vs/editor/contrib/find/browser/findController.js'
import 'monaco-editor/esm/vs/editor/contrib/folding/browser/folding.js'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { conf, language } from 'monaco-editor/esm/vs/basic-languages/typescript/typescript.js'
import { language as css } from 'monaco-editor/esm/vs/basic-languages/css/css.js'
for (const [id, l] of [
  ['tsx', language],
  ['css', css],
]) {
  monaco.languages.register({ id })
  monaco.languages.setMonarchTokensProvider(id, l)
}
monaco.languages.setLanguageConfiguration('tsx', conf)
window.codeView = (host, edit) => {
  const instance = monaco.editor.create(host, {
    model: null,
    fontSize: 13,
    automaticLayout: true,
    minimap: { enabled: false },
    wordWrap: 'on',
    scrollBeyondLastLine: false,
    folding: true,
    contextmenu: false,
    links: false,
  })
  let changing = false,
    current
  const models = new Map(),
    views = new Map()
  instance.onDidChangeModelContent(() => {
    if (!changing) {
      edit.value = instance.getValue()
      edit.dispatchEvent(new Event('input'))
    }
  })
  instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () =>
    document.querySelector('#verify').click(),
  )
  return (file, tail) => {
    if (!file) return
    changing = true
    const id = file.endsWith('css') ? 'css' : 'tsx'
    if (current !== file) {
      if (current) views.set(current, instance.saveViewState())
      if (!models.has(file))
        models.set(file, monaco.editor.createModel(edit.value, id, monaco.Uri.parse('file:///src/' + file)))
      instance.setModel(models.get(file))
      current = file
      if (views.has(file)) instance.restoreViewState(views.get(file))
    }
    instance.updateOptions({ readOnly: edit.readOnly })
    const model = instance.getModel(),
      old = model.getValue()
    if (old !== edit.value) {
      const pos = model.getPositionAt(old.length)
      if (edit.readOnly && edit.value.startsWith(old))
        model.applyEdits([{ range: monaco.Range.fromPositions(pos), text: edit.value.slice(old.length) }])
      else model.setValue(edit.value)
    }
    if (tail) instance.revealLine(model.getLineCount())
    changing = false
  }
}
