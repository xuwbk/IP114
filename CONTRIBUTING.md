# 贡献指南

感谢你愿意为 IP114 出力。本项目是一个 IP 纯净度查询工具站（https://ip114.tool.xuwbk.net），仓库地址：https://github.com/xuwbk/IP114 。

## 开始之前

- 先搜索已有 Issue，确认你的问题或想法还没有被提出
- Bug 报告请附上复现步骤、浏览器版本和截图（如有）
- 功能建议请说明使用场景，以及你期望的效果

## 本地开发

需要 Node.js 24 或更高版本。

```powershell
git clone https://github.com/xuwbk/IP114.git
cd IP114
npm.cmd install --registry=https://registry.npmmirror.com
npx.cmd next dev --webpack
```

浏览器打开 http://localhost:3000 。

> 项目路径含中文时请用 `--webpack` 模式启动（Turbopack 原生绑定可能加载失败）；PowerShell 下 npm / npx 需带 `.cmd` 后缀。macOS / Linux 下把 `npm.cmd` 换成 `npm`、`npx.cmd` 换成 `npx` 即可。

## 提交代码

1. Fork 本仓库，从 `main` 切出你的分支，分支名建议 `feat/功能名` 或 `fix/问题名`
2. 修改代码，保持改动范围尽量小，一次 PR 只做一件事
3. 提交前本地跑通检查：

   ```powershell
   npm.cmd run check
   ```

4. 提交信息写清做了什么，例如 `fix: 修复批量查询超过 10 个时的提示`、`feat: 新增 DNS 记录类型 CAA`
5. 发起 Pull Request，说明改动内容、原因和验证方式

## 代码约定

- 使用 TypeScript，组件放在 `src/components/`，页面放在 `src/app/`
- 界面文案以简体中文为主
- 不要提交 `node_modules`、`.next`、本地环境文件和任何密钥 / Token
- 新增外部 API 调用时，说明接口来源、免费限额和失败时的降级处理
- 涉及用户 IP、查询历史等数据时，优先在浏览器本地处理，不上传服务器

## 部署说明

合并到 `main` 后，Netlify 会自动构建并部署到 https://ip114.tool.xuwbk.net ，无需手动发布。请勿在 PR 中修改域名与 DNS 相关配置。

## 行为准则

友善、就事论事。讨论问题时对事不对人，维护者有权关闭与项目无关或不友善的 Issue / PR。
