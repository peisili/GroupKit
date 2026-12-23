# Privacy / 隐私说明

GroupKit processes chain text in the current browser. It saves the current draft, settings, assignments and up to 20 recent records in localStorage. GroupKit has no account. The service worker caches static app files. The hosting provider receives ordinary web requests when serving those files.

Two kinds of usage data are collected. Cloudflare Web Analytics counts page visits. After a successful arrangement, the page also sends four numbers to GroupKit's own database: people, claims, cars and full cars, stored with the time. Names, chain text and exported images are never sent. A chain counts once per browser, and the built-in example is not counted. Open the site with `?stats=off` to keep a browser out of the arrangement counts, or `?stats=on` to include it again.

Use the delete button to remove a history entry or clear site data in browser settings to remove all stored drafts, history and cached files. Clearing the input only clears the current draft. Exported images are saved or shared by the device and contain participant names. Review them before sharing. Keep real chains out of repository files, issues and test artifacts.

接龙解析、排车、校验和图片生成都在当前浏览器执行。草稿、设置、分配结果和最近 20 条记录通过 localStorage 保存。网页无需账号。Service Worker 缓存应用静态文件，托管平台提供文件时会收到常规网页访问请求。

网站收集两类使用数据。Cloudflare Web Analytics 统计访问量。排车成功后，网页还会把四个数字连同时间存入 GroupKit 自己的数据库：人数、认领数、车数和满车数。昵称、接龙内容和导出的图片都不会上传。同一份接龙在同一个浏览器只计一次，内置示例不计入。用 `?stats=off` 打开网站，此浏览器就不再计入排车次数，用 `?stats=on` 恢复。

可以逐条删除本地历史，也可以通过浏览器设置清除站点数据，移除草稿、历史和缓存。清空接龙输入只会清空当前草稿。导出的图片由设备保存或分享，包含参与者昵称，分享前请检查。公开仓库、议题和测试产物仅使用匿名数据。
