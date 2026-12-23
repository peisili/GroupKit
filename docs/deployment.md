# Deployment / 发布说明

## Local verification / 本地验证

```sh
npm ci
npm run typecheck
npm test
npm run build
npx playwright install chromium webkit
npm run test:e2e
npm run preview
```

Use Node.js 24. Playwright serves the production build and tests Chromium desktop and emulated iPhone WebKit. On an iPhone, open the HTTPS site in Safari and choose Share → Add to Home Screen. Complete the first visit online to cache the app.

使用 Node.js 24。Playwright 使用生产构建，验证桌面 Chromium 和 iPhone 模拟 WebKit。iPhone 真机使用 Safari 打开 HTTPS 页面，通过分享菜单添加到主屏幕。首次访问需联网以缓存应用。

## Cloudflare Pages

The site is a static build in `dist/`, plus one function in `functions/api/arrange.ts` that stores arrangement counts in the D1 database `groupkit-stats` through the `DB` binding in `wrangler.jsonc`. It uses no secrets. It is uploaded to the Cloudflare Pages project `groupkit` (production branch `main`) with Wrangler direct upload. Production URL: https://groupkit-ep0.pages.dev/ . Pushing to GitHub runs the checks in GitHub Actions but does not deploy the site.

网站是 `dist/` 中的静态构建，另有一个函数 `functions/api/arrange.ts`，通过 `wrangler.jsonc` 中的 `DB` 绑定把排车次数存入 D1 数据库 `groupkit-stats`，不需要密钥。通过 Wrangler 直接上传到 Cloudflare Pages 项目 `groupkit`（正式分支 `main`），正式地址 https://groupkit-ep0.pages.dev/ 。推送到 GitHub 只会运行 GitHub Actions 检查，不会更新网站。

First deployment only / 仅首次部署：

```powershell
npx.cmd --yes wrangler pages project create groupkit --production-branch main
```

Every deployment / 每次部署（在项目根目录的 PowerShell 中运行）：

```powershell
.\scripts\deploy-cloudflare.ps1
```

The script runs `npm run build`, confirms `dist\index.html` exists, then runs `wrangler pages deploy dist --project-name groupkit --branch main`. It stops without uploading if the build fails.

脚本先运行 `npm run build`，确认 `dist\index.html` 存在，再上传 `dist`。构建失败时不会上传。

If Wrangler reports that you are not logged in, or asks for `CLOUDFLARE_API_TOKEN`, run `npx.cmd --yes wrangler login` and choose **Allow** in the browser with the Cloudflare account that owns the project. If PowerShell blocks the script, run `powershell -ExecutionPolicy Bypass -File .\scripts\deploy-cloudflare.ps1`.

Wrangler 提示未登录或要求 `CLOUDFLARE_API_TOKEN` 时，先运行 `npx.cmd --yes wrangler login`，在浏览器中用管理该项目的 Cloudflare 账号点 **Allow**。PowerShell 禁止运行脚本时，改用 `powershell -ExecutionPolicy Bypass -File .\scripts\deploy-cloudflare.ps1`。

If Wrangler cannot reach Cloudflare, turn on the system proxy in your proxy app and run the script again. The deploy and stats scripts pass the Windows system proxy to Wrangler, unless `HTTPS_PROXY` is already set.

Wrangler 提示连不上 Cloudflare 时，在代理软件里打开系统代理后重新运行。部署和统计脚本会把 Windows 系统代理传给 Wrangler，已设置 `HTTPS_PROXY` 时沿用原设置。

After `Deployment complete!`, check on an iPhone: the page loads, the anonymized example in `examples/roster-4.txt` arranges correctly, JPG export works, and the installed home-screen app reloads offline.

看到 `Deployment complete!` 后在 iPhone 上检查：页面能打开，`examples/roster-4.txt` 的匿名示例排车正确，JPG 导出可用，添加到主屏幕后可离线重新打开。

## Usage counts / 使用统计

Set up once / 只需设置一次：

```powershell
npx.cmd --yes wrangler d1 create groupkit-stats --location apac --binding DB --update-config
npx.cmd --yes wrangler d1 execute groupkit-stats --remote --file db/schema.sql
```

The first command adds the database to `wrangler.jsonc`. Page visits come from Cloudflare Web Analytics, enabled under **Metrics** in the Pages project. View arrangement counts, by day in UTC+8, with:

第一条命令会把数据库写入 `wrangler.jsonc`。访问量来自 Cloudflare Web Analytics，在 Pages 项目的 **Metrics** 中启用。查看排车次数（按北京时间分日）：

```powershell
.\scripts\stats.ps1
```

## Before publishing changes / 公开前检查

Do not commit real nicknames or signup content. Design references and comparison screenshots under `docs/design/` and scratch screenshots in the project root are ignored by Git.

不要提交真实昵称或接龙内容。`docs/design/` 下的参考图、对比截图，以及根目录的临时截图都已被 Git 忽略。

## License / 许可证

Code, tests and documentation are released under the MIT License. See [LICENSE](../LICENSE).

代码、测试和文档采用 MIT 许可证，见 [LICENSE](../LICENSE)。
