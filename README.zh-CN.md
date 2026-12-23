# GroupKit 接龙排车

[English](README.md) · **[在线使用](https://groupkit-ep0.pages.dev/)**

把群接龙粘贴进来，自动排出谁在哪辆车、哪个位置，还缺什么，并生成可以发回群里的彩色长图。

<img src="docs/screenshot.png" alt="GroupKit 排车示例" width="480">

## 解决什么问题

拼车时，每辆车的每个位置（默认 1、2、3、5、6、7、8）各要一个人。大家在群里随手接龙，比如 `momo 2357`，有的位置人人想要，有的几乎没人要。手动排很慢，也很难说清楚是否公平。

## 功能

- 识别自由书写的接龙，看不准的行会提示确认，不会乱猜
- 在现有认领下排出最多的满车
- 带冷位的人优先，其余按接龙顺序
- 可以移动、交换、锁定和撤销，空位可直接填名字
- 导出彩色长图，人多时自动分两列
- 全部在浏览器里运行，不用注册，首次打开后可离线使用

## 接龙怎么写

| 写法 | 含义 |
| --- | --- |
| `momo 2357` 或 `momo2357` | 认领 2、3、5、7 |
| `小林2026 25` | 昵称以数字结尾时，用空格或冒号隔开 |
| `海盐芝士 23可带` | 愿意多带一个位置 |
| `海盐芝士 23可多带` | 愿意补满一辆车 |

结果 `4车🌧️368` 表示共 4 辆车，最后一辆缺 3、6、8。

## 怎么排

1. 把接龙解析成人和认领。
2. 算出最多能排几辆满车。
3. 用增广路径分配位置：想要的位置被占时，如果占位的人可以换到自己认领的另一个位置，就让两个人都排上。
4. 在不改变名额的前提下，尽量让同一个人的位置在同一辆车。
5. 由独立的校验器按规则重新检查结果。

详见[排车规则](docs/business-rules.md)和[算法说明](docs/algorithm.md)。

## 测试

单元测试覆盖解析、分配和校验，小规模情况与穷举结果对照。Playwright 在桌面 Chromium 和模拟 iPhone 的 WebKit 上跑完整流程。每次推送由 GitHub Actions 自动检查。

## 本地运行

需要 Node.js 24，或 22.12 及以上的 22 版本。

```sh
npm ci
npm run dev
```

| 命令 | 用途 |
| --- | --- |
| `npm test` | 单元测试 |
| `npm run test:e2e` | 浏览器测试，先运行 `npm run build` 和 `npx playwright install chromium webkit` |
| `npm run arrange -- examples/sample.txt` | 在命令行排车 |

使用 Vue 3、TypeScript 和 Vite。另见[部署说明](docs/deployment.md)和[隐私说明](docs/privacy.md)。

## 作者

Peisi Li · [MIT 许可证](LICENSE)
