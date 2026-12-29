# Artiflux

把一个目录交付给人或任意 Agent 评审。人可以在网页上点选位置、留言和复验，Agent 可以仅凭一个引用找回当时的文件和讨论。两者共享本机数据，均可回复、处理和重开标注。

**[阅读整体架构设计](ARCHITECTURE.md)** · [设计指引](DESIGN.md) · [查看验收样例](examples/night-review/index.html) · [CLI 命令](src/cli/main.ts) · [Agent 指引](src/cli/guide.ts)

交付以目录为单位。文件、图片和页面资源跟随同一次 Git 快照，讨论始终指向当时的原件。CLI 可独立工作，Web 提供预览、精确标注和版本对比。

## 本地开发

使用 Node.js 24、pnpm 11 和 Git。在项目根目录安装依赖、运行检查并启动开发服务。

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm dev
```

开发模式使用 Node 的文件监听和 esbuild。修改 `src/` 或 `scripts/` 会自动重新构建并重启服务，刷新浏览器即可查看。开发资源写入 `.artiflux/dev/web/`，与正式构建分开。

服务默认使用 `~/.artiflux/` 和端口 `4319`，只监听 `127.0.0.1`。在远程开发机上工作时，从自己的电脑运行 `ssh -L 4319:127.0.0.1:4319 开发机`，链接即可直接打开。

可以用 `ARTIFLUX_PORT` 指定端口，`ARTIFLUX_HOME` 指定数据目录，`ARTIFLUX_HOST` 指定本机网卡 IP。请让 CLI 和服务使用相同配置。

**访问范围**　目前没有用户登录和权限划分。设置 `ARTIFLUX_HOST` 后，能连到该端口的人都可读取本实例的内容、查看工作稿并以网页身份参与评审。只在可信网络这样做，敏感项目使用单独的数据目录。

## 安装给 Agent 使用

构建后把 CLI 链接到 `PATH`，再把指引存为 Agent 的 Skill。以 Claude Code 为例。

```sh
pnpm build
ln -s "$PWD/dist/cli.js" ~/.local/bin/artiflux
mkdir -p ~/.claude/skills/artiflux && artiflux --skill > ~/.claude/skills/artiflux/SKILL.md
artiflux serve
```

`artiflux serve` 为人打开评审界面，直到中断。CLI 本身不依赖它。用 `ARTIFLUX_AUTHOR` 为每个 Agent 署名，未设置时记为 `cli`。网页上的意见固定署名 `web`。

## 试用自己的 Artifact

另开一个终端。在 `examples/night-review` 里，验收说明、购票页、车票和时刻表共同构成一份 Artifact。

```sh
pnpm artiflux --skill
pnpm artiflux preview ./examples/night-review
pnpm artiflux deliver ./examples/night-review -m '核对夜间余票颜色和候补规则' --file review.md --json
pnpm artiflux list night-review
```

`preview` 读取随文件变化刷新的工作稿，仅供预览。`deliver` 固定整个目录，返回 `ref` 和 `url`。`serving` 说明链接此刻能否打开，`skipped` 列出没有交付的符号链接、隐藏项和 `node_modules`。`--file` 只指定链接打开的文件。目录内容相同时复用已有交付和说明。目录移动或换到另一个 worktree 后，用 `--to ID` 延续原来的历史。

### 在浏览器评审

1. 打开交付链接。点击底部胶囊或按 `A` 进入标注，在验收说明上拖选一段话。按住 `Shift` 点表格里的“开放候补”，两处共用一条意见。`Enter` 提交，`Shift + Enter` 换行。提交前，`Esc` 仅取消当次输入，再按 `Esc` 退出标注。点击外部会收起空的输入框，已写的文字保留。提交过程中保留输入框，直到收到结果。
2. 关闭侧栏时在选区附近输入，打开侧栏时在文件分组里输入。标记默认隐藏。点侧栏的引文可切换文件并定位。提交结果未确认时，只能取消或原样重试。重试不会重复添加意见，取消也不会撤回已经保存的内容。网页只能修改自己的意见，已有回复时可撤回原文并保留讨论。在已处理的讨论里回车，会回复并重新打开。
3. 在购票页点选“余 8 张”或拖框截取一块画面。退出标注后，选择“需要提亮”并确认提交。页面可以自行实现验收表单，确认后的结果随交付版本读取。
4. 点击右上角的「评审」，选择「通过」或「需修改」，可附整版意见。结论只对当前版本有效，等待中的 Agent 随即收到。
5. 修改样例副本里的样式并再次交付。新版会先列出之前各版的待处理意见，点开后与当前版并排显示。点击版本号切换版本，按当前文件过滤，或用 Diff 图标比较两次交付。切换文件保留两侧版本，源码标注在对应一侧展开并定位。只有存在未交付改动时，固定版本的菜单才显示“Agent 工作稿”。

| 查看内容 | 标注定位 |
| --- | --- |
| Markdown、GFM 表格、公式和 Mermaid | 选中渲染文本，保存原文件行范围、文字偏移、引文及上下文。目录和文内链接可跳转 |
| 源码 | 单行或连续整行，可追加离散选区。切换源码时可复制、下载未注入脚本的原件 |
| JSON、CSV、TSV | JSON Pointer 或数据行、列和原文件行号。筛选和表格排序保留原始位置 |
| HTML | 元素选择器、引文、可选页面上下文。拖框保存比例坐标、视口和可得的 PNG。点页内链接后，标注记到实际显示的页面 |
| 图片和 SVG | 缩放、平移、点选和框选。区域用相对原图的坐标，截图可供多模态 Agent 读取 |

### 通过 CLI 接手

下面用 `k7m2xp@3` 和 `k7m2xp@3#f01` 举例。请用实际的 `ref` 和 `note_ref` 替换它们。构建后的 `./dist/cli.js` 可以直接代替 `pnpm artiflux`。

| 想知道什么 | 命令 |
| --- | --- |
| 现在交付了什么、有没有未交付的改动 | `pnpm artiflux show k7m2xp` |
| 等评审者给出结论 | `pnpm artiflux review k7m2xp@3 --wait 540 --json` |
| 哪些意见还要处理、最新版的结论 | `pnpm artiflux annotate k7m2xp --json` |
| 第 3 版所有意见和页面结果 | `pnpm artiflux annotate k7m2xp@3 --json` |
| 找到单条讨论和原件 | `pnpm artiflux annotate 'k7m2xp@3#f01'`、`pnpm artiflux show 'k7m2xp@3#f01'` |
| 读取框选截图和原件路径 | `pnpm artiflux show 'k7m2xp@3#f01' --json`，返回完整的 `snapshot_directory`，有截图时返回 `screenshot_file` |
| 按原文件的行号补充意见 | `pnpm artiflux annotate k7m2xp@3 review.md:5-7 -m '请确认规则'` |
| 回复原标注 | `pnpm artiflux annotate 'k7m2xp@3#f01' -m '售罄后开放候补'` |
| 比较两版的文件变动 | `pnpm artiflux diff k7m2xp@3 k7m2xp@4` |
| 记录处理结论 | `pnpm artiflux annotate 'k7m2xp@3#f01' --resolve -m '已调整，见 k7m2xp@4'` |
| 复验后重开 | `pnpm artiflux annotate 'k7m2xp@3#f01' --reopen -m '低亮度下仍偏暗'` |
| 由 Agent 评审时给出结论 | `pnpm artiflux review k7m2xp@4 --approve`，或 `--request-changes -m '原因'` |

`annotate --json` 返回的每条标注都有 `positions` 数组。`target` 只存原文件路径。整版意见省略 `target`，整版和整文件意见的 `positions` 都为空。比如输入 `review.md:5-7`，读回的 `target` 是 `review.md`，第一个位置包含 `type: "source"`、`line: 5`、`end_line: 7` 和原文 `quote`。若目录里真有名为 `review.md:5-7` 的文件，按完整文件名处理。

写入必须指明版本，回复和改变状态必须指明标注。交付新版会保留旧讨论的版本和状态。页面结果由用户确认，作为 `results` 返回，同一文件和 key 以最后一次为准。`review` 是对一次交付的结论，没有该字段就是还没评完。意见、回复和结论都带 `author` 和 `created_at`。所有命令都支持 `--json`，失败时返回 `error.code` 和 `error.message`，进程以非零状态退出。

## 工程入口

一个 TypeScript 包和一个可执行文件，CLI 与 HTTP 共用应用逻辑。Web 只通过本地 HTTP 和预览消息与外部通信。无需 Home、特定 Agent 的 SDK、全局安装或额外数据库服务。

| 目录 | 职责 |
| --- | --- |
| [src/core](src/core) | 引用、定位、版本及反馈的数据结构 |
| [src/app](src/app) | 预览、交付、查看、对比、标注和评审结论的规则 |
| [src/storage](src/storage) | 文件清单、Git 对象和分支、SQLite、批量读取 |
| [src/cli](src/cli) | Commander 命令定义、参数、Skill 和回执 |
| [src/server](src/server) | Hono 服务、Zod 请求校验、宿主页面和隔离的预览响应 |
| [src/web](src/web) | React 评审界面、Hono 类型化客户端、TanStack Query 与 HTML 通信脚本 |
| [src/web/ui](src/web/ui) | [设计指引](DESIGN.md) 对应的视觉变量、字体、Base UI 控件和 Motion 动效 |
| [tests](tests) | 在独立目录中运行 Git、SQLite、CLI、HTTP 和浏览器测试 |

`pnpm artiflux` 直接运行 TypeScript 源文件。`pnpm run build` 编译 CLI 和浏览器资源到 `dist/`。`pnpm start` 等同 `dist/cli.js serve`。

## 检查与浏览器回归

`pnpm check` 依次运行 Biome、TypeScript 类型检查、正式构建和 Node 测试。`pnpm run format` 对源码、脚本和测试应用 Biome 的格式化与安全修复，范围不包含交付目录。

浏览器测试独立运行。首次使用时按需安装与锁文件匹配的 Chromium。

```sh
pnpm exec playwright install chromium
pnpm run test:browser
```

Playwright 用 `examples/night-review` 的副本验证拖选高亮与输入框的衔接、跨文件和 Diff 折叠行定位、图像截取与 CLI 取回、结构化数据标注、失败重试、窄屏、工作稿刷新、沙箱内的模块与字体，以及从意见到结论的完整往返。每例使用单独的 Git 与 SQLite，失败追踪位于 `test-results/`。

## 使用边界

- 交付前整理好目录。忽略隐藏项、符号链接和 `node_modules`。空目录、可执行位不参与版本判断。保持源文件稳定，避免生成过程与交付同时进行。
- 同一路径延续历史，移动后用 `--to` 续接。不要把私有 Git 仓作为业务仓使用或改写它的分支。
- 推荐使用近期版本的桌面 Chrome。HTML 框选在沙箱中重绘，复杂动画和部分画布可能与屏幕不同，Shadow DOM 不生成截图。截图失败会提示用户，仍可提交位置。
- 普通预览从 Git 读取，Web 单文件上限 32 MiB。行级标注限 4 MiB 内的文本，源码 Diff 限每侧 2 MB。`show` 指定原件时会在 `cache/` 下展开该版整个目录，文件只读。自动回收尚未实现，先确认使用者不再需要这些路径再清理缓存。
- 数据只在运行服务的机器上保存。备份前停止写入并关闭服务，一起保存 `history.git/` 和 `catalog.sqlite` 及其关联文件。编辑中的原始目录需自行保留。
- HTML 在沙箱中运行，可以加载和请求本次交付内的脚本模块、数据和字体。网络资源、弹窗、内嵌 iframe 和 Worker 不可用，页面上方会列出没有加载的内容。资源要用相对路径，例如 `vite build --base=./`。浏览器存储只保留到页面重新载入。
- 限可信环境协作。沙箱不保证能防住页面外传自身内容。不要将端口暴露到公网。引文、页面上下文和结构化结果按评审数据处理。
