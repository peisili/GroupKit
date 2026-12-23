# Changelog

## Unreleased

- 指定车数少于本来能开的车数时，冷热位按本来的车数判断，带冷位的人仍有优先。
- 新增「可多带」：由一位标注者补齐最后一辆车的全部空位，补不满就不补，先用「可带」。
- 彩色清单可切换「按状态」（已排上、尾车）和「按车次」配色，默认按状态，导出图与所选一致。
- 简化接龙原文的填写提示；「排车规则说明」从「排车诊断」中分开，单独展开。
- 车次颜色从 8 种增加到 16 种，并拉开相近颜色的差别。
- 修复手动标为均衡的位置被当作冷位贡献，导致校验冲突的问题。
- 移除带6优先和额外 6 号。6 号与其他位置规则相同。带6优先下保存的旧结果保留接龙原文，需重新排车。
- 排车改为逐位置精确分配，不再依赖有上限的回溯搜索，移除「搜索已达到上限」提示。
- 修复手动标注冷位后，没分到冷位的人被连带取消热位的问题。
- 修复「可带」提前占用热位，导致分轮和接龙顺序冲突的问题。
- 全部满车时与有尾车时使用同一套分配逻辑。
- 满车优先分配，所有尾车沿用满车贡献顺序和轮次，只补剩余认领。
- 独立校验器检查满车和尾车之间可交换的同号优先级倒置。更新排车规则说明和匿名接龙回归测试。

### Phase 2.2

- 同车改为分轮和接龙顺序之后的优化目标。取消「可拆」区别，仍兼容旧标注。可带补位仍需同车原始认领。
- 修复跨车让位受阻导致的轮次分配错误及校验漏报。加入 22 人接龙回归测试，允许多席同时换位减少拆分。
- 昵称与认领可直接相连。末尾连续数字逐位校验，含无效编号时保留原文待确认。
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
