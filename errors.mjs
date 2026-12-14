// 匹配按表中顺序执行。具体错误必须排在兜底项前，错误码供日志关联和多语言展示。
// Stable public identifiers. Order narrow matches before general categories.
export const catalog = [
  [
    'SEC_001',
    /^提示词不符合安全标准，禁止/,
    '提示词不符合安全标准，禁止探测运行环境或获取受保护信息。请描述要开发的网页功能。',
    'Security check rejected the request for protected system information. Describe the web feature you want.',
    'src/agent/intake.mjs · guardInput，运行环境与敏感信息',
  ],
  [
    'SEC_002',
    /^提示词不符合安全标准，检测/,
    '提示词不符合安全标准，检测到试图更改安全指令或提取内部提示词。请修改需求。',
    'Security check rejected an attempt to override instructions or reveal internal prompts. Revise your request.',
    'src/agent/intake.mjs · guardInput，提示词注入检查',
  ],
  [
    'SCOPE_002',
    /^无法直接访问本机或服务器/,
    '无法读取本机或服务器的数据库与文件。可明确要求制作示例数据网页。',
    'Cannot access local or server databases or files. Explicitly request a sample-data app.',
    'src/agent/intake.mjs · assertScope，提交前能力检查',
  ],
  [
    'REPAIR_001',
    /补丁格式无效|无效的修复补丁/,
    '自动修复补丁无效，未应用修改',
    'Invalid repair patch. No changes applied.',
    'src/agent/patches.mjs · patchSource，检查返回结构和字段',
  ],
  [
    'REPAIR_002',
    /修复位置不唯一|修复范围重叠/,
    '补丁无法唯一定位，未应用修改',
    'Patch ranges overlap or cannot be located uniquely.',
    'src/agent/patches.mjs · 补丁定位与重叠校验',
  ],
  [
    'TEMPLATE_001',
    /模板包含疑似凭据/,
    '发现疑似密钥或密码，请从源码或模板信息中移除后再试。',
    'Remove possible credentials from the source or template fields.',
    'template-snapshot.mjs · 模板凭据检测',
  ],
  [
    'TEMPLATE_002',
    /最多 20 个模板/,
    '个人模板已达 20 个，请先移除不再需要的模板。',
    'Remove an unused template before adding another.',
    'server.mjs · 个人模板容量',
  ],
  [
    'PLAN_001',
    /规划超出当前能力/,
    '需求需要额外的数据或权限，请先说明可用的数据和允许的实现方式。',
    'Specify available data and allowed capabilities.',
    'src/agent/planning.mjs · 规划范围',
  ],
  [
    'SOURCE_002',
    /工程路径不安全|工程入口冲突/,
    '文件路径越界或入口冲突，请检查工程结构',
    'Unsafe path or ambiguous application entry. Check project structure.',
    'project-contract.mjs · 虚拟路径与入口',
  ],
  [
    'SOURCE_001',
    /工程文件重复或过多|工程模块数超限|未返回完整文件|工程文件错误/,
    '工程文件不完整或超出限制，请重试生成',
    'Incomplete project or file limit exceeded. Retry generation.',
    'engine.mjs / check.mjs · 工程文件协议',
  ],
  [
    'PLAN_002',
    /规划格式无效/,
    '规划或验收步骤仍不完整，请查看诊断后重试。',
    'Plan or acceptance steps incomplete. Check diagnostics and retry.',
    'src/agent/planning.mjs · validatePlan',
  ],
  [
    'AUTH_001',
    /权限|地址不匹配|项目不可用|项目不存在/,
    '请用原浏览器和工作台地址打开项目',
    'Open the project in the original browser at the studio address.',
    'server.mjs · Cookie、Origin、项目归属',
  ],
  [
    'SAFE_001',
    /沙箱|危险|不允许|禁止|外部依赖/,
    '请移除不支持的操作或依赖',
    'Remove unsupported operations or dependencies.',
    'engine.mjs / queue.mjs · 沙箱策略',
  ],
  [
    'SITE_002',
    /项目尚未生成|发布版本已改变/,
    '请刷新项目，确认已有可发布版本后再试',
    'Refresh the project and check that a version is ready to publish.',
    'server.mjs · 发布版本与构建状态',
  ],
  [
    'SITE_001',
    /未发布|已下线/,
    '链接已下线，请重新发布',
    'This site is offline. Publish it again.',
    'server.mjs · published 快照',
  ],
  [
    'QUEUE_001',
    /队列已满/,
    '队列已满，请稍后再试',
    'Queue full. Try again later.',
    'queue.mjs · 项目、会话、全站待办数',
  ],
  [
    'QUEUE_002',
    /任务状态|已开始或结束|正在进行|正在处理/,
    '任务状态已变化，请刷新',
    'Task state changed. Refresh the project.',
    'queue.mjs · agent_tasks 状态',
  ],
  [
    'PROJECT_001',
    /当前会话已达 100 个项目/,
    '此会话已有 100 个项目（含未完成项目）。请从最近项目继续编辑。',
    'This session has 100 projects, including unfinished ones. Continue an existing project.',
    'server.mjs · 当前会话项目数',
  ],
  [
    'PROJECT_002',
    /全站项目|演示容量/,
    '工作台已达到演示容量，请稍后再试',
    'Studio capacity reached. Try again later.',
    'server.mjs · 全站项目、运行数',
  ],
  [
    'DATA_001',
    /存储/,
    '工作台存储已满，请联系管理员',
    'Storage full. Contact the administrator.',
    'server.mjs · capacity、usedBytes',
  ],
  [
    'SCOPE_001',
    /选区版本|重新圈选/,
    '项目已更新，请重新圈选',
    'Project updated. Select the region again.',
    'queue.mjs · 圈选版本与当前 rev',
  ],
  [
    'DATA_002',
    /草稿|版本冲突|版本已变化|先完成验证/,
    '请检查草稿并刷新项目版本',
    'Check your draft and refresh the project version.',
    'server.mjs · draft、rev',
  ],
  [
    'MODEL_003',
    /(?:混元|模型)请求失败 402/,
    '模型计费不可用，请管理员核对额度、余额和后付费状态',
    'Model billing unavailable. Check quota, balance and billing status.',
    'TokenHub · HTTP 402',
  ],
  [
    'MODEL_001',
    /混元限流|混元额度|429/,
    '模型服务限流或额度不足，请稍后重试',
    'Provider rate limit or quota reached. Try later.',
    'src/agent/model-stream.mjs · 上游 HTTP 429、免费额度',
  ],
  [
    'RATE_001',
    /频繁|过快/,
    '请求过于频繁，请稍后重试',
    'Too many requests. Try again later.',
    'server.mjs · tooFast 站点、构建与探测请求保护',
  ],
  [
    'RATE_002',
    /次数|已达 .*次|额度已用完/,
    '已达到调用次数上限',
    'Call limit reached.',
    'src/api/suggestions.mjs · attempts、全站每日调用上限',
  ],
  [
    'COST_001',
    /费用|估算|对账|额度不足/,
    '请核对估算或用量后重试',
    'Review the estimate or usage before retrying.',
    'src/api/generation.mjs · usage、settled',
  ],
  [
    'SIZE_002',
    /项目上下文超过输入容量/,
    '项目源码和修改上下文合计超过 192 KiB，请减少已有源码或分开编辑。',
    'Project source and edit context exceed 192 KiB. Reduce the source or edit separately.',
    'server.mjs · inputSize，区分已有项目与用户输入',
  ],
  [
    'SIZE_001',
    /超长|过长|超出容量|过大|KiB|请求超过/,
    '请精简内容或拆分需求',
    'Reduce the input or split the request.',
    'server.mjs · 请求大小、上下文和输出长度',
  ],
  [
    'BUILD_003',
    /^构建失败 · .*?(?:未从 App\.tsx 引用|存在循环引用|只允许静态导入工程内模块)/,
    '模块依赖不符合工程规范，请查看入口和导入诊断',
    'Invalid module graph. Check entry and import diagnostics.',
    'src/verify/compiler.mjs · 入口、依赖与导入',
  ],
  [
    'BUILD_001',
    /类型检查|编译|TS\d+|^构建失败(?!.*(?:未能操作|未出现|未能打开|未能完成))/,
    '构建失败，请检查代码诊断',
    'Build failed. Review code diagnostics.',
    'check.mjs / verify.mjs · TypeScript、构建',
  ],
  [
    'BUILD_002',
    /验证失败|验收|回归|预览失败|未能操作|未出现|未能打开|未能完成/,
    '交互验证失败，请检查预览',
    'Interaction checks failed. Inspect the preview.',
    'src/verify/interactions.mjs · 浏览器验收',
  ],
  [
    'MODEL_002',
    /模型|混元|DeepSeek|TokenHub|输出格式|生成中断/,
    '模型调用失败，请检查配置或重试',
    'Model request failed. Check settings or retry.',
    'src/agent/model-stream.mjs · 请求、响应格式',
  ],
  [
    'RUN_001',
    /超时|中断|重启/,
    '执行超时或中断，请检查状态',
    'Execution timed out or was interrupted. Check the task.',
    'queue.mjs · 租约、重启恢复',
  ],
  [
    'INPUT_001',
    /规则|无法满足|不支持/,
    '请调整需求后重试',
    'Revise your request and retry.',
    'server.mjs · 能力范围',
  ],
  [
    'INPUT_002',
    /无效|请输入|请重新|模板|格式|选项|选择|回答|需求|参数|请求|不存在/,
    '请检查输入和选项后重试',
    'Check your input and selections.',
    'server.mjs / queue.mjs · 参数校验',
  ],
  [
    'SYS_001',
    /.*/,
    '操作失败，请提供追踪编号',
    'Operation failed. Report the reference ID.',
    '容器日志 · 按 problem 或 trace 定位',
  ],
]
export function failure(message, language = 'zh', explicitCode) {
  // 先按验证器生成的固定前缀分类。用户控件名和预期文案可能含“费用”“存储”等词。
  if (
    !explicitCode &&
    /^构建失败 · (?:未能操作|操作后未出现|未能打开|未能完成|验收|目标标题|页面为空|App 未渲染)/.test(message)
  )
    explicitCode = 'BUILD_002'
  if (!explicitCode && message.startsWith('构建失败 · ') && message.includes(' · 最后补丁被拒绝 · '))
    explicitCode = 'BUILD_001'
  if (!explicitCode && /^构建失败 · TS\d+/.test(message)) explicitCode = 'BUILD_001'
  const [code, , zh, en] =
    catalog.find(([key]) => key === explicitCode) ?? catalog.find(([, pattern]) => pattern.test(message))
  const locale = /^en\b/i.test(language) ? 'en' : 'zh'
  return { code, locale, message: locale === 'en' ? en : zh }
}
