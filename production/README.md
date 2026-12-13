# 正式版微服务设计

以下两图描述独立部署的目标方案，尚未实施。点击图片可放大查看。

## 01 · 服务部署架构图

[![服务部署架构图，展示独立服务、异步事件、数据归属和信任边界](service-architecture.svg)](service-architecture.svg)

## 02 · 核心交互时序图

[![交互时序图，覆盖需求授权、生成与续写、验证与圈选、发布与回退](service-interaction.svg)](service-interaction.svg)

---

## 当前代码与部署说明

适合把工作台与生成任务独立扩容。当前实现覆盖创建、查询、继承已验证工程、预览、发布。演示版的多选气泡、停止续写、版本面板和完整模板库尚未移植。当前没有为此版本新购资源或完成云端验收。

```mermaid
flowchart TD
  UI[React 工作台] -->|同源 HTTPS| Go[Go SCF Web API]
  Go --> SQL[(TDSQL-C MySQL)]
  Go --> Source[(私有 COS 源码与构建产物)]
  Timer[SCF 定时触发器] --> Py[Python SCF 调度]
  Py -->|领取租约及提交结果| Go
  Py -->|内网 HTTPS| Runtime[Node 生成服务]
  Runtime --> Model[混元]
  Runtime -->|Unix socket| Sandbox[无网络验证容器]
  Go -->|发布已验收 HTML| Site[(独立 COS 站点桶)]
  Site --> CDN[EdgeOne 加速域名]
```

## 构建与测试

在仓库根目录先执行 npm ci 和 npm run build。Go 1.24+、Python 3.11+、Node 22.22+。以下命令在仓库根目录的 Bash 中运行。

```sh
(cd production/web && npm ci && npm run build)
(cd production/api && go test ./... && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o studio . && chmod +x scf_bootstrap && zip ../../api.zip studio scf_bootstrap)
(cd production/agent && python -m unittest && zip ../../agent.zip index.py)
node production/runtime.test.mjs
```

最后一项需要 Edge，可用 BROWSER_PATH 指定 Chromium。测试注入模拟模型流，实际编译并操作嵌套 iframe。

## 部署顺序

1. 准备 VPC 内 MySQL 8 兼容实例，在空库执行 [schema.sql](api/schema.sql)。创建两个独立 COS 桶，私有桶禁止公网读取，站点桶只授权加速服务回源。EdgeOne 配置独立 HTTPS 站点域名，保留对象路径与 HTML 类型，按内容哈希缓存。工作台和用户作品必须分域。
2. 参考根目录 [compose.yaml](../compose.yaml) 单独运行 verifier 服务。生成服务从仓库根目录启动 `node production/runtime.mjs`，挂载相同的验证 socket。配置 CHECK_SOCKET、HY_KEY、HY_ENDPOINT、RUNTIME_TOKEN。仅在内网 TLS 网关后暴露 9000 端口。验证容器禁网，不能挂载模型凭证。
3. 将 api.zip 部署为 Linux x86_64 [腾讯云 Web 函数](https://cloud.tencent.com/document/product/583/56126)，启动文件 scf_bootstrap，端口 9000。设置 MYSQL_DSN、STUDIO_ORIGIN、EDGE_ORIGIN、PRIVATE_BUCKET_URL、SITE_BUCKET_URL、WORKER_TOKEN。Origin 不带末尾斜线。通过密钥管理注入最小权限的 TENCENTCLOUD_SECRET_ID、TENCENTCLOUD_SECRET_KEY 和可选 TENCENTCLOUD_SESSION_TOKEN，临时身份到期前轮换。公网只路由 /api/，/internal/ 仅允许调度服务访问。
4. agent.zip 用 Python 事件函数入口 index.main_handler。设置 WORKER_ORIGIN、WORKER_TOKEN、RUNTIME_ORIGIN、RUNTIME_TOKEN。两组地址使用内网 HTTPS，两组令牌独立且至少 32 个随机字节。建议超时 660 秒，初始并发 1。定时领取一条任务，租约 12 分钟。启用定时器会产生调用费用。
5. 将 web/dist 部署到工作台 HTTPS 域名，同源反向代理 /api/ 到 Go，保留 Origin 和 Cookie。依次验收新会话、重复幂等键、越权拒绝、排队、验证失败、从成功版本继续、发布后访问 CDN 地址并对比内容摘要。

## 运维边界

Go 在同一事务里写入任务并扣减每天 10 个全站任务名额，按 UTC 重置。任务数不能替代实际金额上限，请同时设置模型侧额度。Python 调度与生成引擎分离，规划和首轮实现共享一次模型调用。匿名 Cookie 依赖 HTTPS。正式公网开放前需完成身份与滥用管控、密钥轮转、租约故障演练、数据库备份恢复、费用告警和全链路监测。未验证 CDN 回源前不要对外宣称已完成加速。
