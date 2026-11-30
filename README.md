# GameLobby · 多源小游戏大厅（Node 服务器版）

> **这是 `node-server` 分支：需要 Node.js ≥ 18 的服务器版。**
> 只想玩游戏、或想直接静态托管？请用默认分支 **[`main`](../../tree/main)** —— 纯静态、零依赖、双击 `index.html` 就能玩，还带 GitHub Pages 在线演示：<https://3shisan3.github.io/gamelobby/>
>
> 本分支多出来的是「应用商店」那套能力：安装 / 卸载游戏、本地目录源与 HTTP 清单源、ZIP 与路径导入、目录热加载、开发者中心。

一个本地运行的离线小游戏大厅：把 21 款单文件网页小游戏集中到货架上，支持分类筛选、搜索、多源下载安装、卸载与热加载；服务端零依赖，基于 Node.js ≥ 18。

![大厅货架](docs/screenshots/01-lobby.png)

| 功能 | 预览 |
| --- | --- |
| 大厅货架（21 款游戏 / 3 个源） | ![大厅货架](docs/screenshots/01-lobby.png) |
| 分类筛选（棋类） | ![分类筛选](docs/screenshots/02-category-filter.png) |
| 游戏窗口（俄罗斯方块，可全屏 / 重载） | ![游戏窗口](docs/screenshots/03-game-window.png) |
| 开发者中心（ZIP / 本地路径导入、模板包下载） | ![开发者中心](docs/screenshots/04-devkit.png) |
| 源管理（内置 / 本地目录 / HTTP 清单） | ![源管理](docs/screenshots/05-sources.png) |
| 搜索（按名称 / 标签） | ![搜索](docs/screenshots/06-search.png) |
| 广告小游戏分类（带角标，可安装） | ![广告小游戏](docs/screenshots/07-ad-games.png) |

## 功能

- **游戏货架**：卡片式列表，热门推荐、分类筛选（益智 / 棋类 / 射击 / 休闲 / 广告小游戏）、关键词搜索；游戏在 iframe 窗口中运行，支持全屏与手动重载。
- **21 款游戏**：`games/` 内置 18 款，`extra-games/` 精选源 2 款（打砖块、扫雷），`marketplace/` 第三方接入示例 1 款（闪电手）。每款游戏都是自包含的单个 `index.html`，无外部请求，断网可玩。
- **多源系统**：内置源 + 本地目录源 + HTTP 清单源；从非内置源一键安装到本机 `games/`，也可随时卸载（`localStorage` 里的最高分不会随卸载删除）。
- **热加载**：监视游戏目录，文件变动后通过 SSE 推送到页面自动刷新，无需重启服务端；开发时可在游戏窗口点「⟳ 重载」立即看到新代码。
- **开发者中心**：第三方游戏 ZIP 上传导入、本地路径批量导入、接入规范说明、可运行的模板包下载（`/api/devkit`）。发布前会自动校验 id、JSON 格式与路径。
- **零依赖**：服务端仅用 Node.js 标准库，不需 `npm install`；仓库内不含 `node_modules/`。

## 快速开始

需要 Node.js ≥ 18（无需安装任何 npm 包）。

```bash
node server.js
```

然后浏览器打开 <http://127.0.0.1:8787>。Windows 也可直接双击 `启动游戏大厅.bat`（要求系统 PATH 中有 `node`）。

环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8787` | 监听端口，例如 `set PORT=8790 && node server.js` |
| `HOST` | `127.0.0.1` | 仅本机访问 |
| `GAMELOBBY_NO_OPEN` | 空 | 设为 `1` 时不自动打开浏览器（适合无人值守 / 截图） |

自测：服务端运行时执行 `node tools/selftest.mjs`（含导入闭环）；`node tools/script-check.cjs` 检查游戏脚本。

## 21 款游戏

| 游戏 | 分类 | 一句话 | 来源 |
| --- | --- | --- | --- |
| 🔢 **2048** | 益智 | 滑动合并相同数字方块，冲击 2048，休闲益智经典之作。 | `games/` |
| 🃏 **记忆翻牌** | 益智 | 翻开卡片寻找成对 emoji，用最少步数点亮三星通关。 | `games/` |
| 🧩 **数独** | 益智 | 即时生成且唯一解的标准数独，三档难度、笔记模式、提示与计时，纯逻辑烧脑。 | `games/` |
| 🧱 **俄罗斯方块** | 益智 | 经典七种四格方块，旋转消行得分，支持暂存与幽灵投影。 | `games/` |
| 💣 **扫雷** | 益智 | 经典扫雷玩法：首次点击必安全，推理排除所有地雷，挑战最快用时！ | `extra-games/` |
| ♞ **国际象棋** | 棋类 | 标准国际象棋：易位吃过路兵升变将死逼和全判定，两层贪心AI。 | `games/` |
| ⚫ **五子棋** | 棋类 | 15路木纹棋盘五子棋，启发式评分AI攻防兼顾，五连高亮可悔棋。 | `games/` |
| ⚫ **黑白棋** | 棋类 | 经典黑白棋（奥赛罗），夹住对方棋子即翻转，以子多者胜。 | `games/` |
| 🀄 **中国象棋** | 棋类 | 完整规则中国象棋：蹩马腿塞相眼炮打隔将帅不照面，两层minimax AI。 | `games/` |
| 🦘 **蓄力跳跳** | 休闲 | 按住蓄力、松开起跳，跳向下一个平台；落在中心触发完美连击，掉落即结束。 | `games/` |
| 🍬 **消消乐** | 休闲 | 8×8 三消棋盘，25 步冲击 1000 分，连锁消除倍率叠加，死局自动洗牌。 | `games/` |
| 🐍 **贪吃蛇** | 休闲 | 控制小蛇吃食物成长加速，撞墙或撞到自己即结束。 | `games/` |
| ♠️ **纸牌接龙** | 休闲 | 经典克朗代克纸牌：红黑交替叠放、四堆基础牌收满即通关，支持撤销、提示与自动收牌。 | `games/` |
| 🔨 **欢乐打地鼠** | 休闲 | 30 秒疯狂敲地鼠，躲开炸弹，连击越快分越高！ | `games/` |
| 🎯 **打砖块** | 休闲 | 操控挡板弹击小球，击碎彩色砖块，收集道具，闯过一关又一关！ | `extra-games/` |
| ⚡ **闪电手** | 休闲 | 第三方开发者示例游戏：30 秒内点爆能量球，连击加成。 | `marketplace/` |
| 🚀 **雷霆战机** | 射击 | 竖版弹幕射击：升级火力、躲避弹雨、释放炸弹，每5波迎战BOSS冲击最高分！ | `games/` |
| 🚪 **选门大作战** | 广告小游戏 | 领小人冲门变强，Boss战弹幕对轰，广告里的玩法真的能玩！ | `games/` |
| 🔧 **修房大师** | 广告小游戏 | 三选一选对工具修好全屋破损，从毛坯房逆袭装成豪宅！ | `games/` |
| 🧷 **拉环救援** | 广告小游戏 | 点击拉环，引水导浆化石护体，助金币落进英雄怀中！ | `games/` |
| 🚗 **马路杀手** | 广告小游戏 | 按住小车冲过史上最堵车流，收金币、闯12关，撞车即死！ | `games/` |

## 目录结构

```
gamelobby/
├── server.js               # 服务端（零依赖，Node ≥ 18）
├── 启动游戏大厅.bat         # Windows 一键启动（需系统已装 Node）
├── lib/zip.js              # 零依赖 ZIP 读写
├── public/                 # 大厅前端：index.html / style.css / app.js
├── games/                  # 已安装的游戏（内置源，18 款）
├── extra-games/            # 精选离线源（打砖块、扫雷，可安装）
├── marketplace/            # 开发者市集源（第三方示例：闪电手）
├── devkit/                 # 开发模板：template/ + 开发指南.txt
├── docs/                   # 文档与截图
│   ├── 如何写一个小游戏.md
│   └── screenshots/        # 功能截图
├── data/                   # 运行时生成，首次启动自动创建（已 gitignore）
└── tools/                  # 自测与脚本检查
```

每款游戏是一个文件夹：`<id>/index.html` + `<id>/game.json`。

## 如何新增一款游戏

1. 复制 `devkit/template/` 到 `games/<你的游戏id>/`（模板包也可在「开发者中心」点「下载模板包」获取）；
2. 改写 `index.html`（单文件、CSS/JS 内联、无外链）与 `game.json`（字段格式见下）；
3. 刷新大厅页面：目录热加载会自动出现新卡片，点「▶ 开始游戏」试玩；改代码后在游戏窗口点「⟳ 重载」。

`game.json` 字段：

```json
{
  "id": "tetris",
  "name": "俄罗斯方块",
  "category": "益智",
  "tags": ["经典", "方块"],
  "desc": "经典俄罗斯方块，消行升级加速。",
  "version": "1.0.0",
  "author": "GameLobby",
  "emoji": "🧱",
  "color": ["#6366f1", "#a855f7"]
}
```

`id` 需与文件夹名一致；`color` 是卡片封面渐变色，`emoji` 是封面图标，`desc` 建议不超过 50 字。

完整规范见 [docs/如何写一个小游戏.md](docs/如何写一个小游戏.md)。发布给别人的四种方式：ZIP 上传导入、本地路径导入、投放到任意源目录、HTTP 清单源。

## 多源说明

- **本地内置源**：`games/`，默认已安装，无需配置。
- **本地目录源**：在「源管理」里指向任意文件夹（如 U 盘、`./mygames`），其中每个含 `index.html` 的子文件夹都被识别成游戏，安装时复制到本机 `games/`。
- **HTTP 清单源**：指向一个返回 JSON 清单的 URL，安装时按清单逐文件下载。清单示例：

```json
{
  "name": "我的游戏源",
  "games": [
    {
      "id": "breakout",
      "meta": { "name": "打砖块", "category": "休闲", "emoji": "🎯", "color": ["#0ea5e9", "#6366f1"] },
      "files": [
        { "path": "index.html", "url": "https://example.com/games/breakout/index.html" },
        { "path": "game.json",  "url": "https://example.com/games/breakout/game.json" }
      ]
    }
  ]
}
```

清单缓存 60 秒；内置源不可删除，其余源可在界面中增删。

## REST API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| GET | `/api/games` | 聚合所有源的游戏列表（含安装状态与 `catalogVersion`） |
| GET | `/api/sources` | 源列表及状态 |
| POST | `/api/sources` | 添加源 `{name, type: "local-dir"\|"http", path\|url}` |
| DELETE | `/api/sources/:id` | 删除源（内置源不可删） |
| POST | `/api/games/:id/install` | 安装 `{sourceId}` |
| POST | `/api/games/:id/uninstall` | 卸载 |
| GET | `/api/events` | SSE：目录 / 数据变动推送 `{type:"catalog",version,reason}` |
| POST | `/api/import?name=x.zip&force=0\|1` | ZIP 上传导入（请求体为 zip 原始字节） |
| POST | `/api/import/path` | 本地路径导入 `{path, force}`（含子文件夹时批量） |
| GET | `/api/devkit` | 下载开发模板包 zip |

## 分支说明

| 分支 | 内容 | 依赖 |
| --- | --- | --- |
| [`main`](../../tree/main)（默认） | 纯静态大厅：单文件 `index.html` + 21 款游戏，搜索/分类/收藏/最近玩过，GitHub Pages 在线演示 | 无 |
| `node-server`（当前） | 完整服务器版：安装/卸载、多源、导入、热加载、开发者中心 | Node.js ≥ 18 |

## 免费与付费

**本项目 MIT 全开源，大厅代码与 21 款游戏永久免费**，可自由使用、修改、分发，甚至商用（保留版权声明即可）。

付费的只有「省事」的成品，**不卖游戏、不卖解锁码**：

| 成品 | 价格 | 说明 |
| --- | --- | --- |
| 离线游戏盒（单文件 exe） | ¥14.9 | 大厅 + 21 款游戏打包成一个免安装 exe，双击即玩，断网可用 |
| 源码 + 造游脚手架 | ¥49.9 | 源码整理版 + 新增游戏脚手架与说明 |

👉 <https://sszc.space/buy/> ｜ 也欢迎[自愿赞助（爱发电）](https://ifdian.net/a/3shisan3)，纯鼓励，不解锁任何东西。

## License

MIT License，详见 [LICENSE](LICENSE)。允许使用、复制、修改、合并、发布、分发、再许可和 / 或销售本软件，但须保留版权与许可声明；软件按「原样」提供，不作任何担保。`games/` 与 `extra-games/` 中的游戏作者字段为 `GameLobby`，`marketplace/lightning-hand` 为第三方接入示例。
