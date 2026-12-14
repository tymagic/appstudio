// 仅供本机测试生成可重复的结构化样本，不参与线上DeepSeek请求。
import { data, encode, names } from './agents.mjs'
export const templates = [
  ['gallery', '摄影作品集', '创建一个摄影作品集，按人像和风景分类，点击查看大图'],
  ['quote', '报价计算器', '做一个报价工具，按数量和单价计算合计，支持折扣'],
  ['timer', '专注时钟', '创建一个 25 分钟番茄计时器，支持暂停和重置'],
  ['page', '设计工作室', '做一个北岸设计工作室官网，品牌设计，产品策略，联系团队'],
  ['tasks', '客户跟进', '创建客户跟进清单，增加备注字段，使用蓝色主题'],
  ['gallery', '旅行影集', '创建旅行摄影作品集，标题改成远行，悬停显示标题，每行两张，标题居中'],
  ['quote', '含税报价', '创建报价工具，单价 120，增加 6% 税率，标题改成设计服务报价，绿色主题'],
  ['tasks', '任务清单', '做一个任务清单，可以新增、编辑、搜索和删除任务'],
]
const themes = {
  蓝: '#2563eb',
  绿: '#047857',
  紫: '#7c3aed',
  红: '#be123c',
  橙: '#ea580c',
  粉: '#db2777',
  黑: '#191919',
  黄: '#b78103',
}
export function planner(prompt, base, target) {
  if (/支付接口|微信支付|在线付款|多人同步|云端共享|真实登录|发送短信|发送邮件/.test(prompt))
    throw Error('当前支持浏览器内交互。请去掉外部服务或共享账号要求后继续。')
  const type =
    base?.header.type ||
    (/作品集|摄影|相册|画廊|照片|portfolio|gallery/i.test(prompt)
      ? 'gallery'
      : /报价|单价|计价|折扣|计算器|quote/i.test(prompt)
        ? 'quote'
        : /任务|待办|清单|登记|记账|客户|库存|记录|管理|todo/i.test(prompt)
          ? 'tasks'
          : /计时|倒计|番茄|专注|timer/i.test(prompt)
            ? 'timer'
            : /网站|官网|介绍页|首页|主页|落地页|展示页/.test(prompt)
              ? 'page'
              : null)
  if (target && (!base || ![type, 'header'].includes(target))) throw Error('选区已失效，请重新选择')
  return {
    type,
    scope: target ? [target] : ['header', type],
    goal: type ? '生成' + names[type] + '，检查布局与交互参数' : '根据描述规划页面和交互',
  }
}
export function executor(p, base, plan) {
  const type = plan.type
  if (!type) return null
  const { title, subtitle, color, ...rest } = data[type]
  const next = structuredClone(
    base || {
      header: { type, title, subtitle, color, size: 36, align: 'left' },
      [type]: { ...rest, color, radius: 12 },
    },
  )
  const h = next.header,
    m = next[type],
    head = plan.scope.includes('header'),
    body = plan.scope.includes(type)
  const num = (re) => Number(p.match(re)?.[1])
  const t = p.match(
    /(?:标题|名字|名称|名为|命名为|叫)(?:改成|设为|改为|换成|为|叫做|叫|是)?[：:「“"\s]*([^」”"，。,；\n]{1,40})/,
  )?.[1]
  if (head) {
    if (t && !p.includes('副标题')) h.title = t
    if (/副标题/.test(p) && t) h.subtitle = t
    if (/居中/.test(p)) h.align = 'center'
    if (/靠左|左对齐/.test(p)) h.align = 'left'
    if (/标题放大|大标题|加大/.test(p)) h.size = 46
    if (/缩小/.test(p)) h.size = 26
  }
  const shade =
    p.match(/#[a-fA-F0-9]{6}/)?.[0] || themes[p.match(/([蓝绿紫红橙粉黑黄])(?:色|底|调|主题)/)?.[1]]
  if (shade) {
    if (head) h.color = shade
    if (body) m.color = shade
  }
  if (body) {
    if (/圆角/.test(p)) m.radius = num(/圆角\s*(\d+)/) || 24
    if (/直角/.test(p)) m.radius = 0
    if (type === 'gallery') {
      if (/悬停|划过/.test(p)) m.hover = true
      if (/始终显示/.test(p)) m.hover = false
      if (/大图|放大/.test(p)) m.zoom = !/关闭大图|不要大图/.test(p)
      const n = p.match(/(?:每行|一行|改为|改成)?\s*([1234一二两三四])\s*[列张]/)?.[1]
      if (n)
        m[/手机|移动/.test(p) ? 'mobile' : 'columns'] = Number(n) || { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4 }[n]
    }
    if (type === 'quote') {
      if (/折扣/.test(p)) m.discount = !/去掉折扣|取消折扣|不要折扣/.test(p)
      if (/税/.test(p)) m.tax = num(/(\d+)\s*%/) || 6
      if (/单价\D{0,3}\d/.test(p)) m.unit = num(/单价\D{0,3}(\d+)/)
    }
    if (type === 'timer') m.minutes = num(/(\d+)\s*分钟/) || m.minutes
    if (type === 'tasks') {
      if (!base && /库存|客户|记账/.test(p)) {
        const [name, ...fields] = p.includes('库存')
          ? ['库存登记', '商品名称', '库存数量', '仓库']
          : p.includes('客户')
            ? ['客户跟进', '客户名称', '联系电话', '跟进状态']
            : ['日常记账', '项目', '金额', '日期']
        h.title = t || name
        m.fields = fields
      }
      const fields = p.match(/(?:字段为|字段包括|记录以下|包含字段)[：: ]*([^。；]+)/)?.[1]
      if (fields && !base)
        m.fields = fields
          .split(/[、和,，]/)
          .map((x) => x.trim())
          .filter(Boolean)
      for (const f of [
        '优先级',
        '联系电话',
        '备注',
        '完成状态',
        '标签',
        '日期',
        '邮箱',
        '地址',
        '金额',
        '分类',
      ])
        if (p.includes(f) && !m.fields.some((x) => x.includes(f))) m.fields.push(f)
      const f = p.match(
        /(?:新增|添加|增加)(?:一个|一列)?[「“"]?([\u4e00-\u9fff]{1,8}?)(?:字段|这一列|列)/,
      )?.[1]
      if (f && !m.fields.includes(f)) m.fields.push(f)
    }
    if (type === 'page' && !base) {
      h.title =
        t ||
        p
          .replace(/^.*?(?:做一个|创建一个|设计一个)/, '')
          .split(/[，。]/)[0]
          .slice(0, 35)
      m.sections = p
        .split(/[，。、]/)
        .filter(Boolean)
        .slice(0, 6)
    }
  }
  if (base && encode(next) === encode(base)) return null
  return next
}
export function messages(prompt, base, plan) {
  return [
    {
      role: 'system',
      content:
        '只输出一个 JSON 对象，不能返回数组。标题与副标题用中文，颜色为六位十六进制，align 只用 left 或 center。内容数组每项为不同的纯文字，最多10项。页面 sections 请写出具体文案。任务字段只能在末尾追加。生成可运行产品定义，勿输出脚本、外链或解释。选择一种结构，严格保留该结构的键和类型。修改时保留未指定属性，只能改 scope 内的模块。无合适组件则返回 {"unsupported":true}。示例 ' +
        JSON.stringify(
          (plan.type ? [plan.type] : Object.keys(data)).map((type) =>
            executor('', null, { type, scope: [] }),
          ),
        ),
    },
    { role: 'user', content: JSON.stringify({ prompt, base, scope: plan.type ? plan.scope : 'choose' }) },
  ]
}
