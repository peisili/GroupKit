# GroupKit 接龙排车

[English](README.md)

GroupKit 将群接龙中的位置认领整理成逐车分配。网页采用 Vue 3、Vite 和 TypeScript，复用 Phase 1.1 核心解析、排车及独立校验。计算、草稿和历史均保存在本机浏览器。

```sh
npm ci
npm run dev
```

打开 Vite 提示的地址，粘贴接龙或载入匿名示例。确认解析、位置编号和冷热位后，点击「开始排车」。结果按接龙顺序显示车次颜色，并可查看逐车分配。点击不同车的同号位置可移动或交换认领，也可从待排认领补空、在空位直接输入名字、移除占位、锁定或撤销。输入的名字算作有人，接在彩色清单最后、序号顺延，同名合并为一行；重新排车会清空。独立校验通过后可导出彩色 JPG 长图，图片在页面内打开，长按即可存储或转发。26 人及以上的接龙导出为两列。

仅尾车未满时，`4车🌧️368` 表示尾车缺 3、6、8 号，`4车🌧️8` 表示缺 8 号，`4车` 表示全部排满。

命令行仍可使用 `npm run arrange -- examples/sample.txt`。参阅 [业务规则](docs/business-rules.md)、[算法](docs/algorithm.md)、[部署说明](docs/deployment.md) 和 [隐私说明](docs/privacy.md)。本项目采用 [MIT 许可证](LICENSE)。
