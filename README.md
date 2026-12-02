# SkyNade Lab · Apex 手柄训练版

在浏览器中练习 Apex 高抛雷。此 fork 基于 [Ultraeline/skynade-lab](https://github.com/Ultraeline/skynade-lab)，支持 Steam Input 的虚拟手柄、按点位查看每一投，以及跨地图随机练习。[原作者的在线版](https://ultraeline.github.io/skynade-lab/) 使用上游代码。

## 运行本版

**[在线打开手柄训练版](https://zonda-xu.github.io/skynade-lab-apex/)**

- 在 [Actions 构建记录](https://github.com/zonda-xu/skynade-lab-apex/actions/workflows/static.yml) 选择成功的构建，下载 **SkyNade-Lab-offline**，解压后用桌面 Chrome 或 Edge 打开 `index.html`。
- 从 **Code → Download ZIP** 下载源码也可离线构建。在解压后的仓库根目录运行 `python tools/build.py`（macOS/Linux 可用 `python3`），打开生成的 `dist/index.html`。构建只用 Python 3 标准库。地图和素材已随仓库提供。

## Steam Input 与陀螺仪

将用于训练的浏览器添加为 Steam 非 Steam 游戏，通过 Steam 启动，并为这个快捷方式应用训练用的手柄布局。进入网页，按一下手柄按钮，在 **设置 → 手柄与 Steam Input → 输入设备** 确认设备。浏览器同时列出实体手柄和虚拟手柄时，选中 Steam 输出所对应的设备。

| Steam 的陀螺仪输出 | 网页接收和校准 |
| --- | --- |
| 右摇杆 | 使用标准手柄右轴。可调右摇杆死区、曲线指数、水平与垂直满推转速。保持 Steam 配置固定，在游戏和网页对比半推及满推时相同角度的转身用时。 |
| 鼠标 | 点击“开始训练”让浏览器锁定鼠标，使用网页的鼠标灵敏度。手柄移动和扳机可以同时使用。 |

默认左摇杆移动、右摇杆转向，RT/R2 按住瞄准、松开投出。A/× 跳跃、B/○ 蹲下、RB/R1 标点、按下左摇杆疾跑，方向键左重试、方向键右换点，菜单键开始或暂停。每个动作在 Steam 布局里选一种输出，避免同一按键同时发送手柄与键鼠动作。

## 点位复盘与换图

投出即在当前浏览器建立记录，结算后补入当次伤害、远近及左右偏差和掩体遮挡。打开 **训练记录 → 复盘点位** 可查看首投命中率、全部已结算投掷的命中率、常见失手方向，以及按时间排列的逐投明细。首投按每次重试或开始新一轮后的第一投计算；飞行中换点会保留为“未结算”，排除在命中率分母之外。旧版的击倒回合摘要仍可在同一浏览器存储位置查看。

开启“跨地图随机”，大厅换点、局内换点和结算后的下一场景共用三图轮换。关闭时只在当前地图换点。

## 开发

`src/` 保存本版可编辑的页面、输入、回合和复盘模块。构建脚本从 `vendor/upstream-e5dbb6a.html.gz` 读取该上游版本的其余模块及内嵌资源，并组装离线单页。运行 `node --test tests/*.test.cjs` 测试输入和投掷记录逻辑（Node.js 22）。
