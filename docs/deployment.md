# Phase 2 deployment / 发布说明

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

## After owner approval / 获得项目所有者批准后

1. Review tracked files and history for real nicknames, chain content and secrets. Confirm repository visibility and the license. Add the GitHub remote and push the approved production branch.
2. Verify GitHub Actions passes type checking, core tests, production build and browser tests. [GitHub Actions documentation](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs)
3. In Cloudflare, open Workers & Pages, create a Pages project using Git integration, then select the approved GitHub repository and production branch. Set the repository root, build command `npm run build`, output directory `dist`, and environment variable `NODE_VERSION=24`. No application secrets or bindings are required. [Cloudflare Pages build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/)
4. Verify the production HTTPS URL and check installation, offline reload, copy and PNG export on an iPhone.

公开前检查文件和 Git 历史中是否含真实昵称、接龙或密钥，确认仓库可见性和许可证。GitHub CI 通过后，在 Cloudflare Pages 连接已批准的分支，按上面的参数构建，并在 iPhone 真机验证。仓库中的 Wrangler 配置声明静态输出目录，Git 集成的构建命令在 Cloudflare 控制台设置。

## License proposal / 许可证建议

MIT is proposed for code, tests and documentation. Before publication, confirm the copyright holder and add the full license text. These materials currently carry no project-specific open-source license grant. [MIT license text](https://opensource.org/license/mit)

建议代码、测试和文档使用 MIT 许可证。公开前由权利人确认归属并加入完整许可证正文。
