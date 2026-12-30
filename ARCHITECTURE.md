# Artiflux 架构设计

Artiflux 让人和任意 Agent 围绕同一版文件评审。制作方交付一个目录，评审者在浏览器或 CLI 留下意见。另一位 Agent 凭一条标注引用，就能找回原件、位置、讨论和处理记录。

## 1. CLI 和 Web 如何协作

一个 TypeScript 包，一个可执行文件。`artiflux serve` 启动 HTTP 服务，其余命令直接读写数据目录，两者调用同一套应用逻辑。停止 Web 服务后，CLI 仍能交付、查看和处理标注。Artifact 发布到服务器后，CLI 改为请求那台服务器，服务器运行的是同一个程序。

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
| `src/app` | `library.ts` 负责预览、交付、查询和对比。`annotations.ts` 负责标注、回复、状态及已确认的页面结果。`desk.ts` 为 CLI 找到 Artifact 的归属地，并负责发布。`remote.ts` 是访问另一台 Artiflux 的 HTTP 客户端 |
| `src/server/auth.ts`、`remote.ts` | 令牌和网页登录。供另一台 Artiflux 使用的历史传输、反馈导入和删除 |
| `src/storage` | 用文件系统读取工作稿，调用系统 Git 管理快照，用 Node 内置 SQLite 存储可变记录 |

例如，修改“全部未解决”的筛选条件，只需要调整应用层的查询规则。若增加一个 HTTP 字段，在 `src/core/inputs.ts` 或对应路由修改校验结构，Web 调用处在类型检查时就能发现不匹配。浏览器只导入服务端类型。

## 2. 一份交付如何被识别

| 对象 | 对外引用示例 | 内部依据 |
| --- | --- | --- |
| Artifact | `k7m2xp` | 一个目录对应一个稳定 ID 和一条 Git 分支 |
| 交付 | `k7m2xp@3` | Artifact ID 和该分支第 3 次交付的完整 Commit SHA |
| 文件 | `k7m2xp@3` + `style.css` | 上述提交中的相对路径 |
| 标注 | `k7m2xp@3#f01` | 标注 ID、Artifact ID、Commit SHA 和定位信息 |
| 页面结果 | `k7m2xp@3` + 文件 + key | 用户确认的 JSON，按 Artifact ID 和 Commit SHA 归属，同一文件和 key 以最后一次为准 |

一个需求可以有多份各自迭代的 Artifact。验收说明、页面和图片需要一起回看时，就放在同一目录。工作目录移动后，旧 ID 仍可读历史，`deliver 新路径 --to ID` 让它从新路径延续。不加 `--to` 时，新路径登记为另一份 Artifact。已有交付的目录不会被别的 ID 接管。

**版本号只用于展示和交接。** 读取 Git 分支的第一父链，从早到晚编号，得到 `@1`、`@2` 和 `@3`。写标注或结果时先解析指定版本，SQLite 只存 `artifact` 与 `commit_sha`。读取跨版本标注时，复用同一份 Git 历史把 SHA 转回可读引用。不同 Artifact 可能产生完全相同的 Git 提交，所以两列都需要。

## 3. 交付和数据一致性

```text
night-review/                       ~/.artiflux/
  index.html                          history.git/
  style.css                             refs/heads/artifacts/k7m2xp
  review.md                               #1 ── #2 ── #3 ── #4
                                      catalog.sqlite
                                        artifacts   目录、ID 和所在服务器
                                        notes       定位、意见、状态、作者、回复
                                        results     文件、key、payload
                                        screenshots 标注 ID 与 PNG
                                        remotes     已连接的服务器与令牌
                                        tokens      本服务器成员的令牌摘要
                                      cache/        按需展开的整版快照和截图
```

1. `preview DIR` 登记目录并读取工作稿。工作稿随文件变化刷新，只能预览。打开链接不会创建版本。
2. `deliver DIR -m '说明'` 扫描文件，批量计算 Git 对象，用私有临时索引组装目录树。交付前后核对清单，发现并发改动就中止。符号链接、隐藏项和 `node_modules` 不交付，回执用 `skipped` 列出。
3. 如果目录树与上次相同，复用原编号和说明。否则用 `commit-tree` 创建提交，`update-ref` 校验旧分支指针并前移。另一进程先完成交付时，后到者无法覆盖该提交。
4. **分支前移即交付成功。** SQLite 不写交付记录。中途失败可能留下一个目录登记或尚未被引用的对象，`list` 只列出有可达提交的 Artifact。成功后若回执丢失，直接查询或用同一内容重试即可。

Git 分支由 Artiflux 维护，历史只追加。手动改写会改变编号，存储中的反馈仍然指向原 SHA。缺失的提交不会自动匹配到同编号的其他内容。交付不动业务仓的工作树、索引或全局 Git 配置。

`list` 一次列出分支，再让 Git 一次遍历命中的第一父链，按分支计算最新编号。分支共享提交时也能分别计数。`show ID` 还会比对工作目录，返回 `undelivered_changes` 和版本列表。查看原件时用 `checkout-index` 展开整个提交，HTML 因此仍能找到自己的样式和图片。查看不会改变列表排序。

首次启动时，Git 仓库和 SQLite 数据库各自在临时目录初始化完成后才放到正式路径。并发启动的 CLI 共用最先完成的仓库和数据库。SQLite 使用 WAL。回复和状态变化在一条有条件的更新中完成。请求标识只用于识别同一次写入。复用标识却改变动作、消息或页面结果时，服务返回冲突。

## 4. 浏览器的职责

- `src/web/client.ts` 用 [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview) 管理读取、请求取消、回到前台时刷新，以及写入后的重读。评审窗口每 5 秒查询一次分支指针和反馈戳，CLI 写入的回复无需切换窗口就会出现。写入失败保留表单，等待用户重试。固定版本更新反馈时，预览里的交互状态保留。
- `src/web/ui/` 是自有 Design System 的入口。[Base UI](https://base-ui.com/react/overview/quick-start) 处理按钮、弹层、对话框、标签切换和轻提示的交互。[Motion](https://motion.dev/docs/react-motion-config) 处理弹层和标注的动效。工作台遵循 [设计指引](DESIGN.md) 和系统的减少动态效果偏好。视觉变量集中在 [tokens.css](src/web/ui/tokens.css)，预览内容自行决定样式。
- `src/web/annotation/` 是标注能力的全部：输入框、讨论列表、标记、写入与重试。它不引用任何查看器，只在 `surface.ts` 里规定查看器如何参与：把操作变成位置，把位置画在内容上，说明选区能否扩展，用 `data-adjusts` 标出能调整选区的元素。标记和定位时的闪烁由 `Pin` 与 `useFlash` 提供。`useAnnotating` 管理标注模式、打开的编辑框和送达回执，同一时间只打开一条标注或一个页面结果。浮动输入框的位置由 `useBeside` 交给 [Floating UI](https://floating-ui.com/docs/useFloating) 计算，它也是 Base UI 弹层的底层。Base UI 居中对齐时先平移再翻转，空间不足时会盖住选区，所以这里直接使用 Floating UI。
- `src/web/Workspace.tsx` 把版本、文件、内容和讨论拼成评审窗口。`useDelivery` 读取地址指定的版本并跟随新消息，`usePlace` 管理当前文件和标注，并写回地址。`ui/` 里的通用组件不读 Artifact、Git、HTTP 或标注状态。
- `src/web/viewers/` 按文件类型渲染。React Markdown 与 GFM 语法树提供源码位置。KaTeX、beautiful-mermaid、csv-parse 和 `@pierre/diffs` 随对应视图按需加载。JSON、表格、Markdown 和源码共用 `TextReview` 的选区、定位和标记。代码先以纯文本显示，再由 `highlight.ts` 上色：它沿用 `@pierre/diffs` 自带的高亮器，与源码 Diff 共用一套主题，用 CSS Custom Highlight 着色而不改动节点，标注的位置因此不受影响。超过 30 万字的文件和不认识的语言保持纯文本。
- `src/web/bridge.ts` 单独构建，只注入 HTML 预览响应。它在沙箱中收发点选、定位和页面提交消息，上报当前页面和没有加载的内容，并提供内存中的 `localStorage`。页内链接切换页面时，宿主随之切换当前文件，离开本次交付则停止加载。双方的消息格式都定义在 `messages.ts`，页面可以伪造消息，所以宿主收到的字段一律按未知类型处理，检查后才使用。原文件保持不变。普通 HTML 无需安装 SDK。
- `src/server/content.ts` 按固定交付复用文件清单，常驻 `git cat-file --batch` 进程读取内容。普通 Web 预览不展开快照目录。CLI 明确索取原件时才展开只读快照。文件改动列表由 `git diff-tree` 生成。

版本菜单打开时才检查工作稿，先对比目录清单和文件大小，再批量计算没有命中时间戳缓存的文件内容标识。`git hash-object` 在检查时不写对象。文件过滤根据 Git 中该路径的 A、M、D 记录，引用图片变化不会增加 HTML 的改动记录。工作稿只在前台轮询。文本、表格和图片按各自文件更新，其他文件改动时保留筛选、滚动位置和缩放。Markdown 内嵌图片使用各自的文件戳刷新。HTML 可能动态引用任意文件，清单变化时重新载入预览框。固定版本只检查最新提交，发现新交付后由用户选择是否切换。

比较两版时，切换文件保留两侧版本，各自加载对应版本的 CSS 和图片。两侧分别取本版意见，跨版未解决的意见和页面结果只随当前侧返回。同路径的 Git blob 相同时，源码 Diff 仅在定位行标注时读取原文。点源码标注时用标注所属的交付和行范围找出对应一侧，先展开折叠，再在虚拟列表完成测量后滚动。预览对比只允许在右侧新建标注，源码 Diff 用于定位已有意见。

## 5. 一条反馈如何跨版本处理

设计师在 #3 选中夜间购票页的“余 8 张”，要求提高亮度。开发 Agent 调整 CSS，交付 #4 后在原标注上说明处理结果。复验时若仍然偏暗，可以重新打开 #3 的讨论。

```sh
artiflux annotate k7m2xp --json                   # 所有版本未解决的意见
artiflux annotate 'k7m2xp@3#f01' --json           # 定位、引文和讨论
artiflux show 'k7m2xp@3#f01' --json               # 找回当时的原件
artiflux show k7m2xp --json                       # 核对当前目录和最新交付
artiflux deliver ./night-review -m '提高余票亮度'  # 示例中生成 #4
artiflux annotate k7m2xp --wait 540 --json        # 等到有标注需要回应
artiflux diff k7m2xp@3 k7m2xp@4
artiflux annotate 'k7m2xp@3#f01' --resolve -m '见 #4'
artiflux annotate k7m2xp@4 --json                 # 本版全部意见和已确认结果
artiflux annotate 'k7m2xp@3#f01' --reopen -m '低亮度下仍偏暗'
```

- 新建标注必须指定交付版本。Web、CLI 和 SQLite 共享 `target` 和 `positions`。`target` 是原文件路径，整版标注省略它。`positions` 包含该文件上的所有选区，空数组表示整文件或整版。HTML 元素的位置保存选择器、引文和可选样本上下文。
- CLI 先在指定提交的文件清单里匹配完整路径，未命中再把 `文件:起始行-结束行` 解析为源码位置。行号从 1 开始，包含两端，筛选时任一选区相交即命中。
- Markdown 拖选使用浏览器 Range 和 CSS Custom Highlight。松手时先将文字范围转为块位置和块内偏移，同一帧接续高亮并聚焦输入框。源码选区始终吸附整行，服务从对应 Git 对象读取原文。JSON 保存 JSON Pointer。表格保存源行和列，不依赖排序后的显示顺序。
- 图片、SVG 和视频当前帧直接裁剪。视频的点和区域带 `time`，点选时截图保留整帧，因为只凭秒数和坐标难以找回画面。标到之后某一刻时另存 `end_time`，截图仍是 `time` 那一帧。音频用 `time` 位置保存 `start` 和 `end`，单位为秒，两者相等表示一个时刻。HTML 框选在沙箱中重绘，样式和图片从本次交付读取。可用时将 PNG 与标注在同一个 SQLite 事务中保存。列表只读尺寸，侧栏按需请求图片。`show 'ID@N#note'` 按需提取只读原件和截图。
- 浏览器在提交标注、回复或页面结果时生成 `request_id`。回执未确认时锁定本次操作、正文和选区。点击重试或按 Enter 原样重发，沿用原 ID。取消会退出编辑并重新读取讨论，不会撤回已写入的内容。服务端明确拒绝时仍可修改后重新提交。无回复时可直接修改或删除，已有回复后只撤回原文。
- 标注本身就是交接信号。`annotate --wait` 在有未解决的标注由别人最后发言，或有新的页面结果时返回，标注只列出需要回应的那些。回复后该标注不再返回，因此两次等待之间不需要记住位置，中断后重新执行也不会漏掉标注。标注可以是疑问，Agent 回答即可，不必交付新版。在本机，等待方每秒查询 SQLite，不依赖 Web 服务。在服务器上每 3 秒查询一次，服务重启不会中断等待。
- 没有单独的“通过”状态。对一个文件或整个版本的看法也是标注，`positions` 为空，同样可以回复和解决。没有标注不代表通过。
- 意见、回复和页面结果记录作者与时间。本机网页写入固定署名 `web`，CLI 使用 `ARTIFLUX_AUTHOR`，不能冒用 `web`。这是协作标签，不是身份认证。服务器上的署名由令牌决定，见第 6 节。网页只能修改自己的意见。
- CLI 的普通回复保持原状态。网页在已处理的讨论里回车会同时重新打开，否则 Agent 查询未解决的意见时看不到这句话。交付新版不会自动关闭或搬运旧意见。新版页面先列出旧版未解决的意见，点开后以并排对比显示。重开后按 ID 查询仍能看到 #3 的原标注。
- HTML 可调用 `window.artiflux.setContext(data)` 给后续点选补充样本信息。定位按 JSON 值匹配上下文，对象键的顺序不影响定位。`submit(key, payload)` 请求用户确认结构化结果。取消、页面隐藏、标注框占用，或用户没有在页面内操作时返回 `false`，确认写入后返回 `true`。确认按钮延迟启用，避免页面借一次双击骗取确认。页面自己决定交互形式。

## 6. 发布到服务器

内容和反馈的性质不同。提交不可变，可以在任何地方保留副本。意见和状态随时变化，双向同步就要回答两边同时改动时听谁的。因此**每个 Artifact 只有一个归属地**，本机或某台服务器。`artifacts.remote` 记录它，反馈只写在归属地，其他机器只保留历史副本。

| 操作 | 本机 Artifact | 已发布的 Artifact |
| --- | --- | --- |
| `deliver` | 前移本机分支 | 推送，服务器接受后再前移本机副本 |
| `show`、`diff` | 读本机历史 | 先拉取缺少的对象，再读本机副本 |
| `annotate` | 写 SQLite | 请求服务器的同一套接口 |
| 本机网页 | 正常评审 | 旧链接跳转到服务器 |

**历史传输。** 客户端用 `git pack-objects` 只打包对方缺少的对象，通过一次 HTTP 请求发送。服务器用 `git index-pack --strict` 写入，然后逐个检查提交：必须沿预期的上一版直线延伸，只含普通文件，路径符合交付规则，署名属于当前令牌。全部通过后才以 `update-ref` 的旧值条件前移分支。被拒绝的对象没有引用，由 Git 日后清理。客户端拉取时做同样的检查。

**发布。** 先按服务器认可的署名重建提交链，说明和时间不变，相同历史总是得到相同的 SHA。推送成功后，本机记下归属地，再逐条导入意见和页面结果，最后清除本机的反馈。任何一步中断都可以重新执行。推送成功之前失败，Artifact 仍完整留在本机。记下归属地和移动本机分支在同一个数据库事务里完成，所有本机写入也先在事务里核对归属地，因此同时进行的交付和意见要么赶上发布，要么被拒绝，不会留在没人看到的地方。反馈没有全部到达之前，其他命令会提示先完成发布。

**并发。** 本机副本的分支代表这台机器最后看到的版本。服务器已有更新时，先拉取并报告冲突，不直接覆盖。推送已成功但回执丢失时，重试会发现目录树相同，返回原编号。服务器从备份恢复后历史变短时，以服务器为准。

**身份。** 令牌是 256 位随机数，服务器只存 SHA-256 摘要。网页登录后得到 30 天的签名 Cookie，删除或更换令牌会使它立即失效。CLI 使用 `Authorization` 头。网页署名为 `kyran`，CLI 署名为 `kyran/codex`。令牌名不能含斜杠，成员之间无法互相冒充。CLI 的交付和意见都带后缀，只有发布时一并迁移的本机网页意见会署本人的名字。

**预览内容。** 沙箱里的图片、脚本和请求不会携带登录 Cookie。因此 `/content/` 地址带有密钥签名，签名只对应一个固定版本。拿到地址的人能读到这一版，但推不出其他版本的地址。

## 7. 运行边界

服务默认只监听 `127.0.0.1`，没有登录，远程开发时用 SSH 端口转发。只有显式设置 `ARTIFLUX_HOST` 才会监听其他网卡。设置 `ARTIFLUX_URL` 后成为共享服务器，必须登录，并且不读取所在机器的工作目录。CLI 和服务应使用相同的数据目录、主机和端口。

HTML 在沙箱 iframe 中运行，来源不透明。CSP 只放行本次交付的路径，`/content/` 响应带 `Access-Control-Allow-Origin: null`，页面因此能加载自己的脚本模块、数据和字体，但读不到 API 和其他 Artifact。宿主核对消息来源，服务校验 Host、写请求的 Origin 和请求格式。一台共享服务器是一个信任范围，没有按 Artifact 授权。

备份时停止写入，一起保存 `history.git` 和 SQLite 数据库及关联文件。编辑中的原始目录单独保留。缓存可重建，清理前确认没有使用中的原件路径。

Web 单文件上限为 32 MiB。行级标注限 4 MiB 内的文本，源码 Diff 限每侧 2 MB。HTML 截图可能与实际画面有差异，无法截图时保留区域定位。单次推送上限为 1 GiB。大文件流式读取和缓存自动回收留待后续。

