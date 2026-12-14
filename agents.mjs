// 校验旧版结构化工程，供历史项目预览与迁移使用。新建工程的源码生成逻辑在 engine.mjs。
export const MODEL_LABEL = 'DeepSeek V4.1 Flash'
export const MAX_REPAIRS = 20

// 待人工确认的交互也有可交付版本，队列、任务接口和工作台必须共用终态判断。
export const REVIEW_STATUS = '构建成功，交互待确认'
export const delivered = (status) => status === '验证通过' || status === REVIEW_STATUS
export const data = {
  gallery: {
    title: '光影之间',
    subtitle: '个人摄影作品集',
    color: '#345945',
    categories: ['风景', '人像'],
    columns: 3,
    mobile: 1,
    hover: false,
    zoom: true,
  },
  quote: {
    title: '项目报价',
    subtitle: '输入数量和单价，实时预估费用',
    color: '#5046c8',
    unit: 80,
    discount: true,
    tax: 0,
  },
  tasks: {
    title: '我的任务',
    subtitle: '集中记录，逐项完成',
    color: '#007665',
    fields: ['任务名称', '负责人', '截止日期'],
  },
  timer: { title: '专注时钟', subtitle: '留一段时间给重要的事', color: '#a64d29', minutes: 25 },
  page: {
    title: '关于我们',
    subtitle: '了解我们的工作',
    color: '#27599b',
    sections: ['项目介绍', '服务内容', '联系我们'],
  },
}
export const names = {
  gallery: '作品网格',
  quote: '报价计算',
  tasks: '记录清单',
  timer: '计时器',
  page: '内容板块',
  header: '标题区域',
}
export const encode = (x) => JSON.stringify(x, null, 2)
export function verifier(files, previous, scope) {
  const h = files.header,
    type = h?.type
  const ok = (a, msg) => {
    if (!a) throw Error(msg)
  }
  // 拒绝 C0 控制字符，避免把换行或不可见字符写入单行模板字段。
  // eslint-disable-next-line no-control-regex
  const unsafeText = /[<>\u0000-\u001f]|https?:|javascript:/i
  const str = (x) => typeof x === 'string' && x.trim() && x.length <= 150 && !unsafeText.test(x)
  const range = (x, max, min = 0) => Number.isInteger(x) && x >= min && x <= max
  ok(Object.hasOwn(data, type) && Object.keys(files).length === 2, '请选择支持的产品结构')
  const m = files[type]
  const { title, subtitle, color, ...fields } = data[type]
  const reference = {
    header: { type, title, subtitle, color, size: 36, align: 'left' },
    [type]: { ...fields, color, radius: 12 },
  }
  for (const key of ['header', type]) {
    const obj = files[key]
    ok(
      obj && Object.keys(obj).sort().join('|') === Object.keys(reference[key]).sort().join('|'),
      '组件字段缺失或不受支持',
    )
    ok(typeof obj.color === 'string' && /^#[a-fA-F0-9]{6}$/.test(obj.color), '颜色需要六位十六进制值')
    if (previous && !scope.includes(key)) ok(encode(obj) === encode(previous[key]), '变更超出选区')
  }
  ok(
    str(h.title) && str(h.subtitle) && range(h.size, 56, 16) && ['center', 'left'].includes(h.align),
    '请检查标题、字号或对齐方式',
  )
  ok(range(m.radius, 48), '圆角应为 0–48')
  if (previous) ok(previous.header.type === type, '请另建项目切换类型')
  if (type === 'gallery')
    ok(
      range(m.columns, 4, 1) &&
        range(m.mobile, 4, 1) &&
        typeof m.hover === 'boolean' &&
        typeof m.zoom === 'boolean',
      '检查网格列数或大图开关',
    )
  if (type === 'tasks' && previous)
    ok(
      previous.tasks.fields.every((f, i) => m.fields[i] === f),
      '为保留旧记录，仅支持在末尾追加字段',
    )
  if (type === 'quote')
    ok(range(m.unit, 1e8) && range(m.tax, 100) && typeof m.discount === 'boolean', '检查单价、税率或折扣开关')
  if (type === 'timer') ok(range(m.minutes, 180, 1), '时长须为 1–180 分钟')
  if (['gallery', 'tasks', 'page'].includes(type)) {
    const values = m.fields || m.categories || m.sections
    ok(
      Array.isArray(values) &&
        values.length > 0 &&
        values.length <= 10 &&
        values.every(str) &&
        new Set(values).size === values.length,
      '内容不能为空或重复，最多十项',
    )
    if (type === 'gallery') ok(values.length === 2, '请保留两个分类')
  }
  return files
}
