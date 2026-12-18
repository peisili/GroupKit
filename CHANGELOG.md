# Changelog

## Unreleased

- 导出改为 JPG，生成后在页面内预览，可长按存储或转发，支持系统分享和下载。
- 26 人及以上的接龙导出为左右两列，按接龙顺序先排左列再排右列；超长清单自动降低分辨率以适应 iPhone 画布上限。
- 移除「分享结果」区及复制排车结果、复制群公告功能。

- Classify positions against planned total cars, including a tail, and treat exactly sufficient supply as cold.
- Use the same objective comparison for bounded main search and independently validated local improvements.
- Expose alternative soft-priority orders and local search diagnostics for acceptance runs.

- Added the dependency-free TypeScript allocation engine with dynamic demand, configurable bundle rules, and anchored carries.
- Added conservative chain parsing, independent allocation validation, and a local JSON runner.
- Added fixture-based tests and a small exhaustive reference for full-car counts.

## Phase 2

- 新增浏览器本地排车工作台、彩色分配、PNG 导出、历史和 PWA。
- 尾车简写改为列出具体缺位编号。
- 增加桌面和 iPhone 模拟端测试，以及 GitHub CI 和 Cloudflare Pages 配置。
