# Artiflux 浅色评审原型

直接打开 [light.html](./site/light.html) 即可离线试用。交付目录、页面、Markdown、源码、图片和评审意见都是示例。标注只存在于当前页面，刷新后恢复。示例引用只供体验复制操作。旧版对照保留在 [index.html](./site/index.html)。

## 建议试用路径

1. 在文件栏选择 `验收清单.md`。打开版本菜单，按住 `S` 隐藏控件投影，松开恢复。该按键只用来比较原型中的光影。
2. 切回 `index.html`。悬停在底部标注按钮上，点击进入标注模式，选中页面标题，写下意见后按回车。按 `Esc` 取消当前输入或退出标注。
3. 按 `D` 开启对比。点左右两边的版本号可以分别选版，切换文件保留这对版本。
4. 打开「本版标注」，切到「全部待处理」。点击 `route.json` 下的意见会定位到对应版本的字段。按 `N` 切换标注栏。

## 色彩与层次

主题色采用低明度砖红 `#90392D`。品牌标记、主要操作和标注态用实色，文件选中底、标注编号和菜单选项用浅色阶。标注框用稍亮的 `#B8533D`，便于在图片上辨认。示例页面保留自身配色。

文件与讨论列表用间距、文字和细线组织。白色预览面有柔和的近距阴影，浮层的阴影向外扩散。标注胶囊下缘有轻微的明暗过渡，悬停时向两侧舒展，进入标注后外侧投影带一点主题色。

![标注按钮的三种状态以及版本与视图切换](./light-controls.png)

[light.css](./light.css) 集中了这一版的圆角、投影和过渡。交互沿用 React、Base UI 和 Motion。原型与正式 Web 入口分开构建，不读写评审库。

## 本地构建

在 Artiflux 项目根目录执行以下命令。

```sh
pnpm exec tsc -p docs/design-directions/tsconfig.json
node docs/design-directions/build.mjs light
node docs/design-directions/serve.mjs
```

预览服务默认端口为 `4320`，根路径展示新版。`ARTIFLUX_HOST` 和 `ARTIFLUX_DESIGN_PORT` 可调整服务地址。直接打开 HTML 可以省去服务。

## 素材

- 夏季照片来自 [Jerry Kavan](https://unsplash.com/photos/USBmmRQNutE)，秋季照片来自 [Sarmat Batagov](https://unsplash.com/photos/FuGvsx78thA)。路线和评审数据为演示用样例。
- 西文字体使用 Geist、Geist Mono 和 Newsreader。[Geist 系列](../../src/web/ui/fonts/OFL.txt)和 [Newsreader](./assets/newsreader.LICENSE.txt) 的许可随独立 HTML 一起分发。中文沿用系统字体。

