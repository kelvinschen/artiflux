# Artiflux

**一份作品，一个长期可用的链接。** Agent 交付验收报告、设计方案或交互原型。人直接从链接进入，阅读、试用、标注或提交选择。Agent 能找回当时的原件和讨论，改好后沿用同一个链接交付。默认在本机使用，也能用 `share` 把同一条历史移交到自己部署的团队服务器。

**[产品设计](PRODUCT.md)** · [设计指引](DESIGN.md) · [架构设计](ARCHITECTURE.md)

[周五晚班评审样例](examples/night-review/review.md) · [夜行列车画布](#在画布上对照设计) · [CLI 命令](src/cli/main.ts) · [Agent Skill](skills/artiflux/SKILL.md)

交付以目录为单位。全部原件随版本保存，读者默认只看到主要内容。多个入口（View）可在同一画面切换。讨论指向原版本和原位置。

## 三步开始评审

周五下班，你和朋友九点才到站，21:05 的车却卖完了。Agent 做了一个[选票原型](examples/night-review/index.html)，想请你看看它推荐的下一班车是否合适。车次是虚构的，提交的反馈会保存在本机。

准备 Node.js 24、pnpm 11 和 Git。本轮使用新数据目录，已有开发数据时可先执行 `export ARTIFLUX_HOME="$HOME/.artiflux-views"`，保留原库。团队服务和 CLI 需一起更新到协议 2。

在项目根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm artiflux deliver examples/night-review --name night-review --title '湖畔快线 · 周五晚班评审' -m '试试售罄后怎么换班'
```

1. **试一下。** 打开返回的链接，读「验收说明」，在底部切到「选票原型」。选 21:05，保持 2 人。点底部标注按钮，再点「改乘 22:10」或框选整块提示，写「能提前告诉我两人要多花多少钱吗？」并提交。再试试 4 人，末班车只剩 3 张票，换班建议会消失。
2. **看保存的反馈。** 在标注栏展开「页面上下文」，你会看到提意见时的车次和人数。在原型里选「需要调整」，点一次「提交选择」，再运行 `pnpm artiflux annotate night-review`，可以同时看到具体意见和页面结果。想让当前会话实时收到新意见，让 Agent 在提交前运行 `pnpm artiflux watch night-review`。
3. **看一次改稿。** 把下面这句话交给能运行 Artiflux 的 Agent。新版交付后，从原链接进入最新版。切到选票原型，从顶部版本菜单切回 v1，复验 21:05 的提示。两人应多付 8 元，三人应多付 12 元。原讨论仍能定位到第一版。

> 查看 night-review 的待办，修改选票原型，让乘客在改乘前看到整单差价。核对不同人数下的金额，在原目录交付新版，逐条回复并解决已完成的标注。

名字在同一站点唯一，使用小写英文、数字和单个连字符。展示标题可用中文，省略时显示名字。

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
- 团队端仅首次分享者或服务器管理员可以删除和恢复作品。删除后团队成员都无法访问。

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

移入回收站会立即关闭访问，30 天内可恢复。期满后清除反馈和分支，未被其他版本引用的对象由 Git 后续回收。误传了密钥时应先更换密钥。

## 交付自己的 Artifact

### 先写，第一个命令就能交付

新作品可以直接写进 `${ARTIFLUX_HOME:-$HOME/.artiflux}/work/<name>/`。不用初始化、登记或修改业务仓库。第一次交付从目录名取名。现有构建产物也可以原地交付，首次指定 `--name`。

```sh
work="${ARTIFLUX_HOME:-$HOME/.artiflux}/work/check-in"
mkdir -p "$work"
printf '# 入场验收\n\n请核对电子票能否重复使用。\n' > "$work/index.md"
artiflux deliver "$work" -m '新增电子票验收说明'
artiflux list "$PWD"
artiflux show check-in
```

- `preview DIR` 是可选的实时预览，不产生作品、版本或标注。`deliver DIR` 固定整个目录。`serving` 表示服务是否可用，`skipped` 列出跳过的条目。`--json` 适合程序读取。
- 继续编辑后再运行 `deliver DIR -m '首行写读者能感受到的变化'`。说明可选，换行补充验证方法。内容相同时复用原来的版本和说明。移动目录后用 `--to NAME` 续接。已分享的系统临时目录每次都要显式指定目标。
- 首次交付的发起目录仅保存在本机，可用 `list` 搜索。`show NAME` 返回工作目录和未交付改动状态。如果约定的工作目录整个丢失，`show NAME` 会从最新版重建。已有工作稿、主动删除的个别文件和外部目录保持原样。

### 单入口零配置，多入口用 artiflux.json

有 `artiflux.json` 时以它为准。否则依次查找根目录的 `index.canvas`、`index.html`、`index.htm`、`index.md`、`README.md`。都没有时，唯一可展示的文件直接打开。候选不唯一时，在根目录明确指定一个或多个入口。第一个默认打开，只有一个时隐藏切换器。

[周五晚班的声明](examples/night-review/artiflux.json)让读者直接在[说明](examples/night-review/review.md)和[原型](examples/night-review/index.html)之间切换。

```json
{
  "views": [
    { "title": "验收说明", "path": "review.md" },
    { "title": "选票原型", "path": "index.html" }
  ]
}
```

每项提供非空标题和指向目录内文件的相对路径，路径不能重复。保持路径稳定，跨版本切换时就能找到同一方案。声明属于该版快照。读者可以从正文打开未声明的[时刻表](examples/night-review/departures.csv)和[余票样本](examples/night-review/availability.json)，标注后返回原处。页面所需的样式、脚本和图片随目录交付。入口只组织阅读顺序，交付前要自行移除无关内容。

### 在画布上对照设计

[夜行列车画布](examples/night-canvas/index.canvas)把色板、说明、两种购票状态和选座原型放在一个 View 里。可先用 `preview` 看效果，想标注或提交座位时再交付。

```sh
pnpm artiflux preview examples/night-canvas
pnpm artiflux deliver examples/night-canvas --name night-canvas --title '夜行列车 · 购票设计' -m '核对改乘差价和选座流程'
```

1. **试两种跳转。** 在两人画板加一人，点「查看右侧选座方案」，视野移到右侧。选好座位后用浏览器后退，刚才的三人和座位都还在。点「改乘 22:10」则在当前画板打开一份独立的选座页。
2. **移动和缩放。** 拖动空白处或静态图片平移。手指在触控板上滚动时，可滚动的内容优先。按住空格或中键拖动可以从网页上平移。捏合或按住 `Ctrl` / `⌘` 滚动缩放。鼠标悬停在右下角的百分比上可展开加减按钮，触屏上轻点展开。宽屏点击百分比回到全图，窄屏点击展开后的「全图」。
3. **聚焦一块画板。** 鼠标移到四人画板上，点右上角「聚焦画板」，试着再加一人。按 `Esc` 或点顶部「返回画布」，视野回到原处，画板仍显示五人。
4. **对照着提意见。** 点「标注」后点选按钮，或从网页框到左边的色板。运行 `pnpm artiflux annotate night-canvas` 查看画板和截图，`show night-canvas/note@1` 可同时找回画布和相关原件。

使用 [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/) 的三种节点。`file` 放内容，`text` 写 Markdown 说明与链接，`group` 用标题和颜色划分区域。用 `x`、`y`、`width`、`height` 安排内容。即使画布放在子目录，`file` 仍从交付根目录读取。HTML 按声明尺寸直接运行。可用 `subpath` 给同一网页传入不同片段，如 `#party-2` 和 `#party-4`。HTML 和 Markdown 的相对链接用各自文件所在目录解析。普通链接留在当前画板，指向当前画布的 `index.canvas#seats` 则移到 ID 为 `seats` 的画板。详见[画布文件与入口](ARCHITECTURE.md#画布文件与入口)。

### 在浏览器评审

有多个入口时，按 `←`、`→` 切换上一个或下一个入口，首尾循环。底部功能区闲置时会收起，切换入口、悬停或点按均可展开。挡住内容时，拖动左侧六点手柄或直接拖走小胶囊。也可以用 `Tab` 选中手柄，按 `Shift` 加方向键移动，按 `Home` 回到底部中央。

1. **打开链接。** 交付回执的 `url`（如 `/a/night-review`）每次打开进入最新版。`ref`（如 `night-review/v1`）标识本次交付。新版本到达时，只提示「查看」。顶部菜单可读交付说明、切换版本、复制此版本链接。要引用一处反馈，复制标注链接。
2. **选中内容。** 点底部标注按钮或按 `A`，点选或拖选后写意见。独立 HTML 原型内的按键由原型处理。画布里的 HTML 也支持 `A`，输入文字时保留原生按键。支持方向键选择、回车写意见，提示「Shift 多选」时可追加选区。直接在标注栏写意见会带上开始输入时的页面。`Enter` 提交，`Shift + Enter` 换行，`Esc` 取消当前选区。
3. **一起提交。** 例如在原型里框选「余 8 张」，写完点「暂存并继续」，回到验收说明再选一条规则。有暂存项时，回车会继续暂存。点「提交」或按 `⌘/Ctrl + Enter` 一次发送当前版本的意见。每条分别定位到自己的原件。暂存意见可跨入口保留，刷新或关闭网页会丢失。发送状态不确定时可原样重试或取消重试。
4. **跟进讨论。** 最新版的标注栏汇集跨版本的未解决讨论，最新提出的意见排在最前。多个来源时可筛选一个页面，已解决的摘要也按此筛选。切换页面保持筛选，新意见跟随实际阅读位置。点引文回到原文，再返回之前的位置。打开历史版本时可查看该版意见。画面标记默认隐藏，只出现在对应原件上。
5. **回复和复验。** 新版不会搬移或关闭旧讨论。点回复提示直达最新答复。展开「已解决」查看完整讨论，追问会重开。网页只能修改自己的意见，已有回复时可撤回原文并保留讨论。

作品菜单可下载图片、音视频、Markdown、表格、JSON 等文件的原件。HTML 与 Canvas（包括聚焦画板）使用链接分享。需要离线成品时请 Agent 按需制作。

| 查看内容 | 标注定位 |
| --- | --- |
| Markdown、GFM 表格、公式和 Mermaid | 选中渲染文本，保存原文件行范围、文字偏移、引文及上下文。目录和文内链接可跳转 |
| Markdown 内嵌图片 | 点选后保留图片在文档中的位置和原图路径。用 `artiflux show NAME/note@N` 直接找到该版本的文档和图片 |
| 纯文本 | 按行选择，可追加离散选区。作品菜单可下载原文件 |
| JSON、CSV、TSV | JSON Pointer 或数据行、列和原文件行号。筛选和表格排序保留原始位置 |
| HTML | 点选元素后直接写意见，保留选择器、引文和可选页面上下文，后台给 Agent 附上定位图。手动拖框会预览选区原图，另存比例坐标和视口。点页内链接后，标注记到实际显示的页面 |
| JSON Canvas | 标注归到画布。节点内保留节点 ID 和内容本身的位置。可点空白或分组，也可跨画板框选，一次生成一条讨论和一张选区图 |
| 图片和 SVG | 缩放、平移、点选和框选。区域用相对原图的坐标，截图可供多模态 Agent 读取 |
| 视频 | 停在某一帧后点选或框选画面。保存时间、相对坐标和截图，点选时截取整帧。写意见时拖动进度条上的把手，可以标到之后的某一刻 |
| 音频 | 在波形上点一个时刻，或拖出一段。保存起止秒数 |

### 在 HTML 中保存状态与提交结果

普通页面无需接入 SDK。交付后的 HTML 可在页面自己的操作中使用 `window.artiflux`。工作稿和独立文件没有这个对象。[示例实现](examples/night-review/index.html)把未提交的车次留在本地，意见附上车次和人数，最后只提交一次选择。

| 页面需求 | 用法 |
| --- | --- |
| 切换方案、刷新或换版后保留勾选 | 用 `localStorage` 存草稿。在同一浏览器、同一站点和同一登录账号下，每份作品的各 View、画板和版本共用。不同设备各自保存 |
| 让 Agent 知道标注时的场景 | `window.artiflux?.setContext({ train, passengers })`。只给后续标注附加信息，传 `null` 清除。上下文不参与定位 |
| 完成选片 | `await window.artiflux.submit('selection', { ids })` 返回是否保存成功。页面负责选择时机、显示结果和处理失败。无需二次确认 |
| 在另一台设备读取最新选择 | `await window.artiflux.getResult('selection')` 返回已提交的数据，缺失时为 `null`，读取失败时 Promise 被拒绝 |

一份作品每个 key 只有一份当前值，跨版本、文件和提交人共享。结构不再兼容时换 key。采用可序列化的 JSON，整次提交请求不超过 128 KiB。结果由 `annotate NAME` 和 `watch` 交给 Agent，标注栏只展示讨论。

### 通过 CLI 接手

下面用 `night-review/v3` 和 `night-review/note@5` 举例。请用实际的 `ref` 和 `note_ref` 替换它们。构建后的 `./dist/cli.js` 可以直接代替 `pnpm artiflux`。

| 想知道什么 | 命令 |
| --- | --- |
| 现在交付了什么、有没有未交付的改动 | `pnpm artiflux show night-review` |
| 等一次新提交，最多等待 540 秒 | `pnpm artiflux watch night-review --once --timeout 540` |
| 只收第 3 版的新标注 | `pnpm artiflux watch night-review/v3 --only note` |
| 只等一条讨论的新回复 | `pnpm artiflux watch night-review/note@5 --once` |
| 跨版本的未解决意见和当前页面结果 | `pnpm artiflux annotate night-review` |
| 第 3 版所有意见，含已解决 | `pnpm artiflux annotate night-review/v3` |
| 找到单条讨论和原件 | `pnpm artiflux annotate night-review/note@5`、`pnpm artiflux show night-review/note@5` |
| 直接读取标注截图 | `pnpm artiflux annotate night-review --json`，有图时可直接打开对应标注的 `screenshot_file` |
| 按原文件的行号补充意见 | `pnpm artiflux annotate night-review/v3 review.md:5-7 -m '请确认规则'` |
| 追问并保持待办 | `pnpm artiflux annotate night-review/note@5 -m '所有车次都需要这个规则吗？'` |
| 比较两版的文件变动 | `pnpm artiflux diff night-review/v3 night-review/v4` |
| 说明改动并标为已解决 | `pnpm artiflux annotate night-review/note@5 --resolve -m '已调整，见 night-review/v4'` |
| 复验后重开 | `pnpm artiflux annotate night-review/note@5 --reopen -m '低亮度下仍偏暗'` |
| 不带页面上下文留言 | `pnpm artiflux annotate night-review/v4 -m '可以发布了'` |

接手反馈时先用 `annotate NAME`。它和 `watch` 都给出原版 View 标题、文件位置、简短引文、页面提供的上下文和完整意见。有截图时，打开输出中的本机 PNG 路径就可以看图，无需展开整版。`element` 的 `Context PNG` 在周围内容中标明目标。`region` 的 `PNG` 展示用户框选的画面，容器选择器用于定位。用 `--json` 获取完整上下文和选择器。

待办只附最后一条文字回复。需要完整引文和讨论时查 `annotate NAME/note@5 --json`。处理完成后逐条回复并解决，涉及改动时附上已验证的交付版本。需要澄清或还有工作时，回复并保留待办。

`annotate --json` 返回的每条标注都有 `positions` 数组。`target` 只存原文件路径。直接留言时 `positions` 为空，CLI 没有页面上下文时可以省略 `target`。比如输入 `review.md:5-7`，读回的 `target` 是 `review.md`，第一个位置包含 `type: "source"`、`line: 5`、`end_line: 7` 和原文 `quote`。若目录里真有名为 `review.md:5-7` 的文件，按完整文件名处理。

画布意见的 `target` 是 `.canvas` 路径。节点内的位置带 `node.id`、声明的文件与尺寸，原地跳转后还会有 `node.page`。空白或分组上的点为 `canvas_point`。跨节点的 `canvas_region` 返回画布坐标、相交节点和可用的选区图。画布坐标可以为负值。

写入必须指明版本，回复和改变状态必须指明标注。交付新版会保留旧讨论的版本和状态。`annotate NAME --json` 的 `results` 按 key 返回整份作品的最新提交，附来源版本和文件。固定版本和单条讨论只返回标注。意见、回复和页面结果都带 `author` 和 `created_at`。

`watch` 只接收建立监听后由网页完成的标注、有文字的回复和页面提交的结果。用 `--only note|reply|result` 筛选。编辑、删除、仅切换状态或 CLI 写入都不会触发监听。多个会话可以同时监听。退出后用 `annotate` 查询期间保存的意见。

加 `--json` 读取结构化回执。`watch --json` 每行输出一条完整输入，诊断写到标准错误，超时正常退出。批量删除和恢复在 `items` 里逐项报告结果，有失败时进程返回非零。其他数据命令失败时返回 `error.code` 和 `error.message`，进程以非零状态退出。`skill` 直接输出文档。

## 找回和清理

首页列出最近的 12 份作品。可以置顶、搜索全部作品、按空间排序，或用「选择」和 `Shift` 连续多选。正常交付永久保留，淡出首页后仍能从原链接打开。作品菜单或首页删除后可立即撤销，也可在回收站恢复。

```sh
artiflux list "$PWD"
artiflux list --size
artiflux remove prototype-a prototype-b
artiflux list --trash
artiflux restore prototype-b
```

请明确列出作品名、ID 或作品链接。删除会影响整份作品，包括所有版本、讨论和结果。30 天内可沿原链接恢复，期满后在归属地清理。原工作目录始终保留。本机列表不联网，只包含已知的团队入口，团队站点上的列表反映实际状态。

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

Playwright 用 `examples/night-review` 的副本验证拖选高亮与输入框的衔接、跨入口和跨版本的讨论定位、作品链接、草稿与跨设备结果、回收站及恢复、图像截取与 CLI 取回、结构化数据标注、失败重试、窄屏、工作稿刷新、沙箱内的模块与字体、从标注到回复的完整往返，以及在共享服务器上登录和评审。每例使用单独的 Git 与 SQLite，失败追踪位于 `test-results/`。

## 使用边界

- 交付前整理好目录。忽略隐藏项、符号链接和 `node_modules`。空目录、可执行位不参与版本判断。保持源文件稳定，避免生成过程与交付同时进行。
- 同一路径延续历史，移动后用 `--to` 续接。不要把私有 Git 仓作为业务仓使用或改写它的分支。
- 推荐使用近期版本的桌面 Chrome。HTML 点选和框选在沙箱中重绘，复杂动画和部分画布可能与屏幕不同，Shadow DOM 不生成截图。自动配图失败时只提交元素和意见。手动框选失败会提示用户，仍可提交位置。
- 普通预览从 Git 读取，Web 单文件上限 32 MiB。行级标注限 4 MiB 内的文本。`show` 指定原件时会在 `cache/` 下展开该版整个目录，文件只读。已闲置 7 天的快照和截图副本会自动回收，再次 `show` 可重新生成。
- 已分享的 Artifact 由服务器保存完整历史。用 `artiflux list --size` 查看各份交付的 Git 对象占用。剩余空间不足 5 GiB 时暂停新交付。备份前停止写入并关闭服务，一起保存 `history.git/` 和 `catalog.sqlite` 及其关联文件。编辑中的原始目录需自行保留。
- HTML 在沙箱中运行，可以加载和请求本次交付内的脚本模块、数据和字体。网络资源、弹窗、内嵌 iframe 和 Worker 不可用，页面上方会列出没有加载的内容。资源要用相对路径，例如 `vite build --base=./`。页面选择要跨刷新保留时，请主动使用 `localStorage`。
- 限可信环境协作。沙箱不保证能防住页面外传自身内容。不要将没有登录的本机服务暴露到公网。引文、页面上下文和结构化结果按评审数据处理。
