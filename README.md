# IP114 · IP 纯净度查询

IP114 是一个 IP 工具站，输入 IP 地址或域名，即可查询纯净度评分、所属主机商、ASN 与归属地，并提供一组常用的网络检测工具。

- 线上地址：https://ip114.tool.xuwbk.net
- 备用地址：https://ip114.netlify.app
- GitHub 仓库：https://github.com/xuwbk/IP114

## 功能

- **IP / 域名查询**：纯净度评分、归属地、运营商、ASN、经纬度、时区；留空可查本机出口 IP
- **六来源 IP 对比**：从多个独立来源询问当前 IP，对比不同连接路径显示的地址是否一致
- **批量查询**：每行一个 IP，最多 10 个，逐个查询并对比
- **查询历史**：浏览器本地保存最近查询记录，可点选重查或清空
- **WebRTC 泄漏检测**：检测浏览器 WebRTC 暴露的 IP，挂代理时可看真实 IP 是否泄漏
- **子网计算器**：输入 CIDR，计算网络地址、广播地址、掩码、可用主机范围与主机数
- **IPv4 / IPv6 双栈检测**：分别经 IPv4 / IPv6 端点检测出口地址，判断双栈支持情况
- **DNS 泄漏检测**：触发唯一子域名解析，查看实际为你解析的 DNS 服务器
- **网速测试**：经 Cloudflare 测速节点测下载 / 上传速度与延迟（会消耗一定流量）
- **网站连通性检测**：浏览器侧逐个请求常用网站并计时，反映当前网络的实际可达情况
- **Ping 延迟检测**：对目标域名连续请求 5 次计时（浏览器 HTTPS 延迟，非 ICMP Ping）
- **DNS 记录查询**：经 Cloudflare DoH 查询域名的 A / AAAA / MX / TXT / NS 等记录

> 说明：纯净度评分为启发式估算，仅供参考，不等同于权威风控数据；Ping 为 HTTPS 计时近似，包含 TLS 握手时间。

## 技术栈

- [Next.js](https://nextjs.org/)（App Router）+ React + TypeScript
- Tailwind CSS
- 部署：Netlify（连接 GitHub 仓库，推送自动部署）

## 本地运行

需要 Node.js 24 或更高版本。

```powershell
cd "E:\软件工具\ai-website-cloner-template"
npm.cmd install --registry=https://registry.npmmirror.com
npx.cmd next dev --webpack
```

浏览器打开 http://localhost:3000 即可。

> 注意：项目路径含中文时，Turbopack 原生绑定可能加载失败，请用上面的 `--webpack` 模式启动，不要用 `npm run dev`。PowerShell 执行策略禁止运行脚本时，npm / npx 需带 `.cmd` 后缀。

常用命令：

| 命令 | 说明 |
| --- | --- |
| `npx.cmd next dev --webpack` | 本地开发 |
| `npm.cmd run build` | 生产构建 |
| `npm.cmd run check` | lint + 类型检查 + 构建 |

## 部署

本站部署在 Netlify，连接 GitHub 仓库 `xuwbk/IP114` 的 `main` 分支：

- Build command：`next build`
- Publish directory：`.next`
- 推送到 `main` 后 Netlify 自动重新构建部署，几分钟后线上更新

日常修改流程：

```powershell
git add .
git commit -m "修改说明"
git push
```

## 域名

- 主域名：`ip114.tool.xuwbk.net`（Netlify Primary domain）
- DNS 在 Cloudflare：CNAME 记录 `ip114.tool` → `ip114.netlify.app`，代理状态为「仅 DNS」（灰云，不开橙云代理，避免与 Netlify 证书冲突）
- HTTPS 证书由 Netlify 自动签发

## 贡献与安全

- 参与贡献请看 [CONTRIBUTING.md](CONTRIBUTING.md)
- 安全问题请看 [SECURITY.md](SECURITY.md)

## 许可证

[MIT](LICENSE) © 2026 xuwbk
