# EnvShelf

[English](README.md) · 简体中文

面向个人开发者及小型团队的轻量级、自托管环境变量管理工具。

## 产品介绍

通过 **项目 → 环境 → 变量** 组织部署相关配置，在部署时下载对应环境的 dotenv 文件。典型使用特征为少量修改、大量读取。采用 Go、Vue 和内嵌 SQLite，无需外部数据库或配置中心 SDK。业务应用使用下载后的文件运行，不必持续连接 EnvShelf。

## 适用人群

- 管理多个项目及部署环境的个人开发者。
- 在受控基础设施中共享配置和密钥的小型团队。
- 希望在 CI/CD 加入简单下载步骤、减少多份 .env 文件维护成本的开发及运维人员。

## 使用场景

| 适合放入 EnvShelf | 应由其他系统管理 |
|---|---|
| 数据库连接、Redis 地址、API Key、环境标识 | 固定业务规则、普通代码默认值、构建配置及编排 |
| 独立的 dev、test、prod 环境 | 例如订单有效期 30 天，更适合业务系统或数据库（如 t_option） |

只管理随部署环境变化或需要安全分发的值，不要将所有可配置参数放入 EnvShelf。

**典型部署流程：**

1. 维护人员在 Web 界面维护项目对应的 dev、test 或 prod 环境配置。
2. CI/CD 任务使用仅授权该环境的 Access Token，通过 `curl` 下载当前 `.env` 文件。
3. Docker Compose 使用该文件启动或更新业务服务。业务服务运行后可直接使用本地配置，无需持续调用 EnvShelf。

这是部署时主动拉取配置，而不是实时订阅配置。可执行示例见 [CI/CD 集成](#cicd-集成)。

## 核心功能

- 项目和环境管理、变量搜索、复制、默认遮罩、显式查看以及只读环境对比。
- dotenv 导入预览、合并（覆盖或跳过已有键）、全部替换、危险操作确认及单环境 dotenv 下载。
- AES-256-GCM 加密变量值、密码和 Token 哈希存储；键名和备注为明文。
- 只读 Access Token，显式环境授权、可选有效期、撤销及全站/Token IP 白名单。
- 登录用户权限平级、初始账号保护、无公开注册。
- Activity Log、日志保留、备份及离线恢复。
- 浅色/深色主题、配色选择，支持可选 Prometheus 指标、运行信息和 Grafana Dashboard。

## 界面展示

以下是 [2026-12-18 UI Trial 基线](https://github.com/valuetodays/envshelf/commit/153fea266777840b102b6e71d1d4677a91d1285b) 的真实浏览器合成数据截图，后续版本可能存在差异。无生产凭证。

![浅色主题工作区](docs/screenshots/collections-light.png)

![深色主题工作区](docs/screenshots/collections-dark.png)

<details>
<summary>环境对比、导入预览及 Access Token</summary>

![环境对比](docs/screenshots/comparison-light.png)

![dotenv 导入预览](docs/screenshots/import-preview-light-1440.png)

![Access Token 管理](docs/screenshots/settings-tokens-light-1440.png)

</details>

## 快速开始

**Linux AMD64 / Docker Compose**，适用于使用固定版本 [v0.0.2 正式发行版](https://github.com/valuetodays/envshelf/releases/tag/v0.0.2) 的全新部署。已有部署请先阅读[升级及恢复说明](docs/design/07-configuration.md)，不要覆盖数据或密钥。

在 rootful Linux Docker 主机新建私密部署目录；rootless 模式请调整 UID/GID。命令不会覆盖已有密钥和初始凭证。

```sh
umask 077
mkdir -p "$HOME/envshelf"
cd "$HOME/envshelf"
( set -C; openssl rand -base64 32 > master.key )
sudo chgrp 10001 master.key
chmod 0440 master.key
sudo install -d -m 0700 -o 10001 -g 10001 data
( set -C; printf 'ENVSHELF_USERNAME=admin\nENVSHELF_PASSWORD=Aa1%s\n' "$(openssl rand -hex 16)" > .env )
```

在此目录保存为 `compose.yaml`：

```yaml
services:
  envshelf:
    image: 193002818/envshelf:v0.0.2
    restart: unless-stopped
    environment:
      ENVSHELF_USERNAME: ${ENVSHELF_USERNAME:-}
      ENVSHELF_PASSWORD: ${ENVSHELF_PASSWORD:-}
      ENVSHELF_MASTER_KEY_FILE: /run/secrets/master_key
      ENVSHELF_ORIGIN: http://127.0.0.1:18085
    ports:
      - "127.0.0.1:18085:8080"
    volumes:
      - ./data:/data
      - ./master.key:/run/secrets/master_key:ro
```

```sh
docker compose config --quiet
docker compose pull
docker compose up -d --wait
curl -fsS http://127.0.0.1:18085/healthz
```

打开 [http://127.0.0.1:18085](http://127.0.0.1:18085)，初始凭证位于本地私密 .env 文件。初始化变量仅首次生效；请在 Settings 中修改凭证并妥善保存。分别保存原始主密钥和数据。网络部署使用 HTTPS。

原生运行、Windows、源码构建及故障排查见[详细部署与运维参考](docs/history/readme-before-open-source-closeout.md)；已发布镜像见 [Docker Hub](https://hub.docker.com/r/193002818/envshelf/tags)。

## CI/CD 集成

创建项目和环境，填写变量并在 Settings 创建仅授权该环境的只读 Access Token。将 Token 保存在 CI 密钥管理中。使用 GET 下载单个环境，再启动**业务服务**（不是 EnvShelf 本身）。使用私密部署目录、HTTPS 及可信 Runner；关闭命令跟踪，不打印 Token 或 dotenv 内容。

```sh
set -eu
umask 077
: "${ENVSHELF_URL:?Set the HTTPS base URL}"
: "${ENVSHELF_TOKEN:?Inject a CI secret}"
: "${ENVSHELF_COLLECTION_ID:?Set the granted environment ID}"
tmp=$(mktemp .env.XXXXXX)
trap 'rm -f "$tmp"' EXIT
curl --fail --silent --show-error --output "$tmp" \
  --header "Authorization: Bearer $ENVSHELF_TOKEN" \
  "${ENVSHELF_URL%/}/api/v1/collections/$ENVSHELF_COLLECTION_ID/export"
mv -f "$tmp" .env
docker compose --env-file .env up -d
```

临时文件保证下载失败时不替换已有 .env。不要提交、上传为 CI 产物或公开下载文件。撤销/轮换 Token 不会擦除已下载文件；不再需要时妥善清理，限制业务部署目录权限。

Compose 的 `--env-file .env` 用于配置插值。如果希望将变量注入容器，应在该服务中显式配置 `env_file: .env`（或在 `environment:` 中映射所需变量）。两者用途不同。确认目标解析器兼容导出语法，部署前使用合成配置验证。

[导出授权接口契约](docs/design/09-access-token-and-ip-whitelist-design.md#res-0405-06--export-endpoint-and-authorization)。

## 配置说明

| 配置项 | 作用 |
|---|---|
| ENVSHELF_USERNAME / ENVSHELF_PASSWORD | 仅首次初始化；密码 12–72 Unicode 码点、最多 72 UTF-8 字节，包含 ASCII 大小写和数字 |
| ENVSHELF_MASTER_KEY_FILE 或 ENVSHELF_MASTER_KEY | 二选一；32 随机字节标准 Base64 编码，原始密钥用于恢复 |
| ENVSHELF_DATA_DIR | 本地持久化目录（默认 data） |
| ENVSHELF_LISTEN_ADDR | 监听地址（原生默认 127.0.0.1:8080） |
| ENVSHELF_ORIGIN | 浏览器访问的精确 origin，含协议及非默认端口 |
| ENVSHELF_REAL_IP_HEADER_NAME / ENVSHELF_TRUSTED_PROXIES | 可选客户端 IP 请求头及可信代理 |
| ENVSHELF_ACTIVITY_RETENTION_DAYS | 审计保留 1–3650 天，默认 90 天 |
| ENVSHELF_METRICS_ENABLED / ENVSHELF_METRICS_ALLOWED_IPS | 可选监控端点及 IP 限制 |

网络访问应配置 HTTPS 反向代理及精确 origin，保留 Host 和 Origin，限制后端可达性，仅信任已知代理覆写的请求头。详见[配置、网络安全和恢复](docs/design/07-configuration.md)。

## 性能表现

### 已实施的性能优化

围绕高频配置读取及常见界面操作优化，而非追求所有接口的最高 QPS。

| 优化项 | 做法与实际效果 |
|---|---|
| Activity Log 时间索引 | 增加针对时间排序的索引，改善最新及深分页日志查询；针对稀疏的剩余筛选条件，使用受控查询避免过量索引遍历。合成 5 万行实验中，最新页 P95 从 33.015 降至 0.202 ms，深分页从 68.569 降至 1.073 ms；索引增加 876 KiB，合成批量写入中位耗时增加 18.3%。[实验](docs/testing/phase-07-perf-03-04-activity-index.md) |
| 变量批量读取 | 导出、全部查看、环境对比从逐变量查询改为批量有序读取密文，保留逐行认证解密、权限校验、事务与审计语义。每环境 1000 个变量的隔离核心基准中，单次操作 CPU 耗时分别从 10.06 降至 2.35 ms（导出）、9.27 降至 1.64 ms（查看）、20.59 降至 4.10 ms（对比）。[实验](docs/testing/phase-07-perf-03-05-bulk-variable-read.md) |
| 减少前端冗余请求 | 变量修改后刷新当前项目，同项目内切换环境避免重复获取项目列表，Token 授权资源按需加载。保留权威数据刷新、遮罩、过期响应防护及授权保障。[前端优化](docs/tasks/phase-07-frontend-requests.md) |

前两项为针对性合成前后对照实验，并非端到端 HTTP 加速比例或生产实例实测；批量读取实验测量核心 CPU 耗时，不是请求墙钟耗时。

### 部署导出性能实测

来自完整通过的 [CI #575 第二轮 U02](https://github.com/valuetodays/envshelf/actions/runs/51887017668/job/160459192525)：使用已发布 Trial v-trial-20261220-02，Linux 隔离回环服务，合成数据，每组 50 次完整响应 Bearer GET 请求，1 或 5 并发客户端，不含预热、准备和清理时间。

| 变量数 | 并发客户端 | 成功 | 请求/秒 | P95（ms） |
|---:|---:|---:|---:|---:|
| 10 | 1 | 50/50 | 489.06 | 2.21 |
| 10 | 5 | 50/50 | 766.59 | 11.12 |
| 100 | 1 | 50/50 | 326.06 | 3.70 |
| 100 | 5 | 50/50 | 417.74 | 27.97 |
| 1000 | 1 | 50/50 | 94.15 | 10.50 |
| 1000 | 5 | 50/50 | 96.20 | 133.82 |

六组共 300 次请求全部通过，服务端计数精确，并通过安全及清理校验。不同运行间数值有差异，此短时固定请求结果**不代表最大 QPS、持续负载能力或生产 SLA**。U01-B/C 在一次性 CI 服务中验证 300/1500 个浏览器动作，未建立独立目标/Prometheus 负载完全验收。见[阶段性能证据](docs/testing/phase-07-closeout.md)。

## 资源占用

在 **Linux AMD64 Trial v-trial-20261224-01** 实际部署中，分别运行 5 worker 浏览器稳定性测试，已有累积审计历史。Prometheus 采样；CPU 100% 表示单逻辑核心，RSS 是进程内存而非容器内存。

| 指标 | 30 分钟 | 60 分钟 |
|---|---:|---:|
| 成功循环 | 300/300 | 600/600 |
| 活跃期平均 CPU | 5.149% | 5.248% |
| 活跃期采样 RSS 峰值 | 29.43 MiB | 28.14 MiB |
| SQLite DB 增长 | 1216 KiB | 2424 KiB |
| Activity GET P95 | 111 ms | 106 ms |

以上是观察结果，不是严格匹配 A/B 实验、跨硬件保证、无内存泄漏证明或完整资源验收。[实际部署观测报告](docs/testing/phase-07-perf-03-07-matched-regression-plan.md#8-accumulated-history-candidate-retry--pass-2026-12-24)。

配置 `ENVSHELF_METRICS_ENABLED=true`，可用 `ENVSHELF_METRICS_ALLOWED_IPS` 限制采集来源。通过私有网络采集 `/metrics`，`/info` 返回运行身份。在 Grafana 导入 [Dashboard JSON](deploy/grafana/envshelf-dashboard.json) 并选择已有 Prometheus 数据源；公网代理应屏蔽两端点。[监控配置](docs/design/07-configuration.md#prometheus-monitoring)。

## 产品边界与局限性

### 工程取舍

- 保留内嵌 SQLite 及单实例服务以降低运维成本，不依赖独立数据库、Redis 或分布式协调服务。这是主动选择的产品边界，不代表可以无限扩展。
- 采用针对性索引，而非为所有审计筛选建立索引；接受时间索引带来的存储及写入成本，低频管理查询优化优先级较低。保留日志保留策略及正确性。
- 不引入持久化明文缓存，保留身份认证、授权、认证加密、原子性及审计处理，通过减少不必要工作优化性能，不以牺牲安全或正确性换取数字。
- 当前 bcrypt cost 12 密码哈希配置相较早期 Argon2id Trial 降低内存压力，代价是对并行硬件猜测的抵抗能力较弱；仍需强密码及受限认证尝试。

### 当前边界及尚未验证的范围

- 单实例自托管及本地 SQLite，不提供分布式协调、高可用、服务发现或持续配置推送。
- 登录用户业务权限平级，不提供多租户/RBAC 隔离，应控制用户访问范围。
- 一个环境最多 1000 个变量、总值 1 MiB、单值 65536 字节；导入上限 8 MiB 及 1000 个赋值。不同 dotenv 方言并非完全兼容。
- 部分低频管理操作不追求高 QPS，创建 Project 的长尾及积累历史成本可能变化。优化后 120 分钟稳定性和完整独立目标测试暂缓。
- 独立目标/Prometheus 工作负载、余下集成及资源证据，以及全面的 UI 无障碍、缩放、主题和语言跨页面检查尚未完全验证；不宣称 WCAG 符合性或完整验收。
- Trial 不等于正式发行版。升级前备份数据及密钥；当前 bcrypt 构建不支持旧 Argon2id Trial 数据库。
- 仅变量值加密，解密查看及导出文件为明文；危险管理操作无撤销功能。

## 相关文档

- [配置及恢复](docs/design/07-configuration.md)
- [详细部署和运维参考（历史 README，英文）](docs/history/readme-before-open-source-closeout.md)
- [产品决策](docs/product/03-product-decisions.md)及[架构](docs/design/02-system-architecture.md)
- [API 契约](docs/design/core.openapi.yaml)
- [性能证据及限制](docs/testing/phase-07-closeout.md)
- [研发进度](PROGRESS.md)和[工程规范](AGENTS.md)

## 开源许可

MIT，见 [LICENSE](LICENSE)。
