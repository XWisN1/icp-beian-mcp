# icp-beian-mcp

![icp-beian-mcp preview](docs/preview.svg)

[![M8ven Score](https://m8ven.ai/badge/mcp/xwisn1-icp-beian-mcp-vmdepw?v=f4f4b5e0f3e42ad65e574945cd3962a6&variant=verified)](https://m8ven.ai/mcp/xwisn1-icp-beian-mcp-vmdepw?s=readme)

M8ven Verified Publisher · Live Monitored via the read-only M8ven GitHub App.

查询中国工信部 ICP/IP/域名信息备案管理系统公开数据的 MCP（stdio）服务与 CLI。输入域名、单位名称或备案号，返回备案号、主办单位、单位性质、审核日期、网站域名等；可选详情和同一备案主体名下的其他备案。

> 本项目来自一次真实的浏览器抓包实践。开发过程记录在博客：
> [从浏览器抓包到 MCP 服务：icp-beian-mcp 开发记](https://XWisN1.github.io/2026/12/04/icp-beian-mcp/)

## 验证结果

```text
查询：baidu.com（网站）
共 1 条备案记录，本页 1 条。

1. baidu.com — 京ICP证030173号-1
   主办单位：北京百度网讯科技有限公司（企业）
   主体备案号：京ICP证030173号
   审核日期：2019-05-16
   该主体名下共 312 条备案，如：aipage.com、smartapps.cn、huoyanyunying.com…
```

## 功能

- 按 **域名 / 单位名称 / 备案号** 查询；
- 返回服务备案号、主体备案号、主办单位、单位性质、审核日期、域名等公开字段；
- `include_details` 获取详情接口数据（含真实 `serviceId`）；
- `include_related` 列出同一主体名下的其他备案；
- 支持网站 / APP / 小程序 / 快应用四种服务类型；
- 支持分页；
- 显式声明 MCP 工具注解（`readOnlyHint` / `destructiveHint` / `idempotentHint` / `openWorldHint`），适配 MCP 目录和宿主的权限提示；
- MCP stdio 服务 + 命令行两种用法。

## 要求

- Node.js >= 20（开发环境 Node 26）；
- 能访问 `hlwicpfwc.miit.gov.cn`；
- 无需浏览器，验证码在本地自动求解。

## 安装

```bash
git clone https://github.com/XWisN1/icp-beian-mcp.git
cd icp-beian-mcp
npm install
```

## CLI 使用

```bash
# 基本查询（输出 JSON）
node cli.mjs baidu.com

# 中文摘要 + 详情 + 同主体其他备案
node cli.mjs baidu.com --details --related --max-related 5 --text

# 按单位名称、备案号查询
node cli.mjs 北京百度网讯科技有限公司 --page-size 20 --text
node cli.mjs 京ICP证030173号 --text

# 服务类型：1=网站（默认）6=APP 7=小程序 8=快应用
node cli.mjs baidu.com --service-type 6 --text
```

常用参数：

| 参数 | 说明 |
| --- | --- |
| `--service-type 1\|6\|7\|8` | 服务类型 |
| `--page N` / `--page-size N` | 分页 |
| `--details` | 补充详情 |
| `--related` / `--max-related N` | 同主体其他备案 |
| `--text` | 输出中文摘要 |
| `--verbose` | 打印认证/验证码日志 |

运行 `node cli.mjs --help` 查看全部参数。

## 作为 MCP 服务使用

启动方式：

```bash
node server.mjs
```

它是 **stdio MCP 服务**，由 MCP 客户端拉起，不要在普通终端里等待输出。

通用 MCP 客户端配置（Claude Desktop / Cursor 等）：

```json
{
  "mcpServers": {
    "icp": {
      "command": "node",
      "args": ["/absolute/path/to/icp-beian-mcp/server.mjs"],
      "cwd": "/absolute/path/to/icp-beian-mcp"
    }
  }
}
```

### 工具：`query_icp`

| 参数 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `query` | string | 必填 | 域名 / 单位名称 / 备案号；`https://`、`www.`、路径会自动规范化 |
| `service_type` | 1\|6\|7\|8 | 1 | 1=网站、6=APP、7=小程序、8=快应用 |
| `page` | int | 1 | 页码 |
| `page_size` | int | 10 | 每页条数（1–100） |
| `include_details` | bool | false | 调用详情接口 |
| `include_related` | bool | false | 查询同一主体名下的其他备案 |
| `max_related` | int | 20 | 关联备案上限（1–100） |

调用示例：

```json
{
  "query": "baidu.com",
  "include_details": true,
  "include_related": true,
  "max_related": 5
}
```

### 在 DeepSeek Harness（DSH）中挂载

使用配置型 bundle，把 `serverName` 设为 `icp`，工具就会以 `mcp__icp__query_icp` 出现在 agent 工具列表中：

```yaml
- insert:
    - id: icp-beian-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: icp
        transport: stdio
        command: /absolute/path/to/node
        args:
          - /absolute/path/to/icp-beian-mcp/server.mjs
        cwd: /absolute/path/to/icp-beian-mcp
        failOnStartupError: true
```

## 工作原理

站点是 Vue SPA，查询实际走 `https://hlwicpfwc.miit.gov.cn/icpproject_query/api/*`。主站有加速乐 WAF，但该 API 域可以直接访问，因此服务不需要浏览器。

1. `POST /api/auth`：`authKey = MD5("testtest" + timeStamp)`（站点 JS 中 `authAcount/authSecret` 都是 `test`），返回 5 分钟有效的 token；
2. `POST /api/image/getCheckImagePoint`：返回 500×190 背景图、70×70 拼图块、`uuid` 和缺口纵向偏移 `height`；
3. 本地解码 PNG：缺口是颜色均匀的矩形，按 RGB 方差扫描 `height` 行上的所有 x，取最平窗口并细化边界，提交 `POST /api/image/checkImage {key, value}` 换取 `sign`；
4. `POST /api/icpAbbreviateInfo/queryByCondition`：带 `token`、`uuid`、`sign` 请求头查询；响应头 `rci` 用于详情；
5. `POST /api/icpAbbreviateInfo/queryDetailByServiceIdAndDomainId`：带 `rci` 获取详情；
6. 关联备案复用本次 `sign`，再按 `unitName` 查询一次，不需要第二次验证码。

实现要点：

- token 缓存到过期前约 10 秒；
- 每次查询重新获取一次滑块验证码，失败自动换图重试（最多 4 次）；
- 认证过期或网络失败时强制刷新 token / 重建请求；
- 所有日志写 stderr，stdout 只输出 MCP 协议消息。

## 目录

| 路径 | 作用 |
| --- | --- |
| `server.mjs` | MCP stdio 服务器 |
| `cli.mjs` | 命令行入口 |
| `lib/client.mjs` | 认证、验证码、查询、详情、关联备案 |
| `lib/captcha.mjs` | 滑块缺口定位 |
| `lib/format.mjs` | 中文摘要与 JSON 输出 |
| `lib/proxy.mjs` | 可选代理支持（`HTTPS_PROXY`） |
| `test/test.mjs` | 单元测试 + 可选联网测试 |
| `test/list-tools.mjs` | 校验 `query_icp` 的四个工具注解 |
| `test/mcp-smoke.mjs` | 通过真实 MCP 协议调用 `query_icp` |
| `LICENSE` | MIT License |

## 测试

```bash
node test/test.mjs
node test/list-tools.mjs
ICP_NETWORK_TEST=1 node test/test.mjs
node test/mcp-smoke.mjs baidu.com
```

## 限制与声明

- 仅查询公开数据，备案信息以工信部官方系统为准，不用于法律或合规判断。
- 每次查询需要解一次滑块验证码，这是站点的反自动化设计；适合按需查询，请勿高频批量抓取。
- 接口或验证码可能随站点改版失效，更新 `lib/captcha.mjs` / `lib/client.mjs` 即可。
- 本项目是个人工具，与工信部无关联。

## License

[MIT](LICENSE)。使用前请自行确认当地法律法规与站点条款。
