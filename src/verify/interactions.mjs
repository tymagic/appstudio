import { parseActions } from '../../acceptance.mjs'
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

export { InteractionMismatch, auditInputs, checkInteraction }
