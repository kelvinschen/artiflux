# Artiflux 架构设计

Artiflux 让人和任意 Agent 围绕同一版文件评审。制作方交付一个目录，评审者在浏览器或 CLI 留下意见。另一位 Agent 凭一条标注引用，就能找回原件、位置、讨论和处理记录。

## 1. CLI 和 Web 如何协作

CLI 和 Web 共用一套 TypeScript 应用。每份 Artifact 有一个归属地，本机调用进程内应用，团队请求直达归属服务器。本机 HTTP 服务负责浏览器，停止它不影响查询、交付、回复和监听。可将同一个 HTTP 应用作为 [服务端库](docs/local-and-team.md#服务端库) 嵌入现有服务。

```text
终端                                     浏览器
  │                                        │
Commander                              React 评审界面 ── postMessage ── 沙箱中的 HTML
  │                                        │
  │                                    TanStack Query + Hono Client
  │                                        │ HTTP
  │                                    Hono + Zod
  └────────────────┬───────────────────────┘
                   ▼
               src/app
        交付、查看、比较、标注、页面结果
                   │
               src/storage
         ┌─────────┼────────────┐
         ▼         ▼            ▼
      工作目录  history.git   catalog.sqlite
      可编辑    固定内容       目录登记和评审数据
```

| 代码入口 | 职责 |
| --- | --- |
| `src/cli/main.ts` | [Commander](https://github.com/tj/commander.js) 从命令定义生成帮助，处理参数和互斥选项。CLI 负责把应用结果转换为终端文本或 JSON |
| `src/server/server.ts` | [Hono](https://hono.dev/) 和 Node 适配器处理路由、静态资源、请求大小限制、访问检查和错误响应 |
| `src/server/api.ts` | [Zod](https://zod.dev/) 校验请求。路由导出的 `Api` 类型同时约束 [Hono Client](https://hono.dev/docs/guides/rpc) 的输入和输出 |
| `src/core` | 定义引用、文件定位、请求结构和共享数据类型。CLI 与 Web 共用文件名和行范围的解析逻辑 |
| `src/app` | `library.ts` 提供本机预览、版本与文件操作，`annotations.ts` 处理反馈。`desk.ts` 解析引用、路由到归属地并管理当前监听的游标。`share.ts` 负责移交，`remote.ts` 封装团队 HTTP 访问 |
| `src/cli/service.ts`、`login.ts` | 管理本机后台服务和设备授权 |
| `src/server/auth.ts`、`device.ts`、`remote.ts` | Web 身份、CLI 令牌、设备登录、历史传输及团队交付 |
| [skills/artiflux](skills/artiflux) | Skill 入口和按需读取的专题指引。CLI 直接输出文档 |
| `src/storage` | 用文件系统读取工作稿，调用系统 Git 管理快照，用 Node 内置 SQLite 存储可变记录 |

例如，修改“全部未解决”的筛选条件，只需要调整应用层的查询规则。若增加一个 HTTP 字段，在 `src/core/inputs.ts` 或对应路由修改校验结构，Web 调用处在类型检查时就能发现不匹配。浏览器只导入服务端类型。

## 2. 一份交付如何被识别

| 对象 | 对外引用示例 | 内部依据 |
| --- | --- | --- |
| Artifact | `night-review` | 站点内唯一的名字，稳定内部 ID 对应一条 Git 分支 |
| 交付 | `night-review/v3` | Artifact ID 和该分支第 3 次交付的完整 Commit SHA |
| 文件 | `night-review/v3` + `style.css` | 提交中的相对路径 |
| 标注 | `night-review/note@5` | Artifact 范围内的序号、Commit SHA、定位和讨论 |
| 页面结果 | `night-review/v3` + 文件 + key + 作者 | 同一评审者最后确认的 JSON |

名字用于日常引用。首次交付需要 `--name`，`--title` 提供可选展示标题。工作目录只关联一份 Artifact。换目录时用 `deliver DIR --to NAME` 续接，成功后更新关联。团队和本机可以有同名的不同 Artifact，短名有歧义时提供 ID 和完整链接。浏览器路径与 CLI 引用共用 `/vN` 和 `/note@N`，例如 `/a/night-review/note@5`。

读取 Git 分支的第一父链，从早到晚编号为 `v1`、`v2` 和 `v3`。不同 Artifact 可能产生完全相同的 Git 提交，因此反馈同时记录 Artifact ID 和提交 SHA。标注号独立于交付版本，从 1 起按写入顺序分配，删除后不复用。

## 3. 交付和数据一致性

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
                                      cache/        按需展开的整版快照和截图
```

1. `preview DIR` 登记目录并读取工作稿。工作稿随文件变化刷新，只能预览。打开链接不会创建版本。
2. `deliver DIR -m '说明'` 扫描文件，批量计算 Git 对象，用私有临时索引组装目录树。交付前后核对清单，发现并发改动就中止。符号链接、隐藏项和 `node_modules` 不交付，回执用 `skipped` 列出。
3. 如果目录树与上次相同，复用原编号和说明。否则用 `commit-tree` 创建提交，`update-ref` 校验旧分支指针并前移。另一进程先完成交付时，后到者无法覆盖该提交。
4. **Git 记录版本，SQLite 记录目录关联。** 在 SQLite 写事务中复核名字、目录和移交状态，同步执行分支的条件更新。失败会回滚 SQLite，未被引用的 Git 对象留待清理。Git 与 SQLite 没有跨库原子提交，备份时需同时停止写入。

Git 分支由 Artiflux 维护，历史只追加。手动改写会改变编号，存储中的反馈仍然指向原 SHA。缺失的提交不会自动匹配到同编号的其他内容。交付不动业务仓的工作树、索引或全局 Git 配置。

`list` 一次列出分支，再让 Git 一次遍历命中的第一父链，按分支计算最新编号。分支共享提交时也能分别计数。`show NAME` 还会比对工作目录，返回 `undelivered_changes` 和版本列表。查看原件时用 `checkout-index` 展开整个提交，HTML 因此仍能找到自己的样式和图片。查看不会改变列表排序。

首次启动时，Git 仓库和 SQLite 数据库各自在临时目录初始化完成后才放到正式路径。并发启动的 CLI 共用最先完成的仓库和数据库。SQLite 使用 WAL。回复和状态变化在同一写事务中完成。请求标识只用于识别同一次写入。复用标识却改变动作、消息或页面结果时，服务返回冲突。

## 4. 浏览器的职责

- `src/web/client.ts` 用 [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview) 管理读取、请求取消、回到前台时刷新，以及写入后的重读。评审窗口每 5 秒查询一次分支指针和反馈戳，CLI 写入的回复无需切换窗口就会出现。写入失败保留表单，等待用户重试。固定版本更新反馈时，预览里的交互状态保留。
- `src/web/ui/` 是自有 Design System 的入口。[Base UI](https://base-ui.com/react/overview/quick-start) 处理按钮、弹层、对话框、标签切换和轻提示的交互。[Motion](https://motion.dev/docs/react-motion-config) 处理弹层和标注的动效。工作台遵循 [设计指引](DESIGN.md) 和系统的减少动态效果偏好。视觉变量集中在 [tokens.css](src/web/ui/tokens.css)，预览内容自行决定样式。
- `src/web/annotation/` 是标注能力的全部：输入框、讨论列表、标记、写入与重试。它不引用任何查看器，只在 `surface.ts` 里规定查看器如何参与：把操作变成位置，把位置画在内容上，说明选区能否扩展，用 `data-adjusts` 标出能调整选区的元素。标记和定位时的闪烁由 `Pin` 与 `useFlash` 提供。`useBatch` 管理当前版本的暂存意见。`useAnnotating` 管理标注模式、打开的编辑框和送达回执，同一时间只打开一条标注或一个页面结果。浮动输入框的位置由 `useBeside` 交给 [Floating UI](https://floating-ui.com/docs/useFloating) 计算，它也是 Base UI 弹层的底层。Base UI 居中对齐时先平移再翻转，空间不足时会盖住选区，所以这里直接使用 Floating UI。
- `src/web/Workspace.tsx` 把版本、文件、内容和讨论拼成评审窗口。`useDelivery` 读取地址指定的版本并跟随新消息，`usePlace` 管理当前文件和标注，并写回地址。`ui/` 里的通用组件不读 Artifact、Git、HTTP 或标注状态。
- `src/web/viewers/` 按文件类型渲染。React Markdown 与 GFM 语法树提供源码位置。KaTeX、beautiful-mermaid、csv-parse 和 `@pierre/diffs` 随对应视图按需加载。JSON、表格、Markdown 和源码共用 `TextReview` 的选区、定位和标记。代码先以纯文本显示，再由 `highlight.ts` 上色：它沿用 `@pierre/diffs` 自带的高亮器，与源码 Diff 共用一套主题，用 CSS Custom Highlight 着色而不改动节点，标注的位置因此不受影响。超过 30 万字的文件和不认识的语言保持纯文本。
- `src/web/bridge.ts` 单独构建，只注入 HTML 预览响应。它在沙箱中收发点选、定位和页面提交消息，上报当前页面和没有加载的内容，并提供内存中的 `localStorage`。页内链接切换页面时，宿主随之切换当前文件，离开本次交付则停止加载。双方的消息格式都定义在 `messages.ts`，页面可以伪造消息，所以宿主收到的字段一律按未知类型处理，检查后才使用。原文件保持不变。普通 HTML 无需安装 SDK。
- `src/server/content.ts` 按固定交付复用文件清单，常驻 `git cat-file --batch` 进程读取内容。普通 Web 预览不展开快照目录。CLI 明确索取原件时才展开只读快照。文件改动列表由 `git diff-tree` 生成。

版本菜单打开时才检查工作稿，先对比目录清单和文件大小，再批量计算没有命中时间戳缓存的文件内容标识。`git hash-object` 在检查时不写对象。文件过滤根据 Git 中该路径的 A、M、D 记录，引用图片变化不会增加 HTML 的改动记录。工作稿只在前台轮询。文本、表格和图片按各自文件更新，其他文件改动时保留筛选、滚动位置和缩放。Markdown 内嵌图片使用各自的文件戳刷新。HTML 可能动态引用任意文件，清单变化时重新载入预览框。固定版本只检查最新提交，发现新交付后由用户选择是否切换。

比较两版时，切换文件保留两侧版本，各自加载对应版本的 CSS 和图片。左侧只读交付内容，右侧一起读取两版的未解决标注和右侧的页面结果。同路径的 Git blob 相同时，源码 Diff 仅在定位行标注时读取原文。点源码标注时用标注所属的交付和行范围找出对应一侧，先展开折叠，再在虚拟列表完成测量后滚动。预览对比只允许在右侧新建标注，源码 Diff 用于定位已有意见。

## 5. 一条反馈如何跨版本处理

```sh
artiflux watch night-review --only note --once
artiflux annotate night-review/note@5
artiflux show night-review/note@5
artiflux show night-review
artiflux deliver ./night-review -m '提高余票亮度'
artiflux diff night-review/v3 night-review/v4
artiflux annotate night-review/note@5 --resolve -m '见 night-review/v4'
```

- 新建标注必须指定交付版本。Web、CLI 和 SQLite 共享 `target` 和 `positions`。`target` 是原文件路径，整版标注省略它。`positions` 包含该文件上的所有选区，空数组表示整文件或整版。HTML 元素的位置保存选择器、引文和可选样本上下文。
- CLI 先在指定提交的文件清单里匹配完整路径，未命中再把 `文件:起始行-结束行` 解析为源码位置。行号从 1 开始，包含两端，筛选时任一选区相交即命中。
- Markdown 拖选使用浏览器 Range 和 CSS Custom Highlight。松手时先将文字范围转为块位置和块内偏移，同一帧接续高亮并聚焦输入框。源码选区始终吸附整行，服务从对应 Git 对象读取原文。JSON 保存 JSON Pointer。表格保存源行和列，不依赖排序后的显示顺序。
- 图片、SVG 和视频当前帧直接裁剪。视频的点和区域带 `time`，点选时截图保留整帧，因为只凭秒数和坐标难以找回画面。标到之后某一刻时另存 `end_time`，截图仍是 `time` 那一帧。音频用 `time` 位置保存 `start` 和 `end`，单位为秒，两者相等表示一个时刻。HTML 框选在沙箱中重绘，样式和图片从本次交付读取。可用时将 PNG 与标注在同一个 SQLite 事务中保存。列表只读尺寸，侧栏按需请求图片。`show NAME/note@5` 按需提取只读原件和截图。
- 评审页在同一版本内跨文件暂存。Enter 暂存并继续标注，暂停或切换文件保留草稿。点击「提交」或在输入框按 `⌘/Ctrl + Enter` 将当前输入和暂存项一次送往 `/api/complete`，成功后退出标注模式。先校验全部选区和截图，再在一个 SQLite 事务中分配编号、保存各条讨论、记录回执和写入一条 `note` 输入。单条讨论独立处理。相同请求原样重试会取回原编号，明确失败后可修改再交。
- 回复和页面结果直接提交。网页上有正文的回复产生 `reply`，确认的页面结果产生 `result`。CLI 写入、状态切换、编辑、撤回、分享和交付不产生输入。
- 每个 `watch` 进程记录自己的游标。建立时跳到当前末尾，本机每 250 ms 读 SQLite，团队每秒请求一次。按版本、标注和 `--only` 筛选后，每次输入在 `--json` 下输出一行。输入和 `annotate NAME` 的文本共用简短定位和最多 120 个字符的引文。用 `annotate NAME/note@5 --json` 读取完整定位与样本上下文。输入随新写入清理，保留最近一小时。移交时先读完本机输入，再从团队端接续。导入历史不会产生输入。重开监听不补发，中断期间的反馈用 `annotate` 查询。
- 宿主负责在当前会话中启停 `watch`，按[监听指引](skills/artiflux/references/harness.md)读取标准输出，把每次提交完整地交给该会话。Artiflux 不保存线程映射，也不负责启动 Agent。
- 没有单独的“通过”状态。对一个文件或整个版本的看法也是标注，`positions` 为空，同样可以回复和解决。没有标注不代表通过。
- 意见、回复和页面结果记录作者与时间。本机网页写入固定署名 `web`，CLI 使用 `ARTIFLUX_AUTHOR`，不能冒用 `web`。这是协作标签，不是身份认证。服务器上的署名由令牌决定，见第 6 节。网页只能修改自己的意见。
- CLI 的普通回复保持原状态。完成工作后在原标注里用 `--resolve -m` 一次回复并解决。网页在已解决的讨论里追问时同时重新打开。交付新版不会自动关闭或搬运旧意见。
- `/api/revision` 返回评审范围内的待办和当前版本的页面结果。最新版跨版本，旧版仅本版，打开的页面保持原范围。`/api/resolved` 先按版本和文件筛选，再按最后一次解决时间倒序返回当前范围内的摘要。侧栏一次取得摘要，浏览器按可见范围渲染列表。解决人、时间和可选备注都取自同一次解决操作。展开讨论、打开标注链接或显示原文标记时，按需读取 `/api/feedback`。
- 文字回复和解决操作在原写事务里记下 Artifact 的反馈序号。浏览器刷新时携带上次看到的序号，得到期间其他人回复或解决的标注编号、文件、作者和是否有文字。点提示时用文件确定侧栏范围，用编号展开对应讨论。这个序号只在当前站点有效，不随分享移交。浏览器不写阅读记录。
- HTML 可调用 `window.artiflux.setContext(data)` 给后续点选补充样本信息。定位按 JSON 值匹配上下文，对象键的顺序不影响定位。`submit(key, payload)` 请求用户确认结构化结果。取消、页面隐藏、标注框占用，或用户没有在页面内操作时返回 `false`，确认写入后返回 `true`。确认按钮延迟启用，避免页面借一次双击骗取确认。页面自己决定交互形式。

## 6. 分享到团队

**首次分享**　`share NAME [SERVER]` 列出整份历史的版本数、文件列表、反馈数和团队地址。名字冲突需要另选 `--as`，以内部 ID 区分同名的其他 Artifact 和正在重试的移交。确认时再次核对名字。

1. 本机写事务把目标记为 `outgoing`，停止接受新写入。用分享账号为本机提交加署名，保留时间和说明，通过 Git pack 传输历史。服务器用 `index-pack --strict` 读取，再检查直线历史、作者、文件类型和路径。
2. 团队端登记 `incoming`。分支已存在但不能评审。按原版本和标注号导入反馈，连同已删除标注占用的最大序号一起移交。完成后才开放团队评审。若中途断开，按原命令重试，按 ID 复用已接收内容。
3. 团队确认后，本机记录团队地址、名字、原名和工作稿基准，释放历史引用和已移交的讨论。旧链接跳转到对应团队链接，保留版本、标注和查询参数。已经打开的页面若有未提交文字则留在原地，提供复制与打开团队页的操作。

**团队交付**　CLI 只计算工作目录清单和对象 ID，按当前版本的清单去重，上传新文件内容和完整清单。服务器核对内容和基准，生成提交并条件更新分支。相同内容复用当前版本。首次异地接手没有基准或同事先交付时，先检查差异，再用 `--to NAME/vN` 明确本次的预期最新版。成功交付或复用后才更新工作目录和 `base`。

**按需读取**　`show` 读取元数据和清单，`diff` 在团队服务器计算。查看原件时只传指定版本的 Git 树，临时仓库校验并展开只读快照后释放。目录、基准和站点记录独立于缓存。离线时 `list` 直接显示已知的团队入口，未获取的版本和未解决数留空。

**身份**　`login URL` 使用 [设备授权](https://www.rfc-editor.org/rfc/rfc8628.html)。授权码在内存中保留 10 分钟，设备令牌有效期 90 天且仅限 CLI。管理员令牌可用于网页登录和 CI。服务器只存令牌摘要，浏览器令牌会话有效期 30 天，撤销成员的令牌会一并结束。也可以用 `createArtiflux` 的 `auth.identify` 接入团队网页身份。CLI 始终使用 Bearer 令牌。网页署名为账号，CLI 为账号加工具后缀。

**预览内容。** 沙箱里的图片、脚本和请求不会携带登录 Cookie。因此 `/content/` 地址带有密钥签名，签名只对应一个固定版本。拿到地址的人能读到这一版，但推不出其他版本的地址。

## 7. 运行边界

服务默认只监听 `127.0.0.1`，没有登录，远程开发时用 SSH 端口转发。只有显式设置 `ARTIFLUX_HOST` 才会监听其他网卡。设置 `ARTIFLUX_URL` 后成为共享服务器，必须登录，并且不读取所在机器的工作目录。CLI 和服务应使用相同的数据目录、主机和端口。回环地址允许浏览器使用不同的转发端口，浏览器链接根据当前站点生成，CLI 链接使用配置地址。

本机 `preview` 和本地交付会尝试启动后台服务。显式设置监听地址或团队地址后由用户自行启动。CLI 通过 `/api/me` 核对已有实例的数据目录、进程号、构建和启动方式，只替换或停止同一目录的自动实例。服务不可用时交付仍然有效，回执标为 `serving: false`。

HTML 在沙箱 iframe 中运行，来源不透明。CSP 只放行本次交付的路径，`/content/` 响应带 `Access-Control-Allow-Origin: null`，页面因此能加载自己的脚本模块、数据和字体，但读不到 API 和其他 Artifact。宿主核对消息来源，服务校验 Host、写请求的 Origin 和请求格式。一台共享服务器是一个信任范围，没有按 Artifact 授权。

备份时停止写入，一起保存 `history.git` 和 SQLite 数据库及关联文件。编辑中的原始目录单独保留。缓存可重建，清理前确认没有使用中的原件路径。

Web 单文件上限为 32 MiB。行级标注限 4 MiB 内的文本，源码 Diff 限每侧 2 MB。HTML 截图可能与实际画面有差异，无法截图时保留区域定位。单次推送上限为 1 GiB。大文件流式读取和缓存自动回收留待后续。

