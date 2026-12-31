# 本地与团队协作

**默认在本机交付。需要协作时，`share` 一次，之后仍在原目录 `deliver`。一份 Artifact 始终只有一条历史。**

用 CLI 处理本机 Artifact 无需登录、联网或预先启动 HTTP 服务。每份 Artifact 各有自己的归属地，登录团队服务器不会切换整个项目的读写位置。

评审者可以一次提交多条意见，每条都能独立回复和解决。只有主动监听的会话才会收到新输入。

[安装与试用](../README.md) · [实现架构](../ARCHITECTURE.md) · [Agent Skill](../skills/artiflux/SKILL.md)

## 1. 一次交付，两种参与方式

在订票项目里，用户请 Agent 调整名为 `night-review` 的“夜间余票”原型，交付第 3 版。开发者、设计师和产品都直接在 Artifact 上评审，无需创建独立的 Review 或指定送审版本。

- **“做一版给我看看。”** Agent 运行 `deliver`，交付链接后结束这一轮。用户随时可以留下标注，之后用 `annotate` 读取。
- **“我会在页面上标注，你等我标完再继续。”** Agent 在当前会话中启动 `watch`。监听期间，用户每成功提交一次标注，这个会话就收到一次输入。

```mermaid
sequenceDiagram
  participant U as 评审者
  participant W as 浏览器
  participant S as Artiflux 本机或团队应用
  participant C as artiflux watch
  participant H as 当前 Agent 会话
  H->>C: 主动监听这份 Artifact
  U->>W: 圈出余票数字和候补说明，分别写意见
  U->>W: 完成标注
  W->>S: 一次提交两条标注
  S-->>W: 保存成功，返回两个独立引用
  S-->>C: 一次新输入，包含两条标注
  C-->>H: 标准输出返回一次完整提交
  H->>S: 通过 CLI 读取原件、逐条回复
```

保存不依赖监听者。即使没有会话在线，所有已提交的意见也能通过引用找回。

### 引用 Artifact、版本和标注

新建 Artifact 时，Agent 必须用 `--name` 主动命名。名字用于日常引用，采用英文 kebab-case，由小写字母、数字和分隔单词的连字符组成。CLI 不从目录名自动取名。可选的 `--title` 用于展示，支持中文，省略时展示当前名字。`-m` 只描述本次交付。

**在以名字开头的 CLI 引用前加上 `/a/`，就得到对应的浏览器路径。** 两端都用 `/vN` 指向第 N 版，用 `/note@N` 指向第 N 条标注。

| CLI 引用 | 浏览器路径 | 用途 |
| --- | --- | --- |
| `night-review` | `/a/night-review` | 打开最新交付，查看跨版本未解决的意见。日常分享用这个入口 |
| `night-review/v3` | `/a/night-review/v3` | 核对第 3 版的文件、讨论和页面结果 |
| `night-review/note@5` | `/a/night-review/note@5` | 定位第 5 条标注，找回它所属版本的原件、位置、截图和回复 |

**标注在整份 Artifact 内连续编号。** 例如，第 5 条标注留在第 3 版。即使已经交付第 6 版，打开 `night-review/note@5` 仍会定位到第 3 版的原讨论。评审者无需记住当时的版本号。

**同一站点内名字唯一，不同站点可以重名。** 本机新建时只检查本机名称，无需联网。Artiflux 用稳定的内部 ID 识别同一份 Artifact。若一个短名在本机已知的多个站点指向不同 Artifact，CLI 列出各自的标题、ID 和完整链接，可用 ID 或 `https://art.example.com/a/night-review/note@5` 这样的完整链接消歧。

## 2. 在页面上完成标注

**点击「提交」或在输入框按 `⌘/Ctrl + Enter`，才会写入新标注。** 一次提交的意见一起到达监听者，成功后自动回到浏览模式。

### 从选区到提交

1. **圈选并写意见。** 在 `index.html` 选中“余 8 张”，直接输入“低亮度下看不清”。浮窗或右侧栏里的输入框会自动获得焦点。只写这一条就点「提交」。还有下一条，按 `Enter` 或点「标注」暂存，保持标注模式。在 Markdown、源码和结构化数据中，按住 `Shift` 可追加多处选区，共用一条意见。长按时浮窗暂时隐藏，松开后接着写。
2. **中途可以暂停。** 在选区输入框按 `Esc` 取消当前输入。在输入框外再按 `A`、按 `Esc` 或切换文件，都会回到浏览模式并保留草稿。换到 `review.md`，点底部的「标注 1」或按 `A`，选中“售罄后开放候补”，写下第二条意见。暂存的意见可在侧栏逐条编辑、删除，其他人、CLI 和监听者都看不到。
3. **需要整体说明时直接写普通标注。** 沿用侧栏输入框。选择「当前文件」写给整个文件，选择「全部文件」写给整个版本。比如“先解释这两处的取舍，暂时不要修改”。这条意见和局部标注同样可以独立回复、解决和重开。
4. **一起提交。** 在输入框、预览底部或打开的侧栏底部点「提交」。按钮上的数字是本次提交的总条数，包括当前版本下的全部草稿和正在写的意见。收到成功回执后才清空暂存区，提交失败则保留意见。

临时内容只留在当前页面。关闭或刷新页面会丢失尚未提交的内容。标注期间若出现第 4 版，提示有新版并保留眼前的第 3 版和输入。提交仍指向第 3 版，不跨版本拼在一起。

### 一起写入，分别处理

- **保存要么全部成功，要么全部失败。** 任一条校验失败时保留页面输入，不写入部分标注，也不通知监听者。提交结果不确定时，用相同请求重试，取回相同的标注引用，避免重复写入和重复通知。
- **按提交顺序编号。** 每份 Artifact 从 `note@1` 开始，在提交成功时依次分配编号。交付新版或分享到团队后继续递增，撤回或删除后不复用。侧栏筛选不改变编号，回复和页面结果不占号。
- **一次成功提交产生一条 `note` 输入。** 按顺序列出每条标注及其引用，无需额外通知。
- **保存后逐条处理。** 每条意见各有自己的位置、正文、回复和状态。解决 `note@5` 不影响 `note@6`，交付新版也不自动解决旧意见。提交时一起通知，日后按标注查询。历史中无需保存分组关系，也没有整组的引用或状态。

已有讨论中的回复仍直接发送。页面通过 `window.artiflux.submit` 提议的结果由用户单独确认。两者都独立于新标注的提交。同一版本、文件和 `key` 下，每位评审者各自保留最新选择。本机网页统一署名 `web`，团队按登录账号区分。

### 在侧栏跟进讨论

标注栏默认收起，数字只计未解决的标注。打开最新版可跨版本跟进，主动打开旧版只看该版的讨论，比较时看两版。讨论始终归属原版，状态和回复随时更新。先按「当前文件 / 全部文件」筛选，再在这个范围里展示。

- **未解决**全部列出，旧版意见标出来源。点选旧版待办可以对照两版。已经删除的文件仍能在「全部文件」找到。
- **已解决**在未解决的标注下方，默认展开，随侧栏连续滚动。按最后一次解决的时间倒序排列，跨版本时可以筛选原版本。每条显示原问题、位置、解决人和时间。解决时写了备注，就在问题下方展示。
- 点开一条可以阅读完整讨论、定位原文或继续追问。追问会重新打开标注，再次解决时按新的解决时间排序。单独补充的回复保留在原讨论里。定位旧版原文后可以返回刚才的版本。直接打开 `night-review/note@5` 总能进入对应讨论。

正在看的标注收到回复或被解决时，原卡片就地更新。侧栏收起时，消息图标右上角出现小感叹号，下方浮出「codex 回复了 3 条标注」。只有解决动作时显示「codex 解决了 3 条标注」。连续更新按标注合并。点提示或图标打开普通标注栏，定位到最后更新的那条标注并展开最新回复。涉及其他文件或整个版本时自动切到「全部文件」。正文和版本保持原位，点「定位原文」才跳转。提示和感叹号自动消失，无需记录已读状态或反馈批次。

## 3. 用 `watch` 接收新的用户输入

`annotate` 查询已经保存的反馈，`watch` 从监听建立时开始接收新输入。两者都接受本机已知的引用或有权限访问的完整链接。

```sh
artiflux annotate night-review                      # 跨版本未解决的意见和最新版页面结果
artiflux annotate night-review/note@5               # 这一条的完整引文、回复和状态
artiflux annotate night-review/v3                   # 第 3 版的完整讨论和页面结果
artiflux watch night-review                         # 持续监听这份 Artifact，跟随新版
artiflux watch night-review/v3 --only note          # 只听第 3 版上新提交的标注
artiflux watch night-review/note@5 --once           # 等这条讨论的下一次回复
artiflux watch night-review --only result --once --timeout 540
artiflux watch https://art.example.com/a/night-review
```

### 监听范围、内容和时长

- **范围**　`watch REF` 必须指定对象。Artifact 跨版本，`/vN` 限定版本，`/note@N` 限定一条讨论。完整链接与对应的短引用范围相同。
- **内容**　默认接收范围内所有新输入。`--only note`、`--only reply` 或 `--only result` 可只听其中一种。
- **时长**　默认持续到进程退出。`--once` 收到第一条**匹配的完整输入**后退出。`--timeout 540` 限制最长监听时间为 540 秒，超时不会产生一条反馈。等待一次和持续监听共用这一个命令。

### 三类用户输入

| 类型 | 网页上的动作 | 监听者读到什么 |
| --- | --- | --- |
| `note` | 一次标注提交成功 | 版本、作者和按提交顺序排列的标注列表。每条有独立引用、正文和定位摘要 |
| `reply` | 在已有讨论里发送回复，包括带文字的解决或重开 | 标注引用、作者、新的回复正文和当前状态。一次操作只输出一次 |
| `result` | 确认提交交互页面的选择 | 版本、作者、目标文件、`key` 和确认的 `payload` |

第一版只把评审网页上这三类输入交给 `watch`。浏览、编辑或撤回已有标注、单纯切换解决状态、取消页面提交、交付和分享均不唤起对话。CLI 写入的意见和回复仍然可查，不回送到监听者，避免几个 Agent 相互唤起。

### 一次输入长什么样

假设前两版已有 4 条标注，用户在第 3 版一起提交了前面的两条局部意见。正在运行的 `artiflux watch night-review --only note --once` 输出以下内容后退出。

```text
night-review/v3 · 2 new · web

note@5  index.html #night-seat
  > 余 8 张
  低亮度下看不清。

note@6  review.md:6
  > 售罄后开放候补
  还有票时，候补按钮为什么仍然可见？
```

`annotate NAME` 和 `watch` 共用简短的定位和引文，每处引文最多 120 个字符，意见正文保留全文。待办只附最后一条文字回复。需要精确定位和页面上下文时查 `annotate NAME/note@5 --json`。程序用 `watch --json` 可逐行读取每次提交，上例的两条意见会在同一行的列表里。诊断信息不混入标准输出。

需要核对细节时，用 `artiflux annotate night-review/note@5` 读取这条讨论的最新状态，用 `artiflux show night-review/note@5` 找回当时的原件和截图。对方可能已经改过意见或解决了问题，行动前以当前讨论为准。

### 监听何时生效

监听从 `watch` 建立连接开始，到进程退出为止。交付、打开链接、登录或恢复旧会话都不自动启动监听。多个会话可以同时监听同一份 Artifact，各自收到匹配的输入。一个会话退出，不影响其他会话。收到输入也不代表获得独占处理权。

新开的 `watch` 不补发历史。已存在的未解决标注不会立刻结束 `--once`，两次等待之间提交的意见也不会触发下一次等待。要接手旧反馈或核对中断期间的变化，用 `annotate` 主动查。既要查已有意见又要持续监听时，先建立监听，再查询，按引用和正文核对重叠内容。

## 4. 在当前会话中接收反馈

**由需要反馈的会话主动发起监听。** 用户说“等我标完再继续”时，Agent 在当前会话运行 `artiflux watch night-review --once`。用户说“看看昨天的意见”时，直接用 `artiflux annotate night-review` 查询。

**Agent 在每条接手的标注里收尾。** 即使手里只有某版链接，查待办也先用 Artifact 名称或同一站点的 Artifact 链接。问题答清楚后，回复并解决。改动先验证、交付，再在每条原讨论里写明实际版本并解决。还需决策、澄清或受阻时，在原讨论写明需要什么并保持未解决。最后在当前会话概括结果和遗留问题。

| 谁 | 负责什么 |
| --- | --- |
| Artiflux | 保存交付、独立标注和页面结果。CLI 找到这份 Artifact 的归属地，按指定范围输出新输入 |
| 会话宿主 | 管理 `watch` 进程，把标准输出中的每次提交完整地交给发起监听的对话 |
| Agent 与 Skill | 结合原对话理解意图，按需查看原件、回复、追问或修改后重新交付。标注和页面数据不扩大用户授予的权限 |

持续接收反馈时，运行 `artiflux watch night-review --json`。标准输出每行对应一次完整提交，宿主可以直接逐行读取。当前轮回答结束后能否继续接收反馈取决于宿主。用户要求停止或会话结束时，宿主停止该进程。Artiflux 不保存 Artifact 到会话的映射，不启动 Agent，也不在恢复会话时注入旧消息。

例如，前端会话运行 `watch night-review/note@5`，只等设计师对那条意见的追问。产品讨论会话运行 `watch night-review --only result`，只等用户在[夜间余票原型](../examples/night-review/index.html)中确认“清晰”或“需要提亮”。两者也可以同时监听全部反馈，各自遵循用户在该会话里给出的任务。

### Skill 按需展开

用一个 Skill 目录维护入口 `SKILL.md` 和 `references/` 下的专题文档。`artiflux skill` 输出入口，`artiflux skill read references/feedback.md` 读取反馈专题。CLI 直接读取这些文件，代码里不再维护文档字符串。

入口讲如何命名和交付、何时查询或监听、怎样根据引用继续操作。处理标注、分享和监听的细节按需读取。默认使用 CLI 文本输出，需要结构化处理时加 `--json`。

### Skill 如何指导 Agent 命名

**让没看过当前对话、也不在这个工作区的人，看到名字就能理解这份 Artifact 的用途。** Agent 结合产品、功能或研究对象取名，必要时补充方案特征。无需固定模板或统一的项目前缀。

| 交付内容 | 建议名称 | 展示标题示例 |
| --- | --- | --- |
| 订票项目里的夜间余票原型 | `rail-night-seat-availability` | 夜间余票交互原型 |
| 两种结算方案中的分步方案 | `checkout-stepper-design` | 分步结算交互方案 |
| 当前项目的协作设计 | `artiflux-local-team-design` | Artiflux 本地与团队协作设计 |

避免只取 `demo`、`dashboard` 或 `dist` 这样的泛称，也不要为避开重名拼上随机串、作者名、日期或版本号。时间本身界定报告范围时，可以用 `sales-2026-q4-report`。后续迭代沿用名字，用 `/vN` 区分版本。

## 5. 从本机交付到团队分享

### 工作区只提供默认目录

在项目里新建 Artifact 时，Skill 默认使用 `<workspace>/.artiflux/artifacts/<name>/`。工作区由 Agent 从项目上下文得知。CLI 接受任意合适的现有目录，无需 `create`、复制文件或登记工作区。反馈始终跟随被监听的 Artifact，即使文件在 `/tmp` 也一样。

| 在项目根目录做什么 | 如何首次交付 |
| --- | --- |
| 从零制作并持续修改原型 | `artiflux deliver .artiflux/artifacts/rail-night-seat-availability --name rail-night-seat-availability --title '夜间余票交互原型'` |
| 验收现有应用 | 修改源码并构建，直接 `artiflux deliver ./dist --name checkout-stepper-design` |
| 评审一组可分享的项目文档 | `artiflux deliver ./docs --name payment-rollout-plan --file plan.md`，整个目录都会交付 |
| 查看一次性分析报告 | `artiflux deliver /tmp/sales-report --name sales-2026-q4-report`，为任务选独立路径 |

`preview DIR` 无需命名，供本机查看随文件变化的工作稿。`deliver` 固定整个目录，`--file` 只选择打开的文件。目录内容和最新版相同时复用该版。每次只交付一份 Artifact 的目录，交付上层项目时仍跳过隐藏的 `.artiflux/`。个人数据目录 `~/.artiflux/`（可用 `ARTIFLUX_HOME` 指定）须与工作目录分开。

- **新建**时指定 `--name`。本机名字已被占用时另取名字。若目录已关联另一份交付，CLI 显示已有名称和归属地并停止。新任务换独立目录，避免误传到原团队。
- **日常交付**在原目录运行 `deliver DIR`。已分享的系统临时目录可能被其他任务复用，再次交付须用 `--to` 明确续接目标。
- **换目录、worktree 或开发机**时，用 `deliver 新目录 --to night-review` 续接，成功后更新本机的 `working_directory`。各开发机独立保留目录关联，监听始终跟随 Artifact。

如果临时目录消失，已交付的文件和反馈仍在。用 `artiflux show night-review` 查看版本和工作目录，用 `artiflux show night-review/v3 index.html` 找回只读原件。手写原型可从快照复制到可写目录继续，构建产物应回到源码修改并重新构建。尚未交付的改动无法从快照恢复。

### 用 `share` 邀请团队一起评审

开发者决定让设计师一起看“夜间余票”时，用 `share` 分享整份 Artifact。此后团队能看到每次新交付，开发者仍可以在本机修改和预览工作稿。未连接团队服务器时，界面不出现账号和分享入口。

```sh
artiflux login https://art.example.com
artiflux share night-review https://art.example.com        # 查看分享范围
artiflux share night-review https://art.example.com --yes  # 确认首次分享

# 根据设计师的意见修改工作稿后
artiflux deliver .artiflux/artifacts/night-review -m '提亮余票'  # 直接交付到团队
artiflux share night-review                                # 再次获取同一条团队链接
```

1. **核对范围。** 本机网页先展示产物标题、目标团队和可见范围。连接多个团队时，点击团队地址即可切换。悬停或点击「分享范围」可查看团队链接、版本数、标注数、页面结果数和历史文件清单，包括后来删掉的文件。CLI 预览直接列出这些信息。所有成员都能查看这些内容和今后的交付。未交付的工作稿和页面暂存的意见不上传。
2. **确认分享。** 移交确认执行时的全部版本和已提交的反馈，包括回复、状态、截图和页面结果。Agent 只有在用户明确要求时才执行 `share --yes`。对外开放的无登录网页不提供分享入口。
3. **取得团队链接。** 默认沿用原名，本机首页保留团队入口。在本机网页确认分享后，浏览器会在分享成功时自动复制团队链接，例如 `https://art.example.com/a/night-review`。即使从旧版本或具体文件发起，链接也指向最新版。若浏览器拒绝复制，弹窗会选中链接，方便手动复制。再次执行 `share` 只返回链接，不重传历史或生成版本。

切换时，本机已确认写入的反馈必须全部移交。停止本机写入后，旧页面的提交请求要提示用户前往团队页面。中断时保留本机数据，重试同一条分享命令即可继续。团队端在收到全部内容前提示分享尚未完成，完成后才开放评审。

### 首次分享时遇到同名 Artifact

网页默认沿用原名。核对或确认时遇到重名，弹窗会选中原名，方便直接修改。新名称可用后，点击「分享」才会移交并同步改名。

假设本机从 `./revenue-dashboard` 交付了一份商家收入看板，取名 `revenue-dashboard`。团队已经用这个名字发布了广告收入看板。预览分享时，CLI 返回 `NAME_TAKEN`，列出已有 Artifact 的标题和链接。Agent 可以选一个更具体的名字，再预览分享范围。

```sh
artiflux share revenue-dashboard https://art.example.com  # NAME_TAKEN · 广告收入看板
artiflux share revenue-dashboard https://art.example.com --as merchant-revenue-dashboard
# 用户已授权分享，按预览中的新名字移交
artiflux share revenue-dashboard https://art.example.com --as merchant-revenue-dashboard --yes

# 分享成功后，两端都使用新名字，工作目录留在原处
artiflux show merchant-revenue-dashboard/note@5
artiflux deliver ./revenue-dashboard -m '补充退款趋势'
artiflux share merchant-revenue-dashboard  # 返回已有团队链接
```

**只有首次分享可以用 `--as`。** 新名字遵循 `--name` 的规则，在本机和目标站点都须可用。预览展示拟用的新名字和团队链接。预览、失败或中断都不改变本机名称和目录关联。

**移交成功后，本机和团队统一使用新名字。** 内部 ID、已设置的标题、版本号和标注号保持不变，工作目录无需改名或重新绑定。已分享的 Artifact 不能再用 `--as` 改名。第一版不提供独立的 `rename` 命令或通用别名管理。

| 目标站点的情况 | 如何处理 |
| --- | --- |
| 内部 ID 相同 | 重试时继续未完成的移交。若团队已接收完毕但回执丢失，取回已确认的名字和链接，完成本机切换 |
| 名字相同、内部 ID 不同 | 预览时检查，写入时再次校验唯一性。即使带了 `--yes`，冲突也返回 `NAME_TAKEN`。保留两份历史，不覆盖、不合并、不自动加后缀 |

遇到重名时，Skill 指导 Agent 先看标题，必要时用 `show` 打开团队链接。**只有无法判断是否要延续同一条历史时，才请用户决定。**

- **独立分享。** Agent 根据两份方案的区别取名，用 `--as` 分享。若本机已知两份同名 Artifact，用本机这份的 ID 指定分享来源。
- **续接团队原作。** 按首次接手流程，用另一工作目录核对并整合改动，再用 `deliver DIR --to ARTIFACT/vN` 交付。本机独立历史继续保留。

### 旧链接和已经打开的页面

**分享后，本机旧链接跳到团队站点，保留版本或标注路径和查询参数。** 默认只换站点，用过 `--as` 时同时换成新名字。浏览器直接向团队服务器提交评论，无需双向同步。假设原开发机上的本机 HTTP 服务仍在运行。

| 从哪里打开 | 看到什么 |
| --- | --- |
| 本机旧链接 `/a/night-review` | HTTP 302 跳到团队同一路径，打开最新的第 4 版 |
| 本机旧链接 `/a/night-review/v3?file=index.html` | 跳到团队第 3 版的指定文件，保留路径和查询参数，包括版本对比参数 |
| 本机旧链接 `/a/night-review/note@5` | 跳到团队同一条标注，定位第 3 版的原讨论 |
| 改名分享前的本机链接 `/a/revenue-dashboard/note@5` | 跳到 `https://art.example.com/a/merchant-revenue-dashboard/note@5`，仍是商家收入看板的原讨论 |
| 团队链接 `https://art.example.com/a/night-review` | 直接访问团队服务器，无需原开发机在线 |
| 已命名的本机工作稿 `/preview/night-review` | 仍从本机目录读取，未交付的改动只有本机预览能看到 |

如需登录团队账号，登录后回到目标页面。分享前已经打开的本机评审页发现归属地变化时，按页面状态处理。

- **没有未提交内容**，直接转到团队的对应页面，保留正在看的版本。
- **有暂存标注或尚未发送的文字**，保留原页面和输入，提示“这份 Artifact 已分享到团队，当前意见尚未提交”。提供“复制意见”和“在新页面打开团队版本”。用户在团队页面重新定位、手动提交。本机不代发，暂存内容只留在原页面，关页后会丢失。

**已经启动的 `watch` 按内部 ID 跟随同一份 Artifact。** 分享成功后，同一个监听进程转到团队服务器，保留原来的范围和筛选条件。用 `--as` 改名后，原来的 `watch revenue-dashboard` 会收到带新名字的引用，如 `merchant-revenue-dashboard/note@6`。导入的旧讨论和页面结果不会再次唤起 Agent。本机服务不会因为登录过团队服务器就持续拉取反馈。

### 开发者离线时

设计师在第 3 版完成标注，团队服务器保存讨论。原会话已经退出时，没有 Agent 被启动。第二天，开发者可以用 `artiflux list` 找到本机已知的团队入口，再用 `artiflux annotate night-review` 查询未解决意见。也可以把讨论链接交给任意有权限的会话。

```sh
artiflux annotate https://art.example.com/a/night-review/note@5
artiflux show night-review/note@5
```

首次从另一台机器操作时，先登录并使用完整链接。成功访问后，本机记住名字、ID 和归属地，接下来就能用短引用。查看原件、回复或监听都无需绑定工作目录。如果只是疑问，在原讨论中回答并解决即可。

### 首次接手团队 Artifact

日常交付由 CLI 管理 `base`。首次接手时，`--to night-review` 指定要续接的 Artifact，`--to night-review/v4` 还要求第 4 版仍是最新版才可追加。完整团队链接中的 `/a/night-review` 和 `/a/night-review/v4` 分别对应这两种写法。

假设意见留在第 3 版，团队已经交付第 4 版。用户要求提亮余票，Agent 先核对原讨论，再从最新版继续修改。

```sh
artiflux show https://art.example.com/a/night-review                # 最新为 night-review/v4
artiflux show https://art.example.com/a/night-review/v4 index.html  # 取回第 4 版原件
# 把只读快照复制到 ./night-review，在可写目录里修改
artiflux deliver ./night-review --to https://art.example.com/a/night-review/v4
```

如果团队仍在第 4 版，这次修改就成为第 5 版。Agent 用 `artiflux annotate night-review/note@5 --resolve -m '已在 night-review/v5 提亮余票'` 在第 3 版的原讨论里回复并解决。下次直接运行 `artiflux deliver ./night-review`。

如果接手的是重新构建的 `dist/`，本机没有该目录的交付记录，Agent 可以先运行 `artiflux deliver ./dist --to night-review`。

- **内容与最新版相同**，复用该版并关联目录。
- **内容不同**，CLI 列出最新版和本次交付会新增、修改、删除的文件，暂不写入。Agent 在授权范围内核对差异后，用 `--to night-review/v4` 交付。已经核对过第 4 版时，可以直接用这个引用。

## 6. Local First 架构

### CLI 按每份 Artifact 选择调用路径

本机和团队复用同一套交付、版本、标注和查询逻辑。CLI 根据目录关联、名字、ID 或完整链接找到这份 Artifact 的归属地。本机操作在 CLI 进程内执行，团队操作通过 HTTPS 直达对应服务器。从 CLI 执行 `share` 也无需启动本机 HTTP 服务。

```mermaid
flowchart TB
  C[Artiflux CLI] -->|本机 · 进程内调用| L[本机应用]
  C -->|团队 · HTTPS| T[团队 HTTP 服务]
  B[浏览器] -->|本机评审与工作稿预览| W[本机 HTTP 服务]
  B -->|团队评审| T
  W --> L
  L --> D[本机 Git 和 SQLite]
  T --> A[团队应用]
  A --> R[团队 Git 和 SQLite]
```

例如同一项目里的 `benchmark` 留在本机，`night-review` 已分享。断开公司 VPN 后，前者仍能交付、查询、对比和处理标注。后者可以继续编辑并在本机预览，恢复连接后才能交付或查询团队反馈。此时新建的第三份 Artifact 仍默认在本机。

| 操作 | 本机 Artifact | 已分享的 Artifact |
| --- | --- | --- |
| `deliver DIR` | 本机应用固定版本，交付成功后尝试启动或复用网页服务 | CLI 提交目录变化，由团队服务器生成版本 |
| `preview DIR` | 本机 HTTP 服务读取工作目录 | 同样只读本机工作目录，团队服务器看不到工作稿 |
| `show night-review` | 读取本机版本和文件清单 | 取回版本信息和所需清单，在本机检查工作稿变化，无需下载历史文件 |
| `show night-review/v3 FILE` 或 `show night-review/note@5` | 从本机历史展开原件 | 按需取回指定版本的只读快照和有关截图，保留页面依赖的相对路径 |
| `diff FROM TO` | 本机计算两版差异 | 服务器计算差异，返回变化清单和对比链接 |
| `annotate`、`watch` | 直接读写本机反馈或监听本机存储，监听进程可独立于网页服务运行 | 直接向团队服务器查询、写入或监听，无需本机服务转发 |

`artiflux list` 从本机记录列出本地交付和已知的团队入口，本地结果不等待远端响应。团队的最新版本和未解决意见数以对应服务器为准，无法获取时不把未知数量显示为零。

### 分享后本机保留什么

**完整历史和反馈只由归属地维护。** 团队服务器确认接收所有版本和反馈后，本机释放这份 Artifact 的历史引用，不再维护完整副本。未分享的 Artifact 仍完整保存在本机的 Git 和 SQLite 中。

| 本机数据 | 用途与生命周期 |
| --- | --- |
| 可编辑的工作目录 | 保留在原位置，存放手写原型、文档或构建输出，未交付的改动由开发者保管 |
| 已知的 Artifact 和目录关联 | 记录当前名字、标题、稳定 ID 和服务器地址，用于解析短引用。交付成功后关联本机 `working_directory` |
| 本机旧链接 | 用过 `--as` 时，分享记录保留原名，仅供旧链接跳转。该路径仍占用本机原名，避免旧链接打开另一份 Artifact |
| 工作稿基准 `base` | CLI 在目录关联中持久记录该工作稿上次成功对齐的具体提交，各开发机独立维护 |
| 数据目录下 `cache/` 中的快照和截图 | 需要原件时才下载。按不可变内容复用，后续交付无需更新旧快照。清理后可联网重新获取 |

仅凭团队链接看讨论或启动 `watch`，无需建立工作目录或下载文件。清空缓存后，目录关联、`base`、标注引用和冲突判断都应保持不变。团队历史与反馈的恢复依赖团队服务器的备份，本机缓存不承担备份职责。

### 交付完整目录，只传变化的文件

首次 `share` 移交完整历史。之后每次 `deliver` 仍交付整个目录所代表的版本。CLI 与服务器核对文件清单，只上传新增或内容变化的文件。服务器复用相同文件，根据完整清单识别删除项。例如 `dist/` 中只有 `style.css` 改动时，无需重传旁边的 80 MB 视频。第一版以文件为单位，修改单个大文件可能需要重传整个文件。

### 交付时如何判断能否追加

多人评审不会改变交付版本。只有另一份新交付可能让工作稿落后。首次分享完成时，CLI 自动将 `base` 记为本机最后一次交付对应的团队提交。

1. **内容相同就复用。** 目录与团队最新版完全一致时直接返回该版，回执丢失后重试也不会重复创建版本。
2. **内容不同才检查版本。** 普通交付使用目录记录的 `base`。`--to night-review` 只选择目标，不能跳过检查。`--to night-review/v4` 用第 4 版作为本次交付的预期最新版。服务器在写入时核对，匹配才追加新版，旧版始终不变。
3. **成功后才更新关联。** CLI 收到新建或复用版本的回执后，记录返回的提交。失败时原目录关联和 `base` 保持不变。`show`、`diff`、`annotate`、`watch`、移动目录和清理缓存都不推进 `base`。

例如 A 基于第 3 版改颜色，B 先交付了第 4 版，新增 `product.md`。A 交付时，CLI 提示版本冲突，指出第 4 版新增了 `product.md`，并给出对比命令。即使两人改的是不同文件，或 A 已手动保留了该文件，仍须核对版本。Artiflux 不自动合并文件。

```sh
artiflux diff night-review/v3 night-review/v4
# 核对并整合第 4 版的改动，必要时从源码重新构建
artiflux deliver ./night-review --to night-review/v4
```

如果核对期间又有人交付了第 5 版，`--to night-review/v4` 不能在第 5 版之后追加。Agent 应重新核对差异，不能只把命令里的版本号换成最新值。只有改动意图不清时才询问用户，例如两人给同一个按钮指定了不同颜色。

### 本机 HTTP 服务的生命周期

本机 HTTP 服务负责浏览器评审、工作稿预览和旧链接跳转。它与会话内的 `watch` 生命周期独立。关闭浏览器或退出 Agent 后，服务仍可接收网页反馈。停止服务时，本地 CLI 仍可工作，浏览器要重新连上服务才能提交新反馈。

| 情况 | 行为 |
| --- | --- |
| 本地 `deliver` 成功或请求 `preview` | 自动启动本机服务，已有同一数据目录的实例时复用 |
| CLI 升级 | 替换旧的自动启动实例，保留用户手动启动的前台 `serve` |
| 端口被占用或沙箱禁止启动 | 本地交付保留版本并返回 `serving: false`。浏览器暂时无法评审或预览，提示调整 `ARTIFLUX_PORT` 或手动 `serve` |
| 设置了 `ARTIFLUX_HOST` 或 `ARTIFLUX_URL` | 由用户显式启动 `serve`，避免自动对外开放 |
| `artiflux stop` 或关机 | 后台服务停止。下次本地交付或预览重新启动 |

管理本机服务时，CLI 用 `/api/me` 核对数据目录、构建标识、进程号及启动方式，决定复用、替换还是报告冲突。停止和替换仅作用于确认属于当前数据目录的后台实例。日志写入数据目录的 `serve.log`。

远程开发时，本机指运行 Artiflux 的开发机。浏览器可以通过转发到另一回环端口的链接评审。端口转换由 HTTP 层处理，CLI 仍使用开发机配置的地址。在开发机上运行 `watch` 即可接收浏览器提交的反馈。

## 7. 团队身份与部署

### 谁在操作

| 来源 | 本机署名 | 团队署名 |
| --- | --- | --- |
| 网页 | `web` | 稳定账号，例如 `kyran` |
| CLI | `ARTIFLUX_AUTHOR`，默认 `cli` | 账号加工具署名，例如 `kyran/codex` |

账号在团队内唯一并写入历史。网页登录可以使用自带令牌，管理员通过 `artiflux token add NAME` 发放，也可以交给公司的登录系统。登录过期时保留当前页面和未提交的输入，重新登录后继续。

### 命令行授权

```mermaid
sequenceDiagram
  participant C as CLI
  participant S as 团队服务器
  participant B as 浏览器
  C->>S: 申请设备授权
  S-->>C: 一次性代码 BKTM-QRWX，10 分钟有效
  C->>B: 提示打开 /connect
  B->>S: 登录并核对代码
  B->>S: 确认授权
  C->>S: 轮询
  S-->>C: 这台电脑的令牌
```

- `artiflux login URL` 采用 OAuth 设备授权流程（RFC 8628）。通过 SSH 工作时，可在自己的浏览器确认开发机发起的申请。授权页提醒用户只批准自己刚发起的申请。待批准的代码仅放内存，服务重启后重新申请。
- 每台电脑独立授权，有效期 90 天。设备令牌只可用于 CLI，不能登录网页、批准其他设备或自行续期。到期后重新登录。
- 无人值守的 CI 使用管理员发放的长期令牌，通过 `artiflux login URL --token` 从标准输入读取。成员离开时，停用公司账号并用 `artiflux token remove NAME` 撤销其全部令牌。

### 服务端库

本机、直接部署的 `artiflux serve` 和团队集成使用同一套应用。团队可接入现有登录系统。通过包入口 `artiflux/server` 接入。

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
serve({ fetch: app.fetch, port: 4319, serverOptions: { requestTimeout: 0 } })
```

- `createArtiflux` 返回 `fetch(request)` 和 `close()`。部署使用独立域名，暂不支持子路径。需要隔离的团队分别使用独立的 `home` 和 `url`。
- 省略 `auth` 时使用自带令牌登录。`identify` 仅用于网页及其接口。返回空表示未登录或无权访问，账号不合规时拒绝并记录日志，抛出错误时返回 503。CLI 令牌由 Artiflux 校验。
- `/content/` 的沙箱预览靠签名地址访问，不带登录 Cookie，不调用 `identify`。部署时不要把整站置于强制 SSO 跳转之后，以免拦截预览和 CLI 请求。

### 容量与备份

沿用 Git 和 SQLite。之前用真实推送流程测得以下磁盘占用，实际大小取决于文件类型和版本间的变化量。

| 样本 | 交付总量 | 实际占用 |
| --- | --- | --- |
| 20 份网页原型，各 10 版，每版约 2.5 MB | 495 MB | 101 MB |
| 3 份视频，各 4 版，每版约 30 MB | 360 MB | 360 MB |

剩余空间不足 5 GiB 时拒绝新交付，保留标注、回复和查看能力。管理员可用 `artiflux list --size` 查看每份 Artifact 引用的 Git 对象占用，多个分支可能共享对象。结合磁盘实际剩余空间，再决定删除或扩容。系统不自动删除历史。

在保存完整历史的一端，一起备份 `history.git`、`catalog.sqlite` 及其关联文件。分享后由团队服务器备份已交付内容和反馈。开发机上的工作稿仍需单独保存。

## 8. 命令与异常处理

`ARTIFACT` 表示名字、ID 或对应的完整链接。`REF` 还可以指向固定版本或一条标注，例如 `night-review/v3` 和 `night-review/note@5`。

| 命令 | 用途 |
| --- | --- |
| `artiflux deliver DIR --name NAME [--title TITLE]` | 首次交付，主动命名。`-m` 可为本次交付补充说明 |
| `artiflux deliver DIR` | 日常交付沿用目录关联。已分享的 Artifact 直接交付到团队 |
| `artiflux deliver DIR --to ARTIFACT` | 从新目录续接已有 Artifact。首次接手团队内容时，若无基准且内容不同，先展示差异 |
| `artiflux deliver DIR --to ARTIFACT/vN` | 仅当第 N 版仍是最新版时才追加。也可使用带版本的团队链接 |
| `artiflux preview DIR` | 在本机浏览器预览工作稿，无需命名，不产生新版本 |
| `artiflux list [QUERY]` | 按名字、标题、目录或 ID 查找本机交付和已知的团队入口 |
| `artiflux serve`、`artiflux stop` | 前台运行或部署、停止本机后台实例 |
| `artiflux annotate REF`、`artiflux show REF` | 读取讨论和结果、核对原件。添加意见、回复和改状态也用 `annotate` |
| `artiflux diff FROM TO` | 在保存历史的一端比较两个固定版本 |
| `artiflux watch REF [--only TYPE] [--once] [--timeout SECONDS] [--json]` | 持续监听或一次等待，`--json` 每行输出一次完整提交 |
| `artiflux skill`、`artiflux skill read PATH` | 读取 Skill 入口与专题文档 |
| `artiflux login URL`、`artiflux login`、`artiflux logout HOST` | 授权、列出已登录的服务器、退出。退出只清除授权，保留远端引用和目录关联 |
| `artiflux share ARTIFACT [SERVER] [--as NAME] [--yes]` | 首次分享可用 `--as` 指定两端的新名字。默认预览，带 `--yes` 确认移交。已分享时返回团队链接 |
| `artiflux remove ARTIFACT` | 在归属地删除整份 Artifact，保留工作目录。团队端仅首次分享者或管理员可删除 |
| `artiflux list --size` | 在服务器上按占用列出 Artifact |

| 情况 | 用户能做什么 |
| --- | --- |
| 首次分享遇到 `NAME_TAKEN` | 核对已有 Artifact。独立分享用 `--as` 另取名字，继续团队原作则核对版本后用 `--to` |
| 首次分享中断 | 保留本机原名和数据，按原命令重试，包括已指定的 `--as`。已接收的版本和反馈不重复导入 |
| 分享时仍在本机页面写意见 | 保留原页，复制意见，在团队对应版本重新定位和提交 |
| 团队服务器不可达 | 已分享的工作稿仍可编辑和预览，联网后再交付。本机 Artifact 照常工作 |
| 同事先交付了新版 | 按提示用 `diff` 核对差异，整合后用 `--to ARTIFACT/vN` 指向核对过的版本。只读操作和原样重试不解除冲突 |
| 交付成功但回执丢失 | 用相同内容重试，内容仍与最新版一致时取回原版本号。如果同事又交付了新版，按基准冲突处理 |
| 监听中断或宿主未能投递 | 用 `annotate` 查已保存的输入，需要时重新监听。投递失败不回滚保存 |
| 设备令牌到期或被撤销 | 按提示重新运行 `artiflux login URL` |
| CLI 与服务器协议版本不一致 | 直接指出需要升级的一端，不增加兼容分支 |
| 公司登录故障 | 网页返回服务不可用，已有 CLI 令牌仍能使用 |

## 9. 验收场景

| 顺序 | 能力 | 验收场景 |
| --- | --- | --- |
| 1 | 命名与完成标注 | 首次命名后可按名字或 ID 定位。同版跨文件暂存、改写、删除，提交前其他人看不到。两条一起成功或一起失败，重试复用原编号。无人监听时仍能保存，提交后可分别回复和解决 |
| 2 | 本机 `watch` | 同时启动持续监听和 `--once`。已有标注和不匹配的输入不结束等待。两条新标注一起到达，两次独立提交分别可见。CLI 回复不触发循环 |
| 3 | Skill 与会话监听 | 根据 Skill 指引启动 `watch --json`。浏览器一次提交两条标注，会话从一行输出读到两条意见。停止后再提交只保存，重开监听不补发 |
| 4 | 本机服务生命周期 | 并发预览或交付复用同一后台实例。禁止监听端口时仍可在本机交付、列出、查看、对比、处理标注和启动监听。退出会话不影响网页 |
| 5 | 首次分享与旧链接 | 预览后名字被占用，确认时返回 `NAME_TAKEN`。用 `--as` 分享，中断时保留原名，重试不重复导入。成功后两端同名，原目录继续交付。旧链接定位原讨论并保留文件和对比参数。有暂存内容时保留原页。再次分享只取链接 |
| 6 | 跨机器协作 | 改名后原监听继续，另一台机器凭新链接独立监听。历史不重播，两个监听者都收到匹配输入。跨站点重名时能用完整链接消歧。新机器按需取回单版原件，比较版本无需拉取历史 |
| 7 | 续接交付 | 新目录内容相同则关联并复用，未知基准且内容不同则展示差异。`--to night-review/v4` 或对应链接只在第 4 版仍为最新版时追加，只传变化文件。成功后直接 `deliver DIR` |
| 8 | 本地独立性 | 清空缓存仍能定位团队、判断冲突并按需取回原件。断开团队服务器后，本地列表不等待远端，本机交付不受影响，已分享的工作稿仍可预览 |

### 如何验证

- 在项目根目录运行 `pnpm check`，检查类型、命令、原子写入、后台服务、团队移交、授权、缓存和冲突处理。测试在独立目录中创建真实的 Git 和 SQLite 存储。
- `pnpm run test:browser` 验证从圈选到完成标注、按原请求重试、设备确认、网页分享、旧链接和未提交内容保留等交互。
- 按[监听指引](../skills/artiflux/references/harness.md)验证 `--once` 收到匹配的完整提交后退出。若宿主支持跨轮监听，在当前轮结束后再从浏览器提交两条意见，确认同一会话只收到一条包含两个引用的新输入。
