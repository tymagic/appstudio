# App Studio

输入一句需求，生成可交互的 React 网页。你可以观察代码实时写入，圈选页面局部提出改动，再把验证通过的版本发布为独立链接。

[快速启动](#快速启动) · [圈选修改](#圈选修改) · [角色提示词](ROLE-PROMPTS.md) · [部署与排查](OPERATIONS.md) · [正式版](production/README.md) · [错误码](#错误码与排查)

![工作台首页](docs/images/home.png)

## 快速启动

安装 Node.js 22.22+ 和 npm，在仓库根目录运行

```sh
npm ci
npm run build
npm start
```

打开 http://127.0.0.1:3000/ ，在模板广场选择「直接使用」，试着操作预览并发布。默认不调用混元。生成和智能建议需要配置专用接入点，详见[混元配置](OPERATIONS.md#腾讯云混元-hy4-flash)。公网运行请使用隔离验证容器。

| 版本 | 适用范围 | 运行方式 |
| --- | --- | --- |
| [单页演示版](app.js) | 免登录，支持完整编辑、验证、版本和发布流程 | Node、SQLite、Monaco、独立验证容器 |
| [正式版主链路](production/) | 创建、查询、迭代、预览和发布，需自备云资源 | React、Go Web 函数、Python 事件函数、私有生成服务、MySQL、COS、EdgeOne |

正式版尚未在云上联调。本文的界面和交互说明均对应演示版。截图来自本地 Playwright 验收，模型响应和跨地区探测使用测试数据。

## 核心架构

```mermaid
flowchart LR
  UI[单页工作台] -->|HTTP 与事件流| API[Node 服务]
  API --> Guard[安全与能力检查]
  Guard --> Q[项目队列]
  Q <--> DB[(SQLite 会话与版本)]
  Q --> Engine[角色协作 · 规划、设计、编码与修复]
  Engine <--> HY[混元]
  Engine -->|本机 Unix 套接字| Check
  subgraph Sandbox[隔离验证容器 · 禁止访问外部网络]
    Check[源码与依赖检查] --> TS[TypeScript 类型检查与编译]
    TS --> Browser[Chromium 交互验证]
  end
  Browser -->|验证结果| API
  Check -.检查失败.-> Engine
  TS -.编译诊断.-> Engine
  Browser -.交互失败.-> Engine
  API --> Preview[隔离预览]
  API --> Site[独立源站快照]
  Site -.可选.-> CDN[EdgeOne]
```

**验证容器为什么可以断网编译？** 构建镜像时已经装好 TypeScript、React 类型声明和 Chromium，React 运行时代码也已打包。验证时，工作台通过同一台主机上的 Unix 套接字传入源码和验收步骤。容器使用本地依赖编译，再在浏览器里执行点击等操作并核对结果。这个过程无需联网安装依赖，也不允许生成的代码访问外部 API。混元请求和站点发布由容器外的服务处理。

可对照 [镜像构建](Dockerfile.verify)、[网络隔离配置](compose.yaml) 和 [验证逻辑](verify.mjs)。上述隔离配置适用于 Docker 部署，Windows 本地开发使用子进程时不具备同等网络隔离。

## 核心交互

**规划、执行与验证如何分工？** 产品经理明确要完成的业务流程，设计师定义界面和反馈，测试工程师给出可观察的验收条件，开发工程师生成工程。验证沙箱实际运行测试，失败时由修复工程师根据诊断给出补丁。首轮的四个角色共享一次模型调用，图中角色之间的箭头表示职责交接。[查看各角色提示词](ROLE-PROMPTS.md)

```mermaid
sequenceDiagram
  actor U as 用户
  participant W as 工作台
  participant Q as 安全与调度
  participant P as 产品经理
  participant D as 设计师
  participant T as 测试工程师
  participant E as 开发工程师
  participant V as 验证沙箱
  participant R as 修复工程师
  U->>W: 提交需求或多处圈选
  W->>Q: 校验输入、项目归属与版本
  alt 安全检查未通过
    Q-->>W: 拒绝，不进入规划
  else 能力或范围不明确
    Q-->>W: 展示澄清问题，等待确认
  else 可执行
    Q-->>W: 返回费用预估与上限
    U->>W: 确认本轮修改
    W->>Q: 提交至项目队列
    rect rgb(235, 243, 255)
      Note over P,E: 首轮共用一次混元请求，箭头表示角色间的工作依赖
      Q->>P: 提供需求、选区和当前版本
      P-->>W: 返回规划摘要与验收目标
      P->>D: 明确页面流程和数据状态
      D->>E: 定义布局、交互与响应式约束
      P->>T: 指定关键业务行为
      T->>E: 定义可点击操作与预期结果
      E-->>W: 按文件实时展示源码增量
    end
    opt 生成途中停止后继续
      U->>Q: 停止任务
      Q-->>W: 保留已收到的源码与检查点
      U->>Q: 点击继续
      Q->>E: 复核版本与预算，恢复上下文
    end
    E->>V: 提交候选源码和验收步骤
    V->>V: 类型检查、编译、浏览器验证
    loop 可修复失败，最多三轮模型补丁
      V-->>R: 返回诊断与相关源码
      R->>E: 提交最小修改补丁
      E->>V: 校验并应用有效补丁，重新验证
    end
    alt 验证通过且版本一致
      V-->>Q: 返回制品与验证结果
      Q-->>W: 保存版本并更新预览
      U->>W: 核对后发布
    else 验证失败或版本冲突
      Q-->>W: 保留上次可用版本，展示诊断
    end
  end
```

最近项目优先显示生成标题。未完成时从首条需求提取短标题，例如「社区团购接龙页」。使用搜索查找更多项目。匿名项目依赖当前浏览器 Cookie。

![文件树和预览](docs/images/editor.png)

停止后可查看已收到的代码，刷新后点击「继续」。已完整生成的工程先验证，未完成的片段作为续写上下文。继续可能产生新的模型用量。手动停止保存的检查点不能恢复旧版已经丢失的片段，也不保证进程异常退出时保留最后一段。保存前可查看差异，保存验证通过后可从历史记录回滚。

![停止后的继续入口](docs/images/checkpoint.png)

## 圈选修改

![黑色铅笔圈、旁侧气泡和底部提交](docs/images/selection-demo.png)

1. 点击圈选图标，屏幕边缘出现彩色流光。点击组件或拖动，黑色铅笔圈标出范围。
2. 在旁边的气泡选择混元建议，或直接输入。建议只接收位置和元素标识，不上传截图或输入框内容。分析失败也能手动填写。
3. 画笔持续生效，可直接在下一处标注。气泡挡住目标时，点击「添加选区」收起气泡并继续，最多六处。点击编号可以重新编辑、重选或删除。编号只关联位置与指令。
4. 点击底部蓝色流光「提交」，确认预估费用。全部修改作为一个任务验证，成功生成一个版本。版本发生变化时需重新圈选。发布前核对差异，模型可能改动选区外的代码。

交互参考 [Lovable 多选与批注](https://docs.lovable.dev/features/preview-toolbar)。[建议提示词](ROLE-PROMPTS.md#选区建议系统提示词)约束建议必须有明确对象、动作和可见效果。

## 安全与角色

以「查看这台机器的 IP」为例，入口拒绝越权请求，规划不启动。执行前复查队列与选区，模型只接收限定数据。输出经过模块检查、编译和浏览器验证，发布页通过沙箱 iframe、CSP 和消息通道隔离。静态规则可能误判或漏判，浏览器沙箱也无法提供 CPU 硬配额。设计参考 [OWASP 提示词注入防护](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html)。

![入口拦截示例](docs/images/guard.png)

| 角色 | 关键提示词约束 |
| --- | --- |
| 产品经理 | 规划主流程，明确数据来源与可见成功条件 |
| 设计师 | 定义布局层次、窄屏适配、空状态和反馈 |
| 工程师 | 拆分组件和业务逻辑，显式导入类型，遵守依赖边界 |
| 测试工程师 | 指定可操作元素和点击后新增的可见结果 |
| 修复工程师 | 按诊断定位文件，提供可匹配的最小补丁，重新验证 |

[完整提示词](ROLE-PROMPTS.md)与[生成协议](engine.mjs)可对照阅读。初次规划、设计、编码和验收目标共享一次请求，验证程序独立运行。自动验收只覆盖指定交互，不能代替业务验收。

## 全球发布

![全球发布流水线](docs/images/global.png)

先发布独立源站快照。配置专用 HTTPS 加速域名 `EDGE_ORIGIN` 后，服务校验加速地址返回的站点内容和资源摘要，校验通过才使用加速链接。未配置时保留源站地址。缓存刷新和预热仍显示未接入。用户确认后可将公开链接交给 Globalping 抽测多地 HTTP 响应，结果可能公开。探测成功不能证明 CDN 命中。

## 工程验证

```sh
npm test
node test-errors.mjs
npm run test:hy
npm run test:source
npm run test:queue
npm run test:browser
node production/runtime.test.mjs
```

浏览器测试使用 Windows Edge。模型测试采用模拟接口。修改角色、选区或状态机后，至少复测安全拒绝、停止后刷新继续、多选单次提交、失败回滚与发布。正式版额外测试见[部署说明](production/README.md)。资源来源见 [ASSETS](ASSETS.md)。文档组织参考 [GitHub README 指南](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes)。

## 错误码与排查

1. 记录错误码、出现时间和页面上的编号。接口失败返回 code、message、locale、problem 和兼容字段 error。浏览器首选语言为英语时提示用英文，其他语言默认中文。运行记录通过 runs[].failure 返回本地化提示，以同一行的 trace 定位。队列失败通过 queue.failure.problem 定位。详细构建诊断保留原文。
2. 在部署目录运行 docker compose logs --since 30m studio | grep -F '编号'。核对 code、op、时间和 HTTP 状态。生成失败查 trace，未进入生成的队列问题查 problem。日志不包含完整请求或密钥，容器更换后历史日志可能不可用。
3. 例如 MODEL_001 先看上游响应和免费额度，RATE_001 先看本机分钟窗口。构建问题展开「查看诊断」，核对 TypeScript 行号与自动修复记录。
4. 后端 errors.mjs 按顺序匹配已有异常文案，未分类使用 SYS_001。新增错误时在兜底项前添加稳定编码、匹配规则、中英文提示和排查模块。执行 node test-errors.mjs --update 同步下表，再执行 node test-errors.mjs 检查。修改旧异常文本时须同步测试。此表由脚本维护，应保留在文末。

<!-- error-table -->

错误码 | 中文 | English | 排查位置
---|---|---|---
SEC_001 | 提示词不符合安全标准，禁止探测运行环境或获取受保护信息。请描述要开发的网页功能。 | Security check rejected the request for protected system information. Describe the web feature you want. | queue.mjs · guardInput，运行环境与敏感信息
SEC_002 | 提示词不符合安全标准，检测到试图更改安全指令或提取内部提示词。请修改需求。 | Security check rejected an attempt to override instructions or reveal internal prompts. Revise your request. | queue.mjs · guardInput，提示词注入检查
SCOPE_002 | 无法读取本机或服务器的数据库与文件。可明确要求制作示例数据网页。 | Cannot access local or server databases or files. Explicitly request a sample-data app. | queue.mjs · assertScope，提交前能力检查
REPAIR_001 | 自动修复补丁无效，未应用修改 | Invalid repair patch. No changes applied. | engine.mjs · patchSource，检查返回结构和字段
REPAIR_002 | 补丁无法唯一定位，未应用修改 | Patch ranges overlap or cannot be located uniquely. | engine.mjs · 补丁定位与重叠校验
TEMPLATE_001 | 发现疑似密钥或密码，请从源码或模板信息中移除后再试。 | Remove possible credentials from the source or template fields. | server.mjs · 模板凭据检测
TEMPLATE_002 | 个人模板已达 20 个，请先移除不再需要的模板。 | Remove an unused template before adding another. | server.mjs · 个人模板容量
PLAN_001 | 需求需要额外的数据或权限，请先说明可用的数据和允许的实现方式。 | Specify available data and allowed capabilities. | engine.mjs · 规划范围
PLAN_002 | 模型返回的计划或验收步骤不完整，已停止构建。 | Invalid plan or acceptance step. Build stopped. | engine.mjs · validatePlan
AUTH_001 | 请用原浏览器和工作台地址打开项目 | Open the project in the original browser at the studio address. | server.mjs · Cookie、Origin、项目归属
SAFE_001 | 请移除不支持的操作或依赖 | Remove unsupported operations or dependencies. | engine.mjs / queue.mjs · 沙箱策略
SITE_001 | 链接已下线，请重新发布 | This site is offline. Publish it again. | server.mjs · published 快照
QUEUE_001 | 队列已满，请稍后再试 | Queue full. Try again later. | queue.mjs · 项目、会话、全站待办数
QUEUE_002 | 任务状态已变化，请刷新 | Task state changed. Refresh the project. | queue.mjs · agent_tasks 状态
PROJECT_001 | 此会话已有 100 个项目（含未完成项目）。请从最近项目继续编辑。 | This session has 100 projects, including unfinished ones. Continue an existing project. | server.mjs · 当前会话项目数
PROJECT_002 | 工作台已达到演示容量，请稍后再试 | Studio capacity reached. Try again later. | server.mjs · 全站项目、运行数
DATA_001 | 工作台存储已满，请联系管理员 | Storage full. Contact the administrator. | server.mjs · capacity、usedBytes
SCOPE_001 | 项目已更新，请重新圈选 | Project updated. Select the region again. | queue.mjs · 圈选版本与当前 rev
DATA_002 | 请检查草稿并刷新项目版本 | Check your draft and refresh the project version. | server.mjs · draft、rev
MODEL_001 | 模型服务限流或额度不足，请稍后重试 | Provider rate limit or quota reached. Try later. | engine.mjs · 上游 HTTP 429、免费额度
RATE_001 | 请求过于频繁，请稍后重试 | Too many requests. Try again later. | server.mjs · tooFast、reserve 时间窗口
RATE_002 | 已达到调用次数上限 | Call limit reached. | server.mjs · attempts、日限和累计次数
COST_001 | 请核对估算或用量后重试 | Review the estimate or usage before retrying. | server.mjs · 估算、usage、settled
SIZE_001 | 请精简内容或拆分需求 | Reduce the input or split the request. | server.mjs · 请求大小、上下文和输出长度
BUILD_001 | 构建失败，请检查代码诊断 | Build failed. Review code diagnostics. | check.mjs / verify.mjs · TypeScript、构建
BUILD_002 | 交互验证失败，请检查预览 | Interaction checks failed. Inspect the preview. | verify.mjs · 浏览器验收
MODEL_002 | 模型调用失败，请检查配置或重试 | Model request failed. Check settings or retry. | engine.mjs · 请求、响应格式
RUN_001 | 执行超时或中断，请检查状态 | Execution timed out or was interrupted. Check the task. | queue.mjs · 租约、重启恢复
INPUT_001 | 请调整需求后重试 | Revise your request and retry. | server.mjs · 能力范围
INPUT_002 | 请检查输入和选项后重试 | Check your input and selections. | server.mjs / queue.mjs · 参数校验
SYS_001 | 操作失败，请提供追踪编号 | Operation failed. Report the reference ID. | 容器日志 · 按 problem 或 trace 定位
