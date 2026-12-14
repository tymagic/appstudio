# App Studio

输入一句需求，生成可交互的 React 网页。你可以观察代码实时写入，圈选页面局部提出改动，再把已构建的版本发布为独立链接。

**[打开在线工作台](http://106.55.244.235:3000/)**　`http://106.55.244.235:3000/` · 免登录，HTTP 演示环境请使用示例数据。

演示服务器计划于北京时间 **2026 年 12 月 18 日 23:39** 自动销毁。请提前备份项目，届时演示入口和该服务器上的作品链接将失效。

[核心功能](#核心功能) · [亮点功能](#亮点功能) · [快速启动](#快速启动) · [关键技术取舍](#关键技术取舍) · [代码目录](#代码目录) · [核心模块](#核心模块) · [核心架构](#核心架构) · [核心交互](#核心交互) · [安全与角色](#安全与角色) · [工程验证](#工程验证) · [部署与排查](OPERATIONS.md) · [正式版](production/README.md) · [错误码](#错误码与排查)

## 核心功能

下面用「机械键盘定制店」演示从选模板到发布的全过程。截图来自本地工作台，模型输出、用量和跨地区探测使用测试数据。

### 模板广场

按 PC 网页、Web H5 或社区模板筛选，点击封面就能试用。想保留原样，选「直接使用」。这次我们在「机械键盘定制店」下选择「编辑提示词」。

![模板广场展示八个可交互模板，支持搜索、直接使用、编辑提示词和克隆](docs/images/templates.png)

### 开始创建

在模板提示词里加上「默认选中暮紫」，再写明切换轴体时要同步更新价格。点击「开始创建」。也可以直接输入需求，从空白项目开始。

![首页带入机械键盘模板和自定义需求，展示开始创建按钮](docs/images/home.png)

### 创建中

左侧时间线区分「正在编写」和「已写入」。点击文件名直接打开当前版本的代码，点击「跟随最新」恢复自动切换。已写入仅表示该文件输出结束，构建与交互结果单独显示。

新建时按产品类型设计反馈。普通网页默认静音，表单强调校验、保存与异常恢复。游戏默认要求状态驱动的动效、用户操作触发的短音效和静音开关。详见[角色提示词](ROLE-PROMPTS.md)。

![任务时间线显示正在编写 App.tsx，右侧编辑器同步显示价格计算和界面代码](docs/images/creating.png)

### 上线发布

在预览里选中「暮紫」和「段落茶轴」，确认键盘颜色和总价一起变化。点击「发布上线」后，可打开网站或复制链接。后续修改要点「更新发布」才会对访客生效。

![已上线的键盘定制页，顶部提供打开网站、复制链接、下线和更新发布操作](docs/images/publish.png)

首页「已发布」按当前浏览器会话展示在线项目。点击「访问网站」查看发布版本，点击「继续编辑」打开最新工程。若两个版本不同，卡片会提示「有修改未发布」。下线后项目仍保留在「最近项目」。

## 亮点功能

### 圈选

在预览中圈住「模拟下单」按钮，直接在旁边的气泡里选建议或输入要求，例如「把下单按钮改成深紫色，点击后显示下单成功的提示」。

![黑色手绘圈标出下单按钮，旁边显示建议和输入框，底部支持添加选区与提交](docs/images/selection-demo.png)

- 一次最多圈选六处。点击编号可以重选、编辑或删除，最后点击底部「提交」，合并成一次修改。
- [选区建议](ROLE-PROMPTS.md#选区建议系统提示词)只使用位置和元素标识，不发送截图或输入框内容。建议加载失败时仍可手动输入。
- 圈选单个静态标题改名时，若能唯一定位，模型只接收名称和附近的源码并返回新文字。大型工程的其他圈选采用增量修改，保留未涉及的文件。
- 项目版本变化后需要重新圈选。发布前可检查代码差异，确认选区外的内容没有意外变化。

交互参考 [Lovable 多选与批注](https://docs.lovable.dev/features/preview-toolbar)。

### 全球发布

点击「全球发布」，按步骤查看版本检查、源站发布、CDN 回源、缓存刷新与预热、跨地区访问检测。图中使用源站地址，未接入的步骤会明确标出。

![全球发布流水线显示源站已发布、CDN 未配置、预热未接入，以及四个地区的检测进度](docs/images/global.png)

- **当前 Demo** 在配置 `EDGE_ORIGIN` 后校验 HTTPS 加速地址与发布版本。缓存刷新和预热尚未接入。用户确认后，Globalping 会抽测四个地区的 HTTP 响应，链接和结果可能公开。探测成功不能证明 CDN 命中。
- **[正式版设计](production/README.md#普通发布与全球发布)** 为普通发布和全球发布提供 EdgeOne CDN，按覆盖范围、探测和调度策略区分。

## 快速启动

可以直接[打开在线工作台](http://106.55.244.235:3000/)，在模板广场选择「直接使用」体验预览和编辑。

安装 Node.js 22.22+ 和 npm，在仓库根目录运行

```sh
npm ci
npm run build
npm start
```

打开 http://127.0.0.1:3000/ ，在模板广场选择「直接使用」，试着操作预览并发布。默认不调用DeepSeek。生成和智能建议需要配置专用接入点，详见[TokenHub 配置](OPERATIONS.md#腾讯云-deepseek-v41-flash)。公网运行请使用隔离验证容器。

## 关键技术取舍

[单页演示版](app.js) 已支持免登录创建、编辑、验证、回滚和发布。[正式版](production/README.md) 目前只有创建、查询、迭代、预览和发布的主链路原型。下表的正式版列为目标设计，尚未完成云上联调。

| 决策点 | Demo（当前） | 正式版（未来） | 技术选型取舍 |
| --- | --- | --- | --- |
| 系统架构 | 模块化单体 | 8 个服务<br>接入与 Web BFF、项目与模板、工作流编排、模型与预算<br>智能体执行、构建与验证、实时事件、发布与分发 | 按请求、长连接和后台任务分别扩缩容与发布。跨服务调用需统一追踪和故障处理。 |
| 后端技术 | Node.js | Go 业务服务 + TypeScript 执行器 | Go 服务与 TypeScript 执行器可独立扩容，复用生成引擎。跨语言接口需做契约测试。 |
| 数据存储 | SQLite 保存项目、任务与快照 | [TDSQL-C MySQL](production/README.md#正式版数据库选型) 存业务状态，私有 COS 存源码与制品 | 副本共享持久化数据，Pod 更换后可恢复。需限制连接池总量并核对制品摘要。 |
| 工作流编排 | 进程内调度，SQLite 保存任务和检查点 | Temporal + Go SDK 管理暂停、恢复、超时和重试 | 工作流历史支持故障恢复与步骤追踪，需维护 Temporal 存储及版本兼容。 |
| 智能体执行 | 单 Agent，多角色共享首轮模型调用 | [多 Agent](production/README.md#多-agent-协作) · Supervisor + 规划、设计、开发、验证、修复 | 设计与验收用例并行准备，角色独立授权。按任务选择参与者，控制额外的模型调用与等待时间。 |
| Agent 记忆 | SQLite 任务检查点与项目快照 | [MySQL 记忆库](production/README.md#agent-记忆模块) · 按项目和版本检索 | 复用业务数据库集群，分库授权。Redis 和向量索引按需引入。 |
| 上下文管理 | 组装需求、现有源码和选区信息 | 代码索引、增量上下文、历史摘要，按模型能力复用前缀 | 按版本检索减少重复输入。结合缓存命中率和返工率判断是否遗漏上下文。 |
| 代码生成 | 生成多文件 React 源码 | 保留多文件生成，按版本提交局部补丁 | 按文件追踪变更和验证结果，降低重写成本。需处理跨文件依赖和版本冲突。 |
| 代码编辑 | Monaco Editor | 按需加载并复用 Monaco 封装 | 按需加载缩小首屏开销，监测首次可编辑时间和浏览器内存。 |
| 工具执行与安全隔离 | 公网使用 Docker 验证容器，预览使用沙箱 iframe | 标准化工具协议、逐次授权、每任务独立沙箱及隔离预览域 | 验证任务独立调度并限制资源，避免挤占业务服务。沙箱启动会增加等待时间。 |
| 自动修复 | 确定性修复结合模型补丁 | 每轮独立验证，区分基础设施重试与代码修复 | 分别记录每轮诊断、修复结果与费用。自动修复最多 20 轮，用户再次发起时由后台复核预算。 |
| 可观测性 | 任务记录、错误码和追踪标识 | OpenTelemetry 链路追踪、Prometheus 指标、CLS 日志 | 用 Trace ID 关联请求、工作流、模型和沙箱。采样控制开销，计费记录完整保留。 |
| 平台部署 | 腾讯云 CVM + Terraform | K8s | 用 Deployment 滚动发布、HPA 扩缩容、Job 调度验证任务。多节点部署提高可用性，也增加集群运维成本。 |
| 作品部署 | 独立站点端口提供已发布快照 | [按业务组合部署](production/README.md#发布后的站点访问) · COS + 默认区域 CDN、云函数、K8s Service / Job | 全球发布扩大 CDN 覆盖范围。低频 API 和短事件按需执行，持续负载使用常驻副本，批处理异步调度。按延迟和总成本选型。 |

参见[正式版架构与技术选型总览](production/README.md#正式版架构与技术选型总览)和[智能体执行与恢复设计](production/README.md#智能体执行与恢复)。本文的界面和交互说明均对应演示版。截图来自本地 Playwright 验收，模型响应和跨地区探测使用测试数据。

## 代码目录

演示版从 [server.mjs](server.mjs) 启动，浏览器从 [index.html](index.html) 加载 [app.js](app.js)。下面按用途列出主要文件。正式版的[微服务部署图](production/service-architecture.svg)和[交互时序图](production/service-interaction.svg)描述目标架构。

```text
App-Studio/
├── src/
│   ├── web/                              圈选、队列面板、任务时间线、模板广场与发布
│   ├── api/                              请求准备、任务执行、版本、推荐与地区探测
│   ├── agent/                            需求安全检查、规划、流式解析、恢复与补丁
│   └── verify/                           编译、类型修复与浏览器交互验收
├── index.html · app.js · style.css       工作台界面和交互
├── editor.js · runtime.js                代码编辑器与作品渲染
├── server.mjs · queue.mjs                HTTP 接口、SQLite、任务调度
├── engine.mjs · quota.mjs · errors.mjs   DeepSeek生成、额度与错误映射
├── check.mjs · verify.mjs                验证请求与隔离执行
├── frame-html.mjs · frame.js             沙箱页面及消息通道
├── template-snapshot.mjs                 模板副本脱敏与凭据检查
├── h5.mjs · pc.mjs · build-h5.mjs        模板定义、验收与封面生成
├── agents.mjs · fixtures.mjs             历史结构兼容与本机测试样本
├── build.mjs · dist/                     构建脚本及预打包产物
├── assets/ · docs/images/                作品素材、模板封面和文档截图
├── Dockerfile · Dockerfile.verify        工作台与验证容器镜像
├── compose.yaml · compose.hy.yaml        服务编排与TokenHub 配置
├── infra/                                腾讯云 Terraform、询价、发布和 Nginx 配置
├── .github/workflows/demo.yml            持续集成与覆盖率报告
├── quality/                              代码检查、测试编排和覆盖率采集
├── tests/
│   ├── unit/                             模块契约、模板快照和错误码测试
│   ├── integration/                      服务、模型、生成、队列与持久化测试
│   └── e2e/                              浏览器工作台和咖啡应用验收
└── production/                           正式版现有主链路与目标架构图
    ├── web/                              React 工作台
    ├── api/                              Go 业务接口与数据库结构
    ├── agent/                            Python 任务调度
    └── runtime.mjs                       私有生成服务入口
```

## 核心模块

以「生成一个咖啡外卖 H5」为例，工作台把需求交给服务端检查。用户确认需求后，队列调度生成引擎。引擎按文件推送源码，验证服务实际运行候选应用。构建成功且页面可运行时，用户可以预览、圈选修改或发布当前版本。

| 模块与入口 | 主要职责 | 对应测试 |
| --- | --- | --- |
| [工作台](app.js) · [编辑器](editor.js) | 展示最近项目、队列、角色进度和文件树。Monaco 展示增量代码，保留各文件编辑状态。多选气泡将多处修改合并提交。 | [工作台端到端](tests/e2e/workbench.cjs) |
| [API 与项目存储](server.mjs) | 校验匿名会话归属和项目版本。SQLite 保存草稿、运行记录与快照。保存和回滚使用版本检查，更新源码不会自动改写已发布作品。 | [项目生命周期](tests/integration/studio.mjs) |
| [安全检查](src/agent/intake.mjs) · [队列](queue.mjs) | `guardInput` 拦截越权请求，`inspect` 识别需要澄清的能力，`scheduler` 管理串行执行、暂停、继续和事件推送。 | [任务与恢复](tests/integration/queue.mjs) |
| [工程约束](project-contract.mjs) | 按业务职责拆分，不限文件数量。生成与修复共用入口、命名和源码总量规则。隔离环境按静态依赖关系区分多余挂载入口与业务模块，保留严格编译和运行检查。 | [生成回归](tests/integration/generation.mjs) |
| [生成引擎](engine.mjs) · [流式解析](src/agent/source-stream.mjs) | `requestData` 组装角色约束和选区上下文，`streamModel` 解析DeepSeek增量与用量，`engineer` 协调生成、验证和最多 20 轮模型修复。补丁必须唯一定位。 | [生成与修复](tests/integration/generation.mjs) |
| [验证入口](check.mjs) · [沙箱执行](verify.mjs) | 限制文件路径和大小，执行类型检查、编译与浏览器交互验证。异常时返回诊断。 | [文件与补丁边界](tests/unit/core.test.mjs) |
| [预览与运行](runtime.js) · [隔离页面](frame.js) | 在独立 iframe 里运行作品。通过专用消息通道传递浏览器状态与选区信息，工作台与作品隔离。 | [预览与发布](tests/e2e/workbench.cjs) |
| [H5 模板](h5.mjs) · [PC 模板](pc.mjs) | 内置模板提供提示词、源码和验收步骤。[构建脚本](build-h5.mjs) 生成封面与可克隆快照。点击「发布到模板广场」并确认后，服务端[脱敏](template-snapshot.mjs)、校验并公开当前快照。所有访客可预览和克隆提示词与源码。发布者可在原浏览器的「我的模板」撤下，已克隆的项目不受影响。旧私有模板保持私有。 | [模板一致性](tests/unit/catalog.test.mjs) |
| [用量查询](quota.mjs) · [费用控制](server.mjs) | 云端计量有效时才显示水位。生成前仅在后台计算预算，收到模型用量后结算，回执缺失时保留待确认记录。 | [DeepSeek与预算](tests/integration/hunyuan.mjs) |
| [发布](server.mjs) · [全球探测](src/api/regions.mjs) | 发布独立快照、核对可选 CDN 内容、经用户确认后执行多地探测。下线后停止提供该站点。 | [模拟多地探测](tests/e2e/workbench.cjs) |
| [错误映射](errors.mjs) | 把异常归类为稳定错误码，输出中英文提示和定位信息，自动校对本文错误码表。 | [错误码与文档](tests/unit/errors.mjs) |

## 核心架构

```mermaid
flowchart LR
  UI[单页工作台] -->|HTTP 与事件流| API[Node 服务]
  API --> Guard[安全与能力检查]
  Guard --> Q[项目队列]
  Q <--> DB[(SQLite · 项目、任务、版本与发布快照)]
  Q --> Engine[单 Agent · 规划、设计、编码与修复]
  Engine <--> HY[DeepSeek V4.1 Flash]
  Engine -->|本机 Unix 套接字| Check
  subgraph Sandbox[隔离验证容器 · 禁止访问外部网络]
    Check[源码与依赖检查] --> TS[TypeScript 类型检查与编译]
    TS --> Browser[Chromium 交互验证]
  end
  Browser -->|验证结果| API
  Check -.检查失败.-> Engine
  TS -.编译诊断.-> Engine
  Browser -.运行异常.-> Engine
  API --> Preview[隔离预览]
  API -->|发布已构建版本| DB
  Visitor[站点访客] -->|打开作品链接| Site[同一 Node 进程的独立站点端口]
  Site -->|读取 published 快照| DB
  Site --> Runtime[浏览器加载运行时与隔离页面]
```

## 核心交互

### 初始化与首次访问

| 触发时机 | Demo 实际行为 |
| --- | --- |
| 启动服务 | [server.mjs](server.mjs) 打开 SQLite，建表并补齐版本记录。同一进程分别监听工作台与作品站点端口。 |
| 打开工作台 | [app.js](app.js) 请求 `/api/session`。首次访问设置匿名 Cookie，随后按 URL 进入首页或已有项目。 |
| 首次提交生成 | [生成接口](server.mjs) 在事务中预留用量并创建项目，初始版本号为 0。提交成功后启动生成。打开首页不会创建空项目。 |
| 打开已发布作品 | [站点入口](server.mjs) 校验发布状态。[浏览器运行时](runtime.js) 从 `/s/{id}` 加载入口，再请求 `/data/{id}` 获取快照。生成的 React 应用在隔离页面中启动，按项目读取当前浏览器保存的状态。 |

发布使用共享站点服务，每个作品拥有独立链接。默认不为作品开通后端或数据库。正式版的[站点访问链路](production/README.md#发布后的站点访问)单独说明普通发布和全球发布。

### 核心业务流程

| 触发时机 | Demo 实际行为 |
| --- | --- |
| 描述需求或选择模板 | 输入需求创建应用，也可在模板广场直接克隆已验证的模板。编辑提示词后使用模板会发起生成请求。 |
| 提交生成请求 | [安全与调度](server.mjs) 先检查输入和项目权限。越权请求直接拒绝，能力或范围不明确时先向用户提问。 |
| 确认需求 | 工作台提示模型调用与数据提交范围。确认后，[项目队列](queue.mjs) 按顺序处理请求，同一项目的后续修改等待当前任务结束。 |
| 初始化任务 | 左侧时间线先显示「系统 · 初始化」，记录安全检查和项目准备结果。模板、已有源码、圈选范围、断点及用量登记按本轮实际情况显示，刷新后可查看。 |
| 规划与生成 | [生成引擎](engine.mjs) 输出页面流程、交互状态和验收目标。工作台按文件实时显示代码变化。 |
| 验证与修复 | [验证沙箱](verify.mjs) 执行类型检查、编译和浏览器交互测试。自动交互未确认仅提示。规划校正与代码补丁共用 20 轮上限，每轮重新验证。 |
| 查看预览 | 安全、编译、页面运行检查通过且项目版本一致时，保存新版本并更新预览。交互待确认时队列照常继续。 |
| 迭代应用 | 追加需求、[圈选修改](#圈选)或直接编辑源码。多处圈选可合并提交，修改经验证后更新预览。 |
| 发布或下线 | 用户确认发布后，平台为当前构建版本生成独立链接。后续编辑不影响线上快照，重新发布才切换版本。下线后原链接停止提供作品。 |

### 多步交互验收

规划与浏览器使用同一份[动作协议](acceptance.mjs)。例如 `@@check 选择:授权范围=独家授权>填写:预计工时=12>生成报价|报价已生成`。按业务流程列出必要操作，不限制固定步数。下拉框精确匹配选项，不能把「非独家授权」当作「独家授权」。

1. 先核实页面状态。若模型假设需要「新建」入口，但用户没有指定、源码和页面均无此入口，且后续字段与提交按钮唯一、同属已展示的表单，则直接操作该表单。用户明确要求的操作缺失时，标记为待确认。
2. 对遗漏的必填空白数值，在控件约束内补充演示输入。下拉框同时按标签和可访问名称查找。只有提交后观察到新增结果，才记录该路径验证通过。
3. 规划和代码共享首轮调用。生成后先编译，再在浏览器执行主路径。验收支持点击、填写、选择、方向键、触屏滑动和区域变化。对声明了方向输入的页面，在新沙箱页面独立检查每种输入，避免只点重置按钮就判定成功。
4. 明确的区域点击无变化或方向输入无响应时，最多使用一次剩余修复额度，在副本复验原路径和输入方式。失败保留可运行版本。控件定位、文案不匹配与超时仍提示待确认。区域变化只证明观察到状态变化，不代表数值逻辑、随机终局或所有路径正确。

| 工作台状态 | 处理方式 |
| --- | --- |
| 验证通过 | 保存版本并继续队列。仅代表已执行的检查通过。 |
| 构建成功，交互待确认 | 保存版本并继续队列。普通发布和全球发布均提示先试用，用户可直接确认发布。 |
| 构建或运行失败 | 安全违规、编译错误、白屏、运行异常、沙箱不可用等仍阻断当前候选版本。保留上次可用版本。 |

离线模板与工程回归继续使用严格断言，避免交付策略掩盖测试失败。

### 单 Agent 交互时序

验证器会先处理可确定的类型错误，再按需调用模型。遇到 TS2367 时，只有同一对象中恰好一个必填枚举字段允许目标值、且原字段未被控制流收窄时，才自动替换字段。修复后重新编译并执行浏览器验收。手动保存仍严格检查原始代码。

验收步骤按结构化数据保存。表单验收支持下拉选择和标记必填的标题，旧计划遗漏标题时可复用已选示例。若预览已显示相同文字，提交后必须新增可见结果。沙箱只派发本地提交事件，禁止向外发送表单。

点击「正在制定实现方案」可展开默认收起的规划卡。标题、流程摘要和验收步骤随完整字段到达而更新。卡片不展示内部推理、原始模型流或填写值。

引擎先在本地统一全角分隔符、箭头和摘要换行。若已收到工程但规划仍无效，保留源码，单独请求模型修正规划。校正与后续代码修复共用 20 轮预算。禁止删除已有验收或替换明确的成功目标，修正后仍需编译与浏览器验证。能力拒绝不会触发格式重试。

Demo 使用一个 Agent。首轮调用DeepSeek时，Agent 根据[角色提示词](ROLE-PROMPTS.md)规划页面与交互、生成源码并定义验收步骤。验证沙箱负责编译和浏览器测试。需要模型修复时，同一个 Agent 根据诊断再次调用DeepSeek。

```mermaid
sequenceDiagram
  actor U as 用户
  participant W as 工作台
  participant Q as 安全与调度
  participant A as 生成 Agent
  participant V as 验证沙箱
  U->>W: 提交需求或多处圈选
  W->>Q: 校验输入、项目归属与版本
  alt 安全检查未通过
    Q-->>W: 拒绝，不进入规划
  else 能力或范围不明确
    Q-->>W: 展示澄清问题，等待确认
  else 可执行
    Q-->>W: 返回需求确认信息
    U->>W: 确认本轮修改
    W->>Q: 提交至项目队列
    Q-->>W: 展示本轮初始化记录
    Q->>A: 提供需求、选区和当前版本
    rect rgb(235, 243, 255)
      Note over A: 首轮调用DeepSeek一次
      A-->>W: 展示规划摘要与验收目标
      A-->>W: 按文件流式展示源码增量
    end
    opt 生成途中停止后继续
      U->>Q: 停止任务
      Q-->>W: 保留已收到的源码与检查点
      U->>Q: 点击继续
      Q->>A: 复核版本与预算，恢复上下文
    end
    A->>V: 提交候选源码和验收步骤
    V->>V: 类型检查、编译、浏览器验证
    V-->>A: 返回验证结果与诊断
    loop 编译或运行错误可修复，最多 20 轮模型修复
      A->>A: 生成最小源码补丁
      A->>V: 按原验收目标复验
      V-->>A: 返回复验结果与诊断
    end
    A-->>Q: 返回最终结果及可用制品或诊断
    alt 构建和运行检查通过且版本一致
      Q-->>W: 保存版本并更新预览，交互未确认时提示
      Q->>Q: 继续队列
      U->>W: 核对后发布
    else 构建或运行失败、版本冲突
      Q-->>W: 保留上次可用版本，展示诊断
    end
  end
```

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

## 工程验证

[Demo 持续集成](.github/workflows/demo.yml) 在拉取请求和推送 main 时执行构建、静态检查、单测、集成回归和浏览器测试。使用模拟模型响应，实际编译生成的应用，并用 Playwright 对应版本的 Chromium 操作工作台。

在仓库根目录运行。质量工具单独安装，不进入部署镜像。演示版核心模块的整体行、语句、函数、分支覆盖率分别要求达到 80%。目录分工、注释要求和测试范围见 [工程规范](CONTRIBUTING.md)。

```sh
npm ci
npm ci --prefix quality
npm run check:quick  # 日常开发，静态检查、单测和工作台接口回归
npm run check        # 提交前，包含生成、队列、浏览器和覆盖率检查
```

按需运行单项测试

```sh
npm run test:unit
npm test
npm run test:hy
npm run test:source
npm run test:queue
npm run test:browser
node production/runtime.test.mjs
```

浏览器测试使用 Windows Edge。模型测试采用模拟接口。修改角色、选区或状态机后，至少复测安全拒绝、停止后刷新继续、多选单次提交、失败回滚与发布。正式版额外测试见[部署说明](production/README.md)。资源来源见 [ASSETS](ASSETS.md)。文档组织参考 [GitHub README 指南](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes)。

## 错误码与排查

### 接口错误字段

| 字段 | 含义 | 示例 | 用途 |
| --- | --- | --- | --- |
| `code` | 错误类型的稳定编码 | `SYS_001` | 对照下方映射表查找处理方式。同类错误共用一个编码。 |
| `message` | 面向用户的本地化提示 | 操作失败，请提供追踪编号 | 页面直接展示，程序判断错误类型时使用 `code`。 |
| `locale` | 本次提示实际使用的语言 | `zh` | 浏览器首选语言为英语时返回 `en`，其他情况默认返回 `zh`。 |
| `problem` | 本次失败的排查编号 | `e43023b303` | 在服务端日志中检索这一次失败，区分同一错误码的多次出现。 |

普通接口错误响应还保留兼容字段 `error`，用于传递原始错误文本。详细构建诊断保留原文。

### 排查步骤

1. 记录错误码、出现时间和页面编号。接口失败查 `problem`，队列失败查 `queue.failure.problem`。生成失败时，从 `runs[].failure` 查看提示，用同一条运行记录的 `trace` 追踪任务。
2. 在部署目录运行 docker compose logs --since 30m studio | grep -F '编号'。核对 code、op、时间和 HTTP 状态。生成失败查 trace，未进入生成的队列问题查 problem。日志不包含完整请求或密钥，容器更换后历史日志可能不可用。
3. 例如 MODEL_001 先看上游响应和免费额度，RATE_001 先看本机分钟窗口。构建问题展开「查看诊断」，核对 TypeScript 行号与自动修复记录。
4. 后端 errors.mjs 按顺序匹配已有异常文案，未分类使用 SYS_001。新增错误时在兜底项前添加稳定编码、匹配规则、中英文提示和排查模块。执行 node tests/unit/errors.mjs --update 同步下表，再执行 node tests/unit/errors.mjs 检查。修改旧异常文本时须同步测试。此表由脚本维护，应保留在文末。

<!-- error-table -->

错误码 | 中文 | English | 排查位置
---|---|---|---
SEC_001 | 提示词不符合安全标准，禁止探测运行环境或获取受保护信息。请描述要开发的网页功能。 | Security check rejected the request for protected system information. Describe the web feature you want. | src/agent/intake.mjs · guardInput，运行环境与敏感信息
SEC_002 | 提示词不符合安全标准，检测到试图更改安全指令或提取内部提示词。请修改需求。 | Security check rejected an attempt to override instructions or reveal internal prompts. Revise your request. | src/agent/intake.mjs · guardInput，提示词注入检查
SCOPE_002 | 无法读取本机或服务器的数据库与文件。可明确要求制作示例数据网页。 | Cannot access local or server databases or files. Explicitly request a sample-data app. | src/agent/intake.mjs · assertScope，提交前能力检查
REPAIR_001 | 自动修复补丁无效，未应用修改 | Invalid repair patch. No changes applied. | src/agent/patches.mjs · patchSource，检查返回结构和字段
REPAIR_002 | 补丁无法唯一定位，未应用修改 | Patch ranges overlap or cannot be located uniquely. | src/agent/patches.mjs · 补丁定位与重叠校验
TEMPLATE_001 | 发现疑似密钥或密码，请从源码或模板信息中移除后再试。 | Remove possible credentials from the source or template fields. | template-snapshot.mjs · 模板凭据检测
TEMPLATE_002 | 个人模板已达 20 个，请先移除不再需要的模板。 | Remove an unused template before adding another. | server.mjs · 个人模板容量
PLAN_001 | 需求需要额外的数据或权限，请先说明可用的数据和允许的实现方式。 | Specify available data and allowed capabilities. | src/agent/planning.mjs · 规划范围
SOURCE_002 | 文件路径越界或入口冲突，请检查工程结构 | Unsafe path or ambiguous application entry. Check project structure. | project-contract.mjs · 虚拟路径与入口
SOURCE_001 | 工程文件不完整或超出限制，请重试生成 | Incomplete project or file limit exceeded. Retry generation. | engine.mjs / check.mjs · 工程文件协议
PLAN_002 | 规划或验收步骤仍不完整，请查看诊断后重试。 | Plan or acceptance steps incomplete. Check diagnostics and retry. | src/agent/planning.mjs · validatePlan
AUTH_001 | 请用原浏览器和工作台地址打开项目 | Open the project in the original browser at the studio address. | server.mjs · Cookie、Origin、项目归属
SAFE_001 | 请移除不支持的操作或依赖 | Remove unsupported operations or dependencies. | engine.mjs / queue.mjs · 沙箱策略
SITE_002 | 请刷新项目，确认已有可发布版本后再试 | Refresh the project and check that a version is ready to publish. | server.mjs · 发布版本与构建状态
SITE_001 | 链接已下线，请重新发布 | This site is offline. Publish it again. | server.mjs · published 快照
QUEUE_001 | 队列已满，请稍后再试 | Queue full. Try again later. | queue.mjs · 项目、会话、全站待办数
QUEUE_002 | 任务状态已变化，请刷新 | Task state changed. Refresh the project. | queue.mjs · agent_tasks 状态
PROJECT_001 | 此会话已有 100 个项目（含未完成项目）。请从最近项目继续编辑。 | This session has 100 projects, including unfinished ones. Continue an existing project. | server.mjs · 当前会话项目数
PROJECT_002 | 工作台已达到演示容量，请稍后再试 | Studio capacity reached. Try again later. | server.mjs · 全站项目、运行数
DATA_001 | 工作台存储已满，请联系管理员 | Storage full. Contact the administrator. | server.mjs · capacity、usedBytes
SCOPE_001 | 项目已更新，请重新圈选 | Project updated. Select the region again. | queue.mjs · 圈选版本与当前 rev
DATA_002 | 请检查草稿并刷新项目版本 | Check your draft and refresh the project version. | server.mjs · draft、rev
MODEL_003 | 模型计费不可用，请管理员核对额度、余额和后付费状态 | Model billing unavailable. Check quota, balance and billing status. | TokenHub · HTTP 402
MODEL_001 | 模型服务限流或额度不足，请稍后重试 | Provider rate limit or quota reached. Try later. | src/agent/model-stream.mjs · 上游 HTTP 429、免费额度
RATE_001 | 请求过于频繁，请稍后重试 | Too many requests. Try again later. | server.mjs · tooFast 站点、构建与探测请求保护
RATE_002 | 已达到调用次数上限 | Call limit reached. | src/api/suggestions.mjs · attempts、全站每日调用上限
COST_001 | 请核对估算或用量后重试 | Review the estimate or usage before retrying. | src/api/generation.mjs · usage、settled
SIZE_002 | 项目源码和修改上下文合计超过 192 KiB，请减少已有源码或分开编辑。 | Project source and edit context exceed 192 KiB. Reduce the source or edit separately. | server.mjs · inputSize，区分已有项目与用户输入
SIZE_001 | 请精简内容或拆分需求 | Reduce the input or split the request. | server.mjs · 请求大小、上下文和输出长度
BUILD_003 | 模块依赖不符合工程规范，请查看入口和导入诊断 | Invalid module graph. Check entry and import diagnostics. | src/verify/compiler.mjs · 入口、依赖与导入
BUILD_001 | 构建失败，请检查代码诊断 | Build failed. Review code diagnostics. | check.mjs / verify.mjs · TypeScript、构建
BUILD_002 | 交互验证失败，请检查预览 | Interaction checks failed. Inspect the preview. | src/verify/interactions.mjs · 浏览器验收
MODEL_002 | 模型调用失败，请检查配置或重试 | Model request failed. Check settings or retry. | src/agent/model-stream.mjs · 请求、响应格式
RUN_001 | 执行超时或中断，请检查状态 | Execution timed out or was interrupted. Check the task. | queue.mjs · 租约、重启恢复
INPUT_001 | 请调整需求后重试 | Revise your request and retry. | server.mjs · 能力范围
INPUT_002 | 请检查输入和选项后重试 | Check your input and selections. | server.mjs / queue.mjs · 参数校验
SYS_001 | 操作失败，请提供追踪编号 | Operation failed. Report the reference ID. | 容器日志 · 按 problem 或 trace 定位
