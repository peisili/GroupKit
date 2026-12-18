# Changelog

## Unreleased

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
