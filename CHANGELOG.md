# Changelog

## Unreleased

### Phase 2.2

- 带位者统一分轮，每轮按贡献总数、实际原始冷位数和接龙顺序逐人分配，每人最多新增一席。带6优先按计划车数和独立库存分三档，次一级冷位按认领份数计贡献。
- 保留整组换位、阶段 5 提前结束和搜索统计。独立校验按轮次与贡献检查可行让位，补充小规模穷举及优先顺序回归测试。
- 排车诊断改为校验结果和固定规则说明，分配明细与搜索统计不再展示或保存到浏览器历史。

### 其他更新

- 导出改为 JPG，生成后在页面内预览，长按图片即可存储或转发。
- 26 人及以上的接龙导出为左右两列，按接龙顺序先排左列再排右列；超长清单自动降低分辨率以适应 iPhone 画布上限。
- 移除「分享结果」区及复制排车结果、复制群公告功能。
- 逐车分配的空位可以直接输入名字：计入满车和尾车缺位，接在彩色清单末尾、序号顺延，同名合并；可撤销，重新排车时清空。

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
