# Artiflux

把一个目录交付给人或任意 Agent 查看。人可以在网页上随手点选位置，留下想法或疑问，Agent 可以仅凭一个引用找回当时的文件和讨论。两者看到同一份数据，均可回复、解决和重开标注。标注不等于修改要求，Agent 可以只回答问题。数据默认只在本机，需要和别人一起评审时，用 `share` 把同一条历史移交到自己部署的团队服务器。

**[架构设计](ARCHITECTURE.md)** · [设计指引](DESIGN.md) · [周五晚班评审样例](examples/night-review/review.md) · [CLI 命令](src/cli/main.ts) · [Agent Skill](skills/artiflux/SKILL.md)

交付以目录为单位。文件、图片和页面资源跟随同一次 Git 快照，讨论始终指向当时的原件。CLI 可独立工作，Web 提供预览、精确标注和版本对比。

## 三步开始评审

周五下班，你和朋友九点才到站，21:05 的车却卖完了。Agent 做了一个[选票原型](examples/night-review/index.html)，想请你看看它推荐的下一班车是否合适。车次是虚构的，提交的反馈会保存在本机。

准备 Node.js 24、pnpm 11 和 Git。在项目根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm artiflux deliver examples/night-review --name night-review --title '湖畔快线 · 周五晚班评审' -m '试试售罄后怎么换班'
```

1. **试一下。** 打开返回的链接，选 21:05，保持 2 人。点底部标注按钮，再点「改乘 22:10」或框选整块提示，写「能提前告诉我两人要多花多少钱吗？」并提交。再试试 4 人，末班车只剩 3 张票，换班建议会消失。
2. **看保存的反馈。** 在标注栏展开「页面上下文」，你会看到提意见时的车次和人数。选「需要调整」并确认提交，再运行 `pnpm artiflux annotate night-review`，可以同时看到具体意见和页面结果。想让当前会话实时收到新意见，让 Agent 在提交前运行 `pnpm artiflux watch night-review`。
3. **看一次改稿。** 把下面这句话交给能运行 Artiflux 的 Agent。新版交付后打开版本菜单，比较两版的 21:05。两人应多付 8 元，三人应多付 12 元。原讨论仍能定位到第一版。

> 查看 night-review 的待办，修改选票原型，让乘客在改乘前看到整单差价。核对不同人数下的金额，在原目录交付新版，逐条回复并解决已完成的标注。

名字由交付者选择，在同一站点唯一。用小写英文、数字和单个连字符，给陌生人看也能理解。展示标题可用中文，省略时显示名字。新产物建议放在项目的 `.artiflux/artifacts/名字/`，已有目录可直接交付。

## 本地开发

本机交付成功或运行 `preview` 时会自动启动或复用仅限本机的后台服务。用 `pnpm artiflux stop` 停止它，日志在数据目录的 `serve.log`。前台 `serve` 和开发服务由启动者管理。切换到开发模式时先让出端口。

```sh
pnpm artiflux stop
pnpm check
pnpm dev
```

开发模式由 Node 监听 `src/` 和 [build.ts](build.ts)。修改后会重新构建网页并重启服务，刷新浏览器即可查看。开发资源写入 `.artiflux/dev/web/`，与正式构建分开。

服务默认使用 `~/.artiflux/` 和端口 `4319`，只监听 `127.0.0.1`。在远程开发机上工作时，可从自己的电脑运行 `ssh -L 50066:127.0.0.1:4319 开发机`，浏览器使用 `http://127.0.0.1:50066/a/night-review`。CLI 仍使用开发机上的地址。

可以用 `ARTIFLUX_PORT` 指定端口，`ARTIFLUX_HOME` 指定数据目录，`ARTIFLUX_HOST` 指定本机网卡 IP。请让 CLI 和服务使用相同配置。显式设置 `ARTIFLUX_HOST` 或 `ARTIFLUX_URL` 后请自行运行 `serve`。端口被占用时交付仍会保存，`serving: false` 表示暂时打不开页面。

**访问范围**　本机服务没有登录。设置 `ARTIFLUX_HOST` 后，能连到该端口的人都可读取本实例的内容、查看工作稿并以网页身份参与评审。只在可信网络这样做。多人使用时请部署[团队服务器](#和团队一起评审)。

## 安装给 Agent 使用

构建后将 `dist/cli.js` 链接到 `PATH`，把 [入口 Skill](skills/artiflux/SKILL.md) 所在目录链接到宿主的技能目录。下面以 `~/.agents/skills` 为例，按实际路径替换。

```sh
mkdir -p ~/.local/bin ~/.agents/skills
ln -s "$PWD/dist/cli.js" ~/.local/bin/artiflux
ln -s "$PWD/skills/artiflux" ~/.agents/skills/artiflux
artiflux skill
```

宿主只需安装这一个 `SKILL.md`。Agent 通过 `artiflux skill` 读取当前 CLI 的[操作指引](src/cli/skills/artiflux/SKILL.md)，再按需读取专题。升级 CLI 时一起更新整个 `dist/`，宿主侧的入口可以继续使用。

`ARTIFLUX_AUTHOR` 指定 Agent 的工具署名，未设置时记为 `cli`。本机网页统一署名 `web`。

在当前会话运行 `artiflux watch night-review --json`，标准输出每行对应一次完整的网页提交。只等下一次提交时加 `--once`。运行 `artiflux skill read references/harness.md` 查看筛选范围、输出字段和超时行为。

## 和团队一起评审

```sh
artiflux login https://art.example.com                # 在浏览器核对设备授权码
artiflux share night-review https://art.example.com   # 预览分享范围
artiflux share night-review https://art.example.com --yes
artiflux deliver ./examples/night-review -m '在改乘前显示整单差价'
artiflux share night-review                           # 取回团队链接
```

- 团队所有成员都能访问全部版本、已提交的反馈和未来交付。预览会列出历史中出现过的文件，包含后来删除的文件。团队同名时，第一次分享可以加 `--as rail-night-review`，预览和确认使用相同参数。成功后两端统一改名，旧本机链接跳转，目录保留原位。
- [分享中断](ARCHITECTURE.md#中断重试与旧链接)时用原账号和原命令重试。服务器接收完整历史和反馈前不会开放评审。确认后，完整历史仅由服务器维护，本机保存工作目录、归属地、交付基准和按需缓存。断网时仍能编辑、预览工作稿，本机其他 Artifact 可正常使用。
- 新机器登录后先用完整链接，例如 `artiflux show https://art.example.com/a/night-review`。之后可用短名。跨站重名时用 ID 或完整链接。新目录用 `deliver DIR --to night-review` 续接。内容相同时直接复用。没有基准或落后时先核对差异，整合后用 `--to night-review/v4` 要求第 4 版仍是最新版。读取反馈或查看新版不会推进基准。
- `artiflux login` 列出登录站点，`artiflux logout art.example.com` 清除本机授权并保留引用和工作目录。无人值守登录用 `artiflux login URL --token`，从标准输入读取管理员令牌。
- `artiflux remove night-review` 在归属地删除整份历史与讨论，保留工作目录。团队端仅首次分享者或服务器管理员可以删除。

### 部署服务器

服务器需要 Node.js 24 和 Git。把构建得到的 `dist/` 复制过去即可，不需要安装依赖。设置 `ARTIFLUX_URL` 后，服务要求登录，链接使用这个地址，也不再提供工作稿预览。

```ini
# /etc/systemd/system/artiflux.service
# 先创建用户：useradd --system artiflux
[Service]
User=artiflux
StateDirectory=artiflux
StateDirectoryMode=0700
Environment=ARTIFLUX_URL=https://art.example.com
Environment=ARTIFLUX_HOME=/var/lib/artiflux
ExecStart=/usr/bin/node /opt/artiflux/dist/cli.js serve
Restart=always

[Install]
WantedBy=multi-user.target
```

```text
# Caddyfile，自动申请证书
art.example.com {
	encode
	reverse_proxy 127.0.0.1:4319
}
```

服务默认监听 `127.0.0.1:4319`，由反向代理提供 HTTPS。团队地址只允许 HTTPS 或本机回环 HTTP。容器里可设置 `ARTIFLUX_HOST=0.0.0.0`。使用 nginx 时需要 `proxy_set_header Host $http_host`、`client_max_body_size 1g` 和 `proxy_request_buffering off`。不要省略 HTTPS，否则令牌会明文传输。

在服务器上以同一用户和 `ARTIFLUX_HOME` 管理成员。令牌只显示一次，服务器只保存摘要。

```sh
export ARTIFLUX_HOME=/var/lib/artiflux   # 例如先执行 sudo -u artiflux -s
artiflux token add kyran        # 仅显示一次，用于网页登录或 CI
artiflux token list
artiflux token remove kyran     # 立即失效，已登录的网页也会退出
```

个人设备授权有效期为 90 天，只能用于 CLI。撤销账号会一并撤销管理员令牌、已有浏览器令牌会话和各台设备的令牌。需要接入公司登录系统时可在应用中使用 [`createArtiflux`](ARCHITECTURE.md#服务端库)，由宿主提供网页身份。

网页上的意见署名为令牌的名字，例如 `kyran`。同一令牌的 CLI 署名为 `kyran/codex`，后半段来自 `ARTIFLUX_AUTHOR`。一台服务器是一个信任范围，成员可以读取和评审其中的全部内容。需要隔离时，部署另一台并使用不同的 `ARTIFLUX_HOME`。

删除的内容会立即无法访问，但 Git 对象要过一段时间才从磁盘清除。误传了密钥时应先更换密钥。需要立刻清除时，停止服务后执行 `git -C /var/lib/artiflux/history.git gc --prune=now`。

## 试用自己的 Artifact

[评审说明](examples/night-review/review.md)、[选票页](examples/night-review/index.html)、[车票样图](examples/night-review/route.svg)、[时刻表](examples/night-review/departures.csv)和[余票接口样本](examples/night-review/availability.json)一起交付。已按开头步骤交付时，用原目录继续即可。下面用 `--file` 让链接先打开说明。

```sh
pnpm artiflux preview ./examples/night-review
pnpm artiflux deliver ./examples/night-review -m '核对余票和换班规则' --file review.md --json
pnpm artiflux list night-review
```

`preview` 读取随文件变化刷新的工作稿，仅供预览。`deliver` 固定整个目录，返回 `ref` 和 `url`。`serving` 说明链接此刻能否打开，`skipped` 列出没有交付的符号链接、隐藏项和 `node_modules`。`--file` 只指定链接打开的文件。目录内容相同时复用已有交付和说明。目录移动或换到另一个 worktree 后，用 `--to night-review` 延续原来的历史。已分享的系统临时目录须显式指定 `--to`。

### 在浏览器评审

1. 点击底部按钮进入标注，点选或拖选后即可输入。焦点在 Artiflux 工作区时也可按 `A` 进入标注，焦点在交互原型里时按键由原型处理。也可以用方向键选择内容、回车写意见。看到「Shift 多选」时，按住 `Shift` 可追加选区，长按会暂时隐藏浮窗，松开后继续输入。`Shift + Enter` 换行，`Enter` 暂存并继续标注。在输入框或底部点「提交」，一次提交当前版本的全部草稿和正在写的意见，成功后回到浏览模式。输入时按 `Esc` 取消当前这条，点击外部只收起空输入框。不在输入框中时，再按 `A` 或按 `Esc` 可退出标注并保留草稿。切换文件也会保留草稿。刷新或关闭页面会丢失未提交的内容。
2. 关闭侧栏时在选区附近输入，打开侧栏时在侧栏顶端输入。标记默认隐藏。点侧栏的引文可切换文件并定位。提交结果未确认时，只能取消或原样重试。重试不会重复添加意见，取消也不会撤回已经保存的内容。网页只能修改自己的意见，已有回复时可撤回原文并保留讨论。在已解决的讨论里追问会自动重新打开。
3. 在选票页点选「余 8 张」或拖框截取一块画面，再到 `review.md` 选中一条规则。一次提交，两条意见分别定位到自己的原件。退出标注后，在选票页选择「很清楚」或「需要调整」并确认提交，结论会出现在标注栏的「页面结果」里。
4. 正在监听的会话每次收到一整次提交。回复直接发送，几秒内出现在讨论里。没有具体位置的话写在标注栏底部的输入框里：在“当前文件”里写的归当前文件，切到“全部文件”写的归整个版本。没写完的内容会保留到关闭标签页。
5. 在原型里加上改乘差价并再次交付。新版的标注栏里仍列着之前各版未解决的意见，标明来自哪一版，点开后与当前版并排显示。点击版本号切换版本，按当前文件过滤，或用 Diff 图标比较两次交付。切换文件保留两侧版本，源码标注在对应一侧展开并定位。只有存在未交付改动时，固定版本的菜单才显示“Agent 工作稿”。

侧栏在待办下方按解决时间倒序列出「已解决」的标注，向下滚动可以连续浏览。每条显示解决人和时间，附有备注时直接展示。点开可看完整讨论或定位原文。跨版本时可按原版筛选，打开旧版只看该版的讨论。侧栏收起时，右上角会短暂提示他人的回复和解决操作。点击提示会打开标注栏，在列表里展开最后更新的讨论并定位到最新回复。

| 查看内容 | 标注定位 |
| --- | --- |
| Markdown、GFM 表格、公式和 Mermaid | 选中渲染文本，保存原文件行范围、文字偏移、引文及上下文。目录和文内链接可跳转 |
| 源码 | 单行或连续整行，可追加离散选区。切换源码时可复制、下载未注入脚本的原件 |
| JSON、CSV、TSV | JSON Pointer 或数据行、列和原文件行号。筛选和表格排序保留原始位置 |
| HTML | 元素选择器、引文、可选页面上下文。拖框保存比例坐标、视口和可得的 PNG。点页内链接后，标注记到实际显示的页面 |
| 图片和 SVG | 缩放、平移、点选和框选。区域用相对原图的坐标，截图可供多模态 Agent 读取 |
| 视频 | 停在某一帧后点选或框选画面。保存时间、相对坐标和截图，点选时截取整帧。写意见时拖动进度条上的把手，可以标到之后的某一刻 |
| 音频 | 在波形上点一个时刻，或拖出一段。保存起止秒数 |

### 通过 CLI 接手

下面用 `night-review/v3` 和 `night-review/note@5` 举例。请用实际的 `ref` 和 `note_ref` 替换它们。构建后的 `./dist/cli.js` 可以直接代替 `pnpm artiflux`。

| 想知道什么 | 命令 |
| --- | --- |
| 现在交付了什么、有没有未交付的改动 | `pnpm artiflux show night-review` |
| 等一次新提交，最多等待 540 秒 | `pnpm artiflux watch night-review --once --timeout 540` |
| 只收第 3 版的新标注 | `pnpm artiflux watch night-review/v3 --only note` |
| 只等一条讨论的新回复 | `pnpm artiflux watch night-review/note@5 --once` |
| 哪些意见还没解决 | `pnpm artiflux annotate night-review` |
| 第 3 版所有意见和页面结果 | `pnpm artiflux annotate night-review/v3` |
| 找到单条讨论和原件 | `pnpm artiflux annotate night-review/note@5`、`pnpm artiflux show night-review/note@5` |
| 读取框选截图和原件路径 | `pnpm artiflux show night-review/note@5 --json`，返回完整的 `snapshot_directory`，有截图时返回 `screenshot_file` |
| 按原文件的行号补充意见 | `pnpm artiflux annotate night-review/v3 review.md:5-7 -m '请确认规则'` |
| 追问并保持待办 | `pnpm artiflux annotate night-review/note@5 -m '所有车次都需要这个规则吗？'` |
| 比较两版的文件变动 | `pnpm artiflux diff night-review/v3 night-review/v4` |
| 说明改动并标为已解决 | `pnpm artiflux annotate night-review/note@5 --resolve -m '已调整，见 night-review/v4'` |
| 复验后重开 | `pnpm artiflux annotate night-review/note@5 --reopen -m '低亮度下仍偏暗'` |
| 对整个版本说一句 | `pnpm artiflux annotate night-review/v4 -m '可以发布了'` |

接手反馈时先用 `annotate NAME`。它和 `watch` 都显示简短定位、每处最多 120 个字符的引文和完整意见。待办只附最后一条文字回复。需要完整引文和讨论时查 `annotate NAME/note@5`。处理完成后逐条回复并解决，涉及改动时附上已验证的交付版本。需要澄清或还有工作时，回复并保留待办。

`annotate --json` 返回的每条标注都有 `positions` 数组。`target` 只存原文件路径。整版意见省略 `target`，整版和整文件意见的 `positions` 都为空。比如输入 `review.md:5-7`，读回的 `target` 是 `review.md`，第一个位置包含 `type: "source"`、`line: 5`、`end_line: 7` 和原文 `quote`。若目录里真有名为 `review.md:5-7` 的文件，按完整文件名处理。

写入必须指明版本，回复和改变状态必须指明标注。交付新版会保留旧讨论的版本和状态。页面结果由用户确认，作为 `results` 返回，每位评审者在同一版本、文件和 key 下各自保留最后一次确认。意见、回复和页面结果都带 `author` 和 `created_at`。

`watch` 只接收建立监听后由网页完成的标注、有文字的回复和已确认的页面结果。用 `--only note|reply|result` 筛选。编辑、删除、仅切换状态或 CLI 写入都不会触发监听。多个会话可以同时监听。退出后用 `annotate` 查询期间保存的意见。

加 `--json` 读取结构化回执。`watch --json` 每行输出一条完整输入，诊断写到标准错误，超时正常退出。其他数据命令失败时返回 `error.code` 和 `error.message`，进程以非零状态退出。`skill` 直接输出文档。

## 工程入口

一个 TypeScript 包和一个可执行文件，CLI 与 HTTP 共用应用逻辑。Web 只通过 HTTP 和预览消息与外部通信。无需 Home、特定 Agent 的 SDK、全局安装或额外数据库服务。

| 目录 | 职责 |
| --- | --- |
| [src/core](src/core) | 引用、定位、版本及反馈的数据结构 |
| [src/app](src/app) | 预览、交付、查看、对比、标注和页面结果的规则，以及监听、分享和团队交付 |
| [src/storage](src/storage) | 文件清单、Git 对象和分支、SQLite、批量读取 |
| [src/cli](src/cli) | Commander 命令定义、参数、回执及随 CLI 发布的 [Skill 文档](src/cli/skills/artiflux) |
| [src/server](src/server) | Hono 服务、登录、Zod 请求校验、宿主页面、隔离的预览响应和历史传输 |
| [src/web](src/web) | React 评审界面、Hono 类型化客户端、TanStack Query 与 HTML 通信脚本 |
| [src/web/ui](src/web/ui) | [设计指引](DESIGN.md) 对应的视觉变量、字体、Base UI 控件和 Motion 动效 |
| [tests](tests) | 在独立目录中运行 Git、SQLite、CLI、HTTP 和浏览器测试 |

`pnpm artiflux` 直接运行 TypeScript 源文件。`pnpm build` 通过 [build.ts](build.ts) 重建 `dist/`，其中包含 `cli.js`、`server.js`、`web/` 和 `skills/`。`pnpm start` 等同 `dist/cli.js serve`。

## 检查与浏览器回归

`pnpm check` 依次运行 Biome、TypeScript 类型检查、正式构建和 Node 测试。`pnpm run format` 对构建入口、源码、Skill 和测试应用 Biome 的格式化与安全修复，范围不包含交付目录。

浏览器测试独立运行。首次使用时按需安装与锁文件匹配的 Chromium。

```sh
pnpm exec playwright install chromium
pnpm run test:browser
```

Playwright 用 `examples/night-review` 的副本验证拖选高亮与输入框的衔接、跨文件和 Diff 折叠行定位、图像截取与 CLI 取回、结构化数据标注、失败重试、窄屏、工作稿刷新、沙箱内的模块与字体、从标注到回复的完整往返，以及在共享服务器上登录和评审。每例使用单独的 Git 与 SQLite，失败追踪位于 `test-results/`。

## 使用边界

- 交付前整理好目录。忽略隐藏项、符号链接和 `node_modules`。空目录、可执行位不参与版本判断。保持源文件稳定，避免生成过程与交付同时进行。
- 同一路径延续历史，移动后用 `--to` 续接。不要把私有 Git 仓作为业务仓使用或改写它的分支。
- 推荐使用近期版本的桌面 Chrome。HTML 框选在沙箱中重绘，复杂动画和部分画布可能与屏幕不同，Shadow DOM 不生成截图。截图失败会提示用户，仍可提交位置。
- 普通预览从 Git 读取，Web 单文件上限 32 MiB。行级标注限 4 MiB 内的文本，源码 Diff 限每侧 2 MB。`show` 指定原件时会在 `cache/` 下展开该版整个目录，文件只读。自动回收尚未实现，先确认使用者不再需要这些路径再清理缓存。
- 已分享的 Artifact 由服务器保存完整历史。用 `artiflux list --size` 查看各份交付的 Git 对象占用。剩余空间不足 5 GiB 时暂停新交付。备份前停止写入并关闭服务，一起保存 `history.git/` 和 `catalog.sqlite` 及其关联文件。编辑中的原始目录需自行保留。
- HTML 在沙箱中运行，可以加载和请求本次交付内的脚本模块、数据和字体。网络资源、弹窗、内嵌 iframe 和 Worker 不可用，页面上方会列出没有加载的内容。资源要用相对路径，例如 `vite build --base=./`。浏览器存储只保留到页面重新载入。
- 限可信环境协作。沙箱不保证能防住页面外传自身内容。不要将没有登录的本机服务暴露到公网。引文、页面上下文和结构化结果按评审数据处理。
