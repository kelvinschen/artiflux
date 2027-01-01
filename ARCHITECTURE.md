# Artiflux 架构设计

Artiflux 让人和 Agent 围绕同一份原件评审。**一份 Artifact 只有一条交付历史，同一时刻只有一处接受写入。** 默认在开发机上保存和评审。首次 `share` 把这条历史连同反馈移交给团队，后续仍从原目录交付。登录团队不会改变其他 Artifact 的归属。

例如，开发者在本机交付 `night-review/v3`，随后分享给设计师。设计师在第 3 版留下 `night-review/note@5`。开发者从原目录交付第 4 版后，设计师能在新版看到这条待办，点开仍然定位到第 3 版的原文。两人共用版本号、讨论和解决记录，无需另建评审对象。

[调用路径](#本机与团队如何协作) · [交付与存储](#交付和存储) · [分享与接手](#分享与后续交付) · [处理反馈](#反馈如何保存和处理) · [会话监听](#在当前-agent-会话中监听) · [部署与身份](#服务与身份) · [验证](#如何验证)

## 本机与团队如何协作

这里的「本机」指运行 CLI、持有工作目录的开发机。即使通过 SSH 转发端口在另一台电脑上打开网页，工作稿和本机数据仍留在开发机。

```mermaid
flowchart TD
  CLI[CLI] --> Desk[按 Artifact 解析归属]
  Desk -->|进程内调用| Local[本机应用]
  Desk -->|团队请求| TeamHTTP[团队 HTTP 服务]
  Web[浏览器] -->|本机链接| LocalHTTP[本机 HTTP 服务]
  Web -->|团队链接| TeamHTTP
  LocalHTTP --> Local
  TeamHTTP --> Team[团队应用]
  Local --> LocalStore[本机 Git 与 SQLite]
  Team --> TeamStore[团队 Git 与 SQLite]
```

本机和团队运行同一套 TypeScript 应用。CLI 操作本机数据时直接打开存储，访问团队时直连归属服务器。浏览器始终向打开链接的站点请求数据。本机 HTTP 服务只为网页提供入口，停止它后，CLI 仍能交付、读取、比较、处理标注和监听。

| 操作 | 本机 Artifact | 已分享的 Artifact |
| --- | --- | --- |
| 编辑、`preview DIR` | 从开发机工作目录读取 | 仍在开发机，团队看不到工作稿 |
| `deliver DIR` | 本机固定整个目录 | 开发机计算清单，团队校验后追加版本 |
| `show`、`diff` | 本机读取历史和原件 | 团队计算差异，按需取回指定版本的原件 |
| `annotate`、`watch` | 直接访问本机 SQLite | 向团队服务器读写、监听 |
| `list` | 列出本机历史和工作目录 | 只列本机已知的团队入口，未知的版本和待办数量留空 |

`list` 不联系团队。断网时，本机 Artifact 照常使用，已分享的工作稿仍可编辑和预览。团队历史、反馈和新交付需要联网。团队可以在开发机关机后继续评审。

### 代码分工

| 入口 | 职责 |
| --- | --- |
| [CLI](src/cli/main.ts) | Commander 定义参数、帮助和互斥选项，命令将应用结果输出为文本或 JSON |
| [Agent 入口](skills/artiflux/SKILL.md) | 宿主根据描述选择 Skill。Agent 运行 `artiflux skill` 获取与当前 CLI 一起发布的[工作流](src/cli/skills/artiflux/SKILL.md)，按需运行 `artiflux skill read <path>` 读取专题。两条命令都直接读取 CLI 旁的 Markdown，无需打开数据库或启动服务 |
| [Desk](src/app/desk.ts) | 解析引用、选择归属地、维护当前监听的游标。[Remote](src/app/remote.ts) 封装团队请求，[分享流程](src/app/share.ts) 负责移交 |
| [交付](src/app/library.ts) 与 [反馈](src/app/annotations.ts) | 在持有数据的一端执行预览、版本、文件、标注和页面结果操作 |
| [存储](src/storage) | 文件系统读取工作稿，系统 Git 管理固定内容，Node 内置 SQLite 存储可变记录 |
| [HTTP 服务](src/server/server.ts) | Hono 和 Node 适配器处理路由、静态资源、访问检查、请求上限和错误响应。[网页 API](src/server/api.ts) 与 [团队传输](src/server/remote.ts) 共用应用层 |
| [共享类型](src/core) 与 [网页客户端](src/web/client.ts) | 共用引用、定位和请求结构。Zod 校验请求，路由导出的 `Api` 类型约束 Hono Client 的输入输出，浏览器只导入服务端类型 |

## 名字、引用与工作目录

| 对象 | CLI 引用 | 浏览器路径 | 内部依据 |
| --- | --- | --- | --- |
| Artifact | `night-review` | `/a/night-review` | 稳定 ID（`af_…`）和一条 Git 分支，默认打开最新版 |
| 固定版本 | `night-review/v3` | `/a/night-review/v3` | Artifact ID 和该分支上的第 3 个提交 |
| 标注 | `night-review/note@5` | `/a/night-review/note@5` | Artifact 内的序号，指向原提交、位置和讨论 |

首次交付者用 `--name` 主动命名。名字在站点内唯一，最长 255 个字符，由小写英文字母和数字组成，词间用单个连字符分隔。优先表达项目和用途，例如 `rail-night-review`。`--title` 可用中文介绍整份产物，`-m` 描述这次交付。

版本号按 Git 第一父链从早到晚排列。标注号在整份 Artifact 内从 1 递增，删除后不复用。不同 Artifact 可能拥有相同的提交，因此反馈同时记录 Artifact ID 和提交 SHA。

[引用解析](src/core/refs.ts)接受名字、稳定 ID 和完整链接。浏览器链接带站点，CLI 按名字在本机和已知团队入口中查找。多个站点有同名产物时返回 `AMBIGUOUS` 和候选信息，用 ID 或完整链接消歧。新机器先登录对应站点，再用完整链接查询，例如 `artiflux show https://art.example.com/a/night-review`。本机会记住找到的入口，后续可用短名。读取不会建立目录关联或推进交付基准。

工作目录存放可编辑文件，必须与数据目录分开。[CLI 的交付指引](src/cli/skills/artiflux/SKILL.md) 建议把新产物放在项目的 `.artiflux/artifacts/<name>/`。既有目录、构建输出和临时目录都可直接交付。Artiflux 按目录的真实路径登记关联，工作区只决定推荐位置。

- `preview DIR` 读取工作稿，随文件变化刷新。无需命名，不创建版本，也不能在工作稿上写标注。
- `deliver DIR --name NAME` 建立关联，之后 `deliver DIR` 沿用它。`--file` 只决定打开哪个文件，交付范围始终是整个目录。
- 一个目录只能关联一份 Artifact。换目录用 `--to` 续接，成功后更新关联。已分享的系统临时目录每次都要显式指定目标，防止路径被复用后误传给团队。

## 交付和存储

### 哪些数据需要保存

`ARTIFLUX_HOME` 默认为 `~/.artiflux`。每个实例有自己的数据目录。每份 Artifact 的归属地保存完整的 Git 分支和反馈，开发机另行保管工作稿。

```text
night-review/                       ~/.artiflux/
  index.html                          history.git/
  style.css                             refs/heads/artifacts/af_…
  review.md                               #1 ── #2 ── #3 ── #4
                                      catalog.sqlite
                                        artifacts   ID、名字、目录、归属地、base、移交状态与标注序号
                                        previews    独立预览的目录
                                        notes       定位、截图、意见、状态、作者、回复
                                        receipts    标注提交的幂等回执
                                        results     文件、key、作者、payload
                                        inputs      提供给已启动监听的短期输入
                                        remotes     已登录的服务器与令牌
                                        tokens      本服务器成员的令牌摘要
                                        secret      本实例的签名密钥
                                      cache/        按需展开的整版快照和截图
```

首次启动时，Git 仓库和 SQLite 数据库各自在临时目录初始化完成后才放到正式路径。并发启动的进程共用最先完成的仓库和数据库。SQLite 使用 WAL。

### 固定一次交付

1. 扫描目录，排除符号链接、隐藏项和 `node_modules`，在回执的 `skipped` 中列出。批量计算 Git 对象，用私有临时索引组装目录树。交付前后核对清单，发现并发改动就中止。
2. 如果目录树与上次相同，复用原编号和说明。否则用 `commit-tree` 创建提交。
3. 在 SQLite 写事务中复核名字、目录和移交状态。用 `update-ref` 校验旧分支指针并前移，防止覆盖另一进程刚完成的交付。失败时 SQLite 回滚，未被引用的 Git 对象留待清理。Git 与 SQLite 之间没有跨库原子提交。

Git 分支由 Artiflux 维护，历史只追加。手动改写会改变编号，存储中的反馈仍然指向原 SHA。缺失的提交不会自动匹配到同编号的其他内容。交付不动业务仓的工作树、索引或全局 Git 配置。

### 读取历史与原件

`list` 一次列出分支，再让 Git 一次遍历命中的第一父链，按分支计算最新编号。分支共享提交时也能分别计数。`show NAME` 还会比对工作目录，返回 `undelivered_changes` 和版本列表。CLI 查看原件时用 `checkout-index` 展开整版只读快照，HTML 因此仍能找到自己的样式和图片。查看不会改变列表排序。

团队的 `show` 按需获取版本信息和文件清单，在开发机检查工作稿。请求文件或标注原件时，只传指定版本的 Git 树，在临时仓库中校验并展开到 `cache/`。`diff` 在归属地计算，文件改动由 `git diff-tree` 生成。浏览器预览通过 [内容服务](src/server/content.ts) 复用固定版本的文件清单，用常驻的 `git cat-file --batch` 读取内容，无需展开快照。

工作目录丢失时，`artiflux show night-review/v3 index.html` 仍能取回第 3 版原件。手写原型可以从快照复制到可写目录继续，构建产物应从源码重新构建。快照只能找回已经交付的内容。

## 分享与后续交付

### 首次分享

`share NAME [SERVER]` 默认预览，只有一个已登录站点时可以省略服务器。预览列出目标链接、版本数、历史中出现过的文件（包括后来删除的文件）、标注数和页面结果数。确认分享意味着团队成员能看到整条历史、已提交的反馈和后续交付。工作稿和页面草稿留在原处。

CLI 用 `--yes` 确认。Agent 需要用户明确授权才能确认分享。回环地址上的本机网页也能通过 `/api/share` 调用同一移交流程，成功后尝试复制指向最新版的团队链接。

默认沿用原名。预览和确认都检查名字，另一份 Artifact 占用目标名时返回 `NAME_TAKEN`。首次分享可以用 `--as rail-night-review` 指定两端都可用的名字，成功后两端一起改名。若本意是接手团队已有的产物，应核对它的版本并从工作目录用 `--to` 续接。分享不会合并两条历史。

| 阶段 | 开发机 | 团队服务器 |
| --- | --- | --- |
| 确认目标 | 在写事务中记录 `outgoing`，冻结这份 Artifact 的写入，保留原名和数据 | 按稳定 ID 和目标名检查是否已经接收 |
| 传输历史 | 按分享账号重建提交署名，保留文件树、顺序、时间和说明，发送 Git pack | 用 `index-pack --strict` 读取，核对直线历史、作者、文件类型和路径，登记 `incoming`，暂不开放评审 |
| 传输反馈 | 按版本号发送标注、截图、讨论、解决状态及各作者最后确认的页面结果 | 将反馈关联到对应版本的新提交。完成时保留最大标注号，包括已删除标注占用的号码，随后开放评审 |
| 收到回执 | 登记团队地址、当前名、原名和交付基准，释放本机分支和已移交的反馈 | 独立维护完整历史，接受后续写入 |

**移交保留 Artifact ID、版本号和标注号。** 重建署名后 Git SHA 可能变化，所以跨站引用使用版本号和标注号。历史导入不会向监听者重新发送旧反馈。

### 中断、重试与旧链接

- 团队明确拒绝且尚未接收时，解除本机写入冻结。接收进度不确定或只完成了一部分时，保留移交状态。使用原账号和原命令重试，包括原来的 `--as`。团队按 ID 复用已接收的数据，避免产生两份可写历史。
- 如果团队已开放评审但回执丢失，重试会取回本机移交的最后一版所对应的团队提交作为基准。即使同事已经追加新版，本机也不会误认自己已整合它。移交完成后再次 `share NAME` 只返回团队链接。
- 本机服务收到旧的 `/a/…` 链接后，重定向到团队，保留版本、标注、文件与对比参数。使用 `--as` 后原名在本机仍被占用，供旧链接跳转。CLI 使用新名字。工作稿预览仍在本机。
- 已经打开的评审页检查到移交后跟随新地址。有未提交内容时保留原页，允许复制文字后到团队页重新定位、提交。

### 在原目录继续，或从另一台机器接手

分享后，开发机保留工作目录、团队入口、目录关联、交付基准 `base` 和按需缓存。`base` 是**这个目录上次成功对齐的团队提交**。每台开发机独立记录。只读操作、监听和清理缓存都不会推进它。只想评审的人凭链接即可参与，无需工作目录。

每次团队交付都提交完整清单，缺失的路径代表删除。CLI 对照最新版的对象 ID，只上传无法复用的文件内容，同一份内容只传一次。例如只改了 `style.css` 就无需重传旁边的 80 MB 视频。修改视频本身则可能需要重传整个文件。

| 工作目录与团队最新版的关系 | 交付行为 |
| --- | --- |
| 内容相同，含首次接手、回执丢失后重试 | 复用最新版，关联目录并记录基准 |
| 内容不同，基准仍是最新版 | 团队核对清单、文件内容和预期提交，条件更新分支 |
| 内容不同，目录没有基准 | 列出本次拟新增、修改和删除的文件，等待核对 |
| 内容不同，同事已先交付 | 指出基准以来的团队变化，先查看差异并整合 |

`--to night-review` 只选择目标。`--to night-review/v4` 指定本次预期的最新版，完整版本链接含义相同。指定的版本必须存在，只有追加时才要求它仍是最新版。成功新建或复用后才更新目录关联和基准。

例如本机基于第 3 版改颜色，同事先在第 4 版加入 `product.md`。直接提交旧目录会丢掉这个文件，CLI 因此会提示冲突。核对并整合后再交付。

```sh
artiflux diff night-review/v3 night-review/v4
# 将 product.md 等改动整合进工作目录，必要时重新构建
artiflux deliver ./night-review --to night-review/v4
```

核对期间如果又出现第 5 版，第 4 版就不能用来追加。Artiflux 不自动合并文件，需要重新核对差异。

## 反馈如何保存和处理

### 原件与位置

- 新建标注必须指向固定版本。Web、CLI 和 SQLite 共享 `target` 和 `positions`。`target` 是原文件路径，整版标注省略它。`positions` 包含该文件上的所有选区，空数组表示整文件或整版。HTML 元素的位置保存选择器、引文和可选样本上下文。
- CLI 先在指定提交的文件清单里匹配完整路径，未命中再把 `文件:起始行-结束行` 解析为源码位置。行号从 1 开始，包含两端，筛选时任一选区相交即命中。
- Markdown 拖选使用浏览器 Range 和 CSS Custom Highlight。松手时先将文字范围转为块位置和块内偏移，同一帧接续高亮并聚焦输入框。源码选区始终吸附整行，服务从对应 Git 对象读取原文。JSON 保存 JSON Pointer。表格保存源行和列，不依赖排序后的显示顺序。
- 图片、SVG 和视频当前帧直接裁剪。视频的点和区域带 `time`，点选时截图保留整帧，因为只凭秒数和坐标难以找回画面。标到之后某一刻时另存 `end_time`，截图仍是 `time` 那一帧。音频用 `time` 位置保存 `start` 和 `end`，单位为秒，两者相等表示一个时刻。HTML 框选在沙箱中重绘，样式和图片从本次交付读取。可用时将 PNG 与标注在同一个 SQLite 事务中保存。列表只读尺寸，侧栏按需请求图片。`show NAME/note@5` 按需提取只读原件和截图。

### 一次提交，多条独立讨论

[标注模块](src/web/annotation) 的 `useBatch` 只在当前页面、当前版本暂存草稿。`Enter` 暂存并继续，暂停标注、切换文件都保留草稿。提交前可改写或删除，刷新或关闭页面会丢失。点击「提交」或在输入框按 `⌘/Ctrl + Enter` 才将暂存项和当前输入一起送往 `/api/complete`，成功后退出标注模式。

应用先校验全部位置和截图，再在一个 SQLite 写事务中分配标注号、保存讨论、记录请求回执，并写入一条包含全部新标注的 `note` 输入。任一项失败，整次提交都不生效。回执不确定时，原样重试可取回原编号。复用同一请求标识却改变内容会返回冲突。提交后每条标注都有自己的引用、回复和状态，无需维护一份独立的批次对象。

- 整文件与整版意见同样可以回复和解决。没有标注不代表通过。交付新版不会自动关闭或迁移旧意见。
- 网页只能修改自己的意见。已有回复时可撤回原文并保留讨论。在已解决的讨论里追问会重新打开它。CLI 普通回复保持原状态，`--resolve -m` 在一次事务中写入回复和解决记录。
- HTML 页面可用 `window.artiflux.setContext(data)` 给后续点选附加样本信息。定位按 JSON 值匹配，上下文对象的键顺序不影响结果。`window.artiflux.submit(key, payload)` 由宿主请求用户确认。确认后返回 `true`，按版本、文件、key 和作者保留最后一次确认的结果。取消、页面隐藏、标注框占用或缺少用户操作时返回 `false`。确认按钮延迟启用，避免误触。

### 查询与跟进

| 命令 | 读取范围 |
| --- | --- |
| `annotate night-review` | 跨版本的未解决标注和最新版页面结果 |
| `annotate night-review/v3` | 第 3 版的标注（含已解决）和页面结果 |
| `annotate night-review/note@5 --json` | 单条完整讨论、原始定位和样本上下文 |
| `show night-review/note@5` | 对应版本的只读原件和可用的截图 |

Agent 先核对原讨论，再逐条回答。需要修改产物时先交付新版，完成后在原讨论中回复并解决。仍有疑问的标注保持打开。例如第 3 版的意见在第 4 版得到处理，可以运行 `artiflux annotate night-review/note@5 --resolve -m '已提高余票亮度，见 night-review/v4'`。

## 在当前 Agent 会话中监听

**反馈能否保存与是否有人监听无关。** `watch` 只把新的网页输入交给主动监听的会话。没有监听者时仍能从讨论中找回意见。多个监听者各自接收匹配的输入，互不消费对方的记录。

```mermaid
sequenceDiagram
  participant W as 浏览器
  participant A as 归属地应用
  participant C as watch 进程
  participant H as 当前会话
  C->>A: 记录当前末尾
  W->>A: 同时提交两条标注
  A-->>W: 保存成功，返回两个标注号
  C->>A: 查询游标之后的输入
  A-->>C: 一条包含两处意见的输入
  C-->>H: 宿主读取一行 JSON
  H->>A: 用 CLI 逐条回复和解决
  W->>A: 查询反馈变化
  A-->>W: 更新讨论和解决状态
```

| `--only` | 触发条件 | 交给会话的内容 |
| --- | --- | --- |
| `note` | 在网页完成一次标注提交 | `notes` 中的每条引用、正文和定位摘要 |
| `reply` | 在网页写下回复，含带文字的解决或重开 | 标注引用、正文和当前状态 |
| `result` | 用户确认页面结果 | 文件、key 和 payload |

CLI 写入、单纯切换状态、编辑、撤回、分享和交付都不会触发输入。Agent 可以从 CLI 回复，不会因自己的回复反复被唤起。

```sh
artiflux watch night-review --json
artiflux watch night-review/v3 --only note --once --timeout 540
artiflux watch night-review/note@5 --once
```

- **范围与输出。** 名字覆盖各版及后续交付，版本引用限定一版，标注引用只接收该讨论的新回复。`--once` 收到第一条匹配输入后退出。`--timeout` 按秒限制总时长，超时成功退出且不额外输出。`--json` 下每次提交占标准输出一行，`Watching …` 和诊断写入标准错误。监听与 `annotate NAME` 的文本摘要将引文限制在 120 个字符，详细上下文按标注引用读取。
- **游标与移交。** 每个进程从启动时的末尾开始，本机每 250 ms 读 SQLite，团队每秒请求一次。新输入写入时清理一小时前的记录。分享期间，已有监听先读完本机输入，再凭稳定 ID 从团队接续，改名不影响它。
- **中断与补查。** 新启动的监听不重播历史。需要同时处理积压和新增意见时，先开始监听，再用 `annotate NAME` 查待办，按引用和正文核对重叠项。投递中断不会回滚讨论。
- **会话边界。** 宿主启停进程、读取标准输出并决定能否在当前轮结束后继续投递。Artiflux 不启动 Agent，不保存会话映射。收到输入后，按[处理反馈](src/cli/skills/artiflux/references/feedback.md)的指引逐条跟进。

## 浏览器的职责

### 版本、待办与已解决的讨论

`src/web/Workspace.tsx` 把版本、文件、内容和讨论拼成评审窗口。`useDelivery` 读取地址指定的版本并跟随新消息，`usePlace` 管理当前文件和标注，并写回地址。`ui/` 里的通用组件不读 Artifact、Git、HTTP 或标注状态。

`src/web/client.ts` 用 [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview) 管理读取、请求取消、回到前台时刷新，以及写入后的重读。评审窗口每 5 秒通过 `/api/head` 查询一次分支指针和反馈戳，CLI 写入的回复无需切换窗口就会出现。写入失败保留表单，等待用户重试。固定版本更新反馈时，预览里的交互状态保留。

- `/api/revision` 返回评审范围内的待办和当前版本的页面结果。最新版跨版本，旧版仅本版，打开的页面保持原范围。`/api/resolved` 先按版本和文件筛选，再按最后一次解决时间倒序返回当前范围内的摘要。侧栏一次取得摘要，浏览器按可见范围渲染列表。解决人、时间和可选备注都取自同一次解决操作。展开讨论、打开标注链接或显示原文标记时，按需读取 `/api/feedback`。
- 文字回复和解决操作在原写事务里记下 Artifact 的反馈序号。浏览器刷新时携带上次看到的序号，得到期间其他人回复或解决的标注编号、文件、作者和是否有文字。点提示时用文件确定侧栏范围，用编号在原列表中展开对应讨论。已解决的标注定位时仍留在「已解决」中。这个序号只在当前站点有效，不随分享移交。浏览器不写阅读记录。

例如 Agent 从 CLI 执行 `--resolve`，即使没有附言，网页仍会提示其他评审者。这个动作不会产生 `watch` 输入。

### 查看器与标注

- `src/web/ui/` 是自有 Design System 的入口。[Base UI](https://base-ui.com/react/overview/quick-start) 处理按钮、弹层、对话框、标签切换和轻提示的交互。[Motion](https://motion.dev/docs/react-motion-config) 处理弹层和标注的动效。工作台遵循 [设计指引](DESIGN.md) 和系统的减少动态效果偏好。视觉变量集中在 [tokens.css](src/web/ui/tokens.css)，预览内容自行决定样式。
- `src/web/annotation/` 管理输入框、讨论列表、标记、写入与重试。它不引用任何查看器，只在 `surface.ts` 里约定查看器将操作变成位置、将位置画在内容上、说明选区能否扩展，并用 `data-adjusts` 标出能调整选区的元素。标记和定位时的闪烁由 `Pin` 与 `useFlash` 提供。`useAnnotating` 管理标注模式、打开的编辑框和送达回执，同一时间只打开一条标注或一个页面结果。浮动输入框的位置由 `useBeside` 交给 [Floating UI](https://floating-ui.com/docs/useFloating) 计算，它也是 Base UI 弹层的底层。Base UI 居中对齐时先平移再翻转，空间不足时会盖住选区，所以这里直接使用 Floating UI。
- `src/web/viewers/` 按文件类型渲染。React Markdown 与 GFM 语法树提供源码位置。KaTeX、beautiful-mermaid、csv-parse 和 `@pierre/diffs` 随对应视图按需加载。JSON、表格、Markdown 和源码共用 `TextReview` 的选区、定位和标记。代码先以纯文本显示，再由 `highlight.ts` 上色。它沿用 `@pierre/diffs` 自带的高亮器，与源码 Diff 共用一套主题，用 CSS Custom Highlight 着色而不改动节点，标注的位置因此不受影响。超过 30 万字的文件和不认识的语言保持纯文本。
- `src/web/bridge.ts` 单独构建，只注入 HTML 预览响应。它在沙箱中收发点选、定位和页面提交消息，上报当前页面和没有加载的内容，并提供内存中的 `localStorage`。页内链接切换页面时，宿主随之切换当前文件，离开本次交付则停止加载。双方的消息格式都定义在 `messages.ts`，页面可以伪造消息，所以宿主收到的字段一律按未知类型处理，检查后才使用。原文件保持不变。普通 HTML 无需安装 SDK。

### 工作稿刷新与版本比较

版本菜单打开时才检查工作稿，先对比目录清单和文件大小，再批量计算没有命中时间戳缓存的文件内容标识。`git hash-object` 在检查时不写对象。文件过滤根据 Git 中该路径的 A、M、D 记录，引用图片变化不会增加 HTML 的改动记录。工作稿只在前台轮询。文本、表格和图片按各自文件更新，其他文件改动时保留筛选、滚动位置和缩放。Markdown 内嵌图片使用各自的文件戳刷新。HTML 可能动态引用任意文件，清单变化时重新载入预览框。固定版本只检查最新提交，发现新交付后由用户选择是否切换。

比较两版时，切换文件保留两侧版本，各自加载对应版本的 CSS 和图片。左侧只读交付内容，右侧一起读取两版的未解决标注和右侧的页面结果。同路径的 Git blob 相同时，源码 Diff 仅在定位行标注时读取原文。点源码标注时用标注所属的交付和行范围找出对应一侧，先展开折叠，再在虚拟列表完成测量后滚动。预览对比只允许在右侧新建标注，源码 Diff 用于定位已有意见。

## 服务与身份

### 开发机上的 HTTP 服务

`preview` 和本机交付会尝试启动或复用后台服务。服务独立于发起它的会话。[服务管理](src/cli/service.ts) 通过 `/api/me` 核对实例签名、进程号、构建和启动方式。CLI 只会替换或停止同一数据目录的自动实例。端口被占用时交付仍然保存，回执标记 `serving: false`，后台日志位于数据目录的 `serve.log`。

| 配置 | 访问与启动方式 |
| --- | --- |
| 默认 `127.0.0.1:4319` | 仅本机访问，无登录。CLI 可自动启动。`ARTIFLUX_PORT` 可指定端口 |
| 显式设置 `ARTIFLUX_HOST` | 手动 `serve`。未启用团队模式时没有登录，访问者能读取工作稿。仅在可信网络使用，非回环实例不提供网页分享入口 |
| 设置 `ARTIFLUX_URL` | 手动部署团队服务，要求身份验证，禁用服务器工作稿预览。对外地址使用 HTTPS，回环地址也可使用 HTTP |

CLI 和本机服务使用相同的数据目录、主机和端口。**端口转发只由 HTTP 层处理。** 本机回环服务接受 `localhost`、`127.0.0.1`、`[::1]` 和任意有效的转发端口，团队与非回环实例要求配置的 Host。浏览器使用相对路径和当前页面的 origin，CLI 输出配置地址。网页写请求还要匹配页面的 `Origin` 和 `X-Artiflux` 请求头。

### 账号与授权

| 来源 | 本机署名 | 团队署名 |
| --- | --- | --- |
| 网页 | 保留名称 `web` | 稳定账号，如 `kyran` |
| CLI | `ARTIFLUX_AUTHOR`，默认 `cli` | 认证账号加工具名，如 `kyran/codex` |

本机署名用于区分来源，不做身份认证。移交时，本机网页意见归入分享账号，CLI 意见保留工具后缀。团队网页身份来自登录会话或宿主，CLI 身份由服务器校验 Bearer 令牌后确定。每个团队站点是一个信任范围，成员可读取和评审站内全部 Artifact。需要隔离的团队各用独立的 `home` 和 `url`。部署步骤见 [README](README.md#部署服务器)。

- **个人设备。** `login URL` 采用[设备授权流程](https://www.rfc-editor.org/rfc/rfc8628.html)。开发机显示代码，用户在已登录的浏览器打开 `/connect` 核对并批准。待批准的代码仅在内存保留 10 分钟。每台设备获得独立的 90 天 CLI 令牌，不能用它登录网页或批准其他设备。
- **自带登录与 CI。** 管理员用 `token add NAME` 发放长期令牌。它可用于网页登录（会话有效期 30 天），也可用 `login URL --token` 从标准输入读取。
- **存储与撤销。** 开发机的 `remotes` 保存站点地址、账号和令牌，服务器的 `tokens` 只保存令牌摘要。`logout HOST` 仅清除本机授权，保留团队引用和工作目录。`token remove NAME` 撤销该成员的全部令牌及自带的网页会话，外部登录权限由宿主管理。
- **协议。** CLI 和服务器通过 `X-Artiflux-Protocol` 核对协议版本，不一致时返回 `PROTOCOL` 并指出需升级的一端。

### 服务端库

[`artiflux/server`](src/server/public.d.ts) 导出 `createArtiflux`。独立部署和嵌入宿主使用同一套应用。以下示例由宿主提供 `session` 和 `sso`，Artiflux 使用站点根路径。

```ts
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { createArtiflux } from 'artiflux/server'
import { session, sso } from './company-sso.ts'

const artiflux = createArtiflux({
  home: '/var/lib/artiflux',
  url: 'https://art.example.com',
  auth: {
    identify: async (request) => (await session(request))?.account,
    signIn: '/sso/login',
  },
})

const app = new Hono()
app.route('/sso', sso)
app.all('*', (c) => artiflux.fetch(c.req.raw))
const server = serve({ fetch: app.fetch, port: 4319, serverOptions: { requestTimeout: 0 } })
server.once('close', artiflux.close)
```

省略 `auth` 即使用自带令牌登录。`identify` 只为网页接口提供账号。空值表示未登录，页面使用 `signIn` 引导登录。账号不合规时拒绝并记录日志，身份服务抛错时返回 503。CLI 令牌和签名预览地址由 Artiflux 自行校验。反向代理应允许这两类请求直达应用，避免整站强制跳转到 SSO。

### HTML 预览隔离

HTML 在来源不透明的沙箱 iframe 中运行。CSP 限定本次交付的资源路径，`/content/` 响应允许来源 `null` 读取模块、数据和字体。宿主核对消息来源并校验字段，沙箱不能读取评审 API 或其他 Artifact。

团队预览的资源请求不依赖登录 Cookie。签名地址授权读取对应版本，拿到地址的人也可以读取这一版。对外分享使用 `/a/…` 评审链接，由团队站点验证访问者身份。

## 容量、删除与备份

磁盘占用取决于各版可复用的内容。此前的推送实测中，20 份网页原型各交付 10 版，累计 495 MB，占用 101 MB。3 份视频各交付 4 版，累计 360 MB，占用仍为 360 MB。规划容量时应按实际文件类型估算。

- Web 预览单文件上限 32 MiB，行级标注限 4 MiB 内的文本，源码 Diff 每侧上限 2 MB。一次标注提交或反馈导入请求上限 32 MiB。首次推送的 Git pack 和后续单次团队交付各限 1 GiB。
- 归属地剩余空间不足 5 GiB 时拒绝新交付，仍允许查看、标注和回复。`artiflux list --size` 按分支统计引用的 Git 对象。分支间可能共享对象，判断是否扩容还要看实际剩余空间。
- `remove ARTIFACT` 在归属地删除整份历史与讨论，保留工作目录。团队端限首次分享者或服务器管理员操作。释放分支后，未被引用的 Git 对象要等垃圾回收才释放磁盘。系统不会按容量自动删除历史。
- 在归属地停止写入，一起备份 `history.git`、`catalog.sqlite` 及其关联文件。分享后由团队服务器备份历史与反馈，开发机上的原始工作目录单独保存。缓存可以重建，清理前确认没有进程使用其中的原件路径。目前不自动回收缓存，也不支持大文件流式预览。

## 如何验证

`pnpm check` 运行静态检查、构建和 Node 测试。`pnpm run test:browser` 运行浏览器测试。测试使用隔离的目录、真实 Git 仓库和 SQLite 数据库。

| 需要保持的行为 | 验证入口 |
| --- | --- |
| 命名与定位、同版跨文件暂存、整次写入与重试、逐条解决 | [交付](tests/delivery.test.ts) · [提交](tests/browser/batch.spec.ts) · [讨论](tests/browser/discussion.spec.ts) |
| 监听独立筛选、只收新输入、一次提交一行、CLI 回复不回流 | [监听](tests/watch.test.ts) · [CLI](tests/transport.test.ts) |
| 本机服务复用、端口冲突时离线工作、端口转发 | [服务生命周期](tests/service.test.ts) · [HTTP](tests/transport.test.ts) |
| 重名、中断恢复、接续交付、缓存独立性、监听跟随移交 | [跨机器协作](tests/remote.test.ts) |
| 设备授权、旧链接、页面草稿、团队身份和外部登录 | [网页分享](tests/browser/share.spec.ts) · [团队评审](tests/browser/shared.spec.ts) · [服务端库](tests/server.test.ts) |

宿主接入需在实际会话中另行验证。按[监听指引](src/cli/skills/artiflux/references/harness.md)启动 `watch --json`，就绪后在网页一次提交两条意见，确认同一会话收到一行含两个引用的输入。若宿主支持跨轮投递，应在当前轮结束后提交。停止后再提交，确认讨论已保存，重开监听不会补发。
