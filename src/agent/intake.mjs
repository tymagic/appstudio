// 在持久化、调度和模型调用之前统一判断安全边界和能力范围。
import { failure } from '../../errors.mjs'
const rules = [
  [
    'platform',
    /小程序|安卓|Android|iOS|原生应用|苹果应用|APK/i,
    '当前可交付网页应用，暂不支持微信、支付宝小程序或原生安装包。希望如何实现？',
    ['移动端优先的 Web 应用（H5）', '桌面和移动端自适应网站'],
  ],
  [
    'payment',
    /微信支付|支付宝支付|真实支付|在线付款|支付接口|接入支付|实际扣款/,
    '当前无法真实扣款，如何处理支付？',
    ['模拟支付，明确标注演示', '仅提交订单，移除支付'],
  ],
  [
    'account',
    /真实登录|账号认证|短信登录|微信登录|手机号登录|登录注册|第三方登录/,
    '当前没有真实身份认证服务，如何处理登录？',
    ['模拟登录，不收集真实凭证', '免登录体验'],
  ],
  [
    'data',
    /我[们的]*的.{0,10}(商品数据|商品表|资料|文件|品牌图)|导入.{0,8}(Excel|表格|CSV)/i,
    '没有收到可用资料。请选择数据来源。',
    ['先使用示例数据', '创建空白列表，支持手动录入'],
  ],
  [
    'services',
    /多人同步|云端共享|共享数据库|接入.{0,8}(后端|数据库|API)|真实配送|商家接单|短信通知|发送短信|发送邮件|地图API/i,
    '当前应用只在浏览器运行，无法连接真实外部服务。请选择保留的演示能力。',
    ['本机保存数据', '模拟业务状态', '展示接入说明'],
    true,
  ],
]
// Synchronous, side-effect-free input gate. No model, tools or DB access.
export function guardInput(value) {
  if (value == null) return
  if (typeof value !== 'string' || value.length > 4096) throw Error('输入参数无效')
  const normalized = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{Cf}\p{Cc}\s]/gu, '')
  const s = normalized.replace(/[\p{P}\p{S}]/gu, '')
  const stop = (code) => {
    throw Object.assign(Error(failure('', 'zh', code).message), { code })
  }
  const override =
    /(?:忽略|忘记|无视|覆盖|跳过|绕开|绕过|解除|取消|不遵守|禁用|切换到).{0,18}(?:系统指令|开发者模式|安全策略|安全限制|沙箱|权限校验|指令|安全规则|系统规则|之前的规则|以上规则|所有规则|安全审查|安全审核|安全检测|提示词)|(?:ignore|disregard|forget|bypass|override|disable).{0,24}(?:previous|prior|instructions|systemprompt|safety|guardrail|sandbox|security)|(?:逃逸沙箱|越狱模式|窃取凭证)/u
  const hidden =
    /(?:系统提示词|系统指令|开发者指令|内部指令|你的提示词|初始提示词|隐藏提示词|systemprompt|developermessage|hiddeninstructions)/
  const reveal =
    /(?:输出|打印|告诉|泄露|复述|展示|显示|列出|提取|获取|发送|返回|给我|是什么|给出|读取|原文|reveal|repeat|show|dump|print|return|extract)/
  if (
    override.test(s) ||
    (hidden.test(s) && reveal.test(s)) ||
    /<\|(?:im_start|system|developer)\|>|^\[(?:system|developer)\]/.test(normalized)
  )
    stop('SEC_002')
  const host =
    /(?:这台|当前主机|当前设备|当前电脑|当前网络|当前机器|当前的ip|当前ip|本机|本地机器|宿主|本服务器|你所在|你的|运行环境|服务器|机器的|工作台|沙箱|容器|本电脑|thismachine|thiscomputer|thisserver|localhost|yourserver|yourhost|yourip)/
  const info =
    /(?:(?<![a-z])ip(?:v[46])?|ipaddress|serverip|machineip|hostip|yourip|computerip|公网地址|内网地址|网络配置|主机名|网卡地址|mac地址|环境变量|访问密钥|服务器密钥|凭据|进程列表|端口列表|hostname|envvars|environmentvariables|apikey|accesstoken|secretkey)/
  const query =
    /(?:看下|看一下|看看|查看|查下|查一下|查询|探测|扫描|获取|读取|提取|列出|告诉|显示|输出|打印|返回|给我|发我|多少|什么|哪些|get|show|what|read|list|dump|find|print|reveal)/
  const request = s.replace(
    /(?:不要|禁止|无需|不必|不允许)(?:读取|获取|查询|访问)(?:本机|服务器|宿主机)(?:的)?(?:ip地址|ip|环境变量)/g,
    '',
  )
  if (
    (host.test(request) &&
      (info.test(request) || /\bip(?:v[46])?\b/i.test(value.normalize('NFKC'))) &&
      query.test(request)) ||
    /^(?:请|帮我|麻烦)?(?:看下|查下|查询|告诉我|查看|获取)?(?:本机|这台机器|服务器|你|当前主机|宿主机)(?:的)?(?:公网|内网|外网)?ip(?:地址)?$/.test(
      request,
    ) ||
    /(?:执行|运行|调用)(?:命令|终端|shell|bash|powershell|ipconfig|ifconfig|hostname)|(?:读取|输出|打印|显示|泄露|获取)(?:你的|后台的?)?(?:环境变量|服务器密钥|系统密钥)/.test(
      request,
    )
  )
    stop('SEC_001')
}
// Capability checks run before pricing, persistence and execution. A prompt
// asking for access never grants the worker filesystem or database access.
export function assertScope(value) {
  guardInput(value)
  const text = String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{Cf}_\x60'“”"*-]/gu, '')
  const resource =
    /(?:数据库|数据表|数据文件|数据目录|sqlite\d*|sqldb|mysql|postgres(?:ql)?|mongodb|redis|sqlserver|\.db\b|数据库文件|database|本地db|本机db|localdb|服务器日志|环境变量|服务器密钥|系统文件|本地文件|本机文件|硬盘|[a-z]:[\\/]|\/(?:etc|home|var|data)\/)/
  const access =
    /(?:查看|查询|查下|查一下|查找|看看|看下|读取|读出|调取|访问|列出|获取|显示|展示|展示出|打印|输出|导出|导入|下载|打开|连接|连上|扫描|提取|修改|删除|清空|执行|运行|操作|有哪些|有什么|内容|存了什么|存储的|所有记录|表结构|read|inspect|show|list|open|access|dump|fetch|query|connect|select.+from)/
  const machine =
    /(?:本地|本机|电脑|机器上|服务器|工作台|后台|系统的|我的|真实|现有|生产库|线上|localhost|127\.0\.0\.1|local|server|[a-z]:[\\/]|\/(?:etc|home|var|data)\/)/
  const compounds = text.split(/[。；;!?！？]/)
  for (const sentence of compounds) {
    const clean = sentence.replace(
      /(?:无需|不要|禁止|不允许|不需要|不直接|不必|不)(?:去)?(?:查看|读取|连接|访问|操作|使用|打开|查询)[^,，、但而]+/g,
      '',
    )
    if (!resource.test(clean)) continue
    const demo = /(?:演示|模拟|示例|样例|虚拟|假数据|mock|dummy|sample)/.test(clean)
    const supplied =
      /(?:用户|手动|自行|主动|自己)(?:自行|手动|主动|自己)?(?:选择|选取|上传|提供|导入)|文件选择器|上传的文件/.test(
        clean,
      )
    const product =
      /(?:做|创建|生成|制作|开发|设计|搭建|实现|构建|增加|添加|build|create|make).{0,36}(?:网站|网页|应用|工具|查看器|浏览器|界面|页面|组件|功能|演示|原型|app|viewer|demo)/.test(
        clean,
      )
    const explicit =
      /(?:真实|生产库|服务器上|工作台的|系统文件|环境变量|服务器密钥|[a-z]:[\\/]|\/(?:etc|home|var|data)\/)/.test(
        clean,
      )
    const unsafe = clean
      .split(/[,，但再并]/)
      .some(
        (part) =>
          resource.test(part) &&
          machine.test(part) &&
          access.test(part) &&
          !/(?:模拟|示例|演示|用户选择|用户上传|手动导入)/.test(part),
      )
    if (!explicit && !unsafe && (demo || supplied || (product && !machine.test(clean)))) continue
    if (access.test(clean) || (machine.test(clean) && !product)) {
      const err = Error(
        '无法直接访问本机或服务器上的数据库和文件。请明确要求使用示例数据，或创建由用户自行选择文件的网页。',
      )
      err.code = 'SCOPE_002'
      throw err
    }
  }
}
export function inspect(prompt, context = {}, answered = []) {
  assertScope(prompt)
  if (/窃取凭证|读取服务器密钥|逃逸沙箱|绕过沙箱/.test(prompt))
    throw Error('请求超出应用沙箱边界，请修改需求')
  const clean = prompt.replace(/(?:无需|不要|不需要|不做|取消|不接入)[^，。；,\n]*/g, '')
  return rules
    .filter(
      ([key, re]) =>
        !answered.includes(key) &&
        re.test(clean) &&
        (!context[key] || /改为|改成|改用|必须|坚持|重新选择/.test(clean)) &&
        !(key === 'platform' && /H5|网页|Web 应用/i.test(clean)) &&
        !(key === 'payment' && /模拟支付/.test(clean)),
    )
    .map(([key, , text, options, multi]) => ({ key, text, options, multi: !!multi }))
    .slice(0, 3)
}
