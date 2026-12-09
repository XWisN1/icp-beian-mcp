#!/usr/bin/env node
/**
 * MCP stdio server for China MIIT ICP filing queries.
 *
 * Protocol logs must never go to stdout: only MCP messages are written there.
 * Set ICP_DEBUG=1 to print request/captcha diagnostics to stderr.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { IcpClient } from './lib/client.mjs';
import { formatResult } from './lib/format.mjs';

const VERSION = '1.1.0';
const verbose = process.env.ICP_DEBUG === '1';
const client = new IcpClient({ verbose });

const server = new McpServer(
  { name: 'icp-beian-mcp', version: VERSION },
  {
    instructions:
      '查询中国工业和信息化部 ICP/IP/域名信息备案管理系统（beian.miit.gov.cn）的公开备案数据。' +
      '支持按域名、主办单位名称或备案号查询，返回备案号、主办单位、单位性质、审核日期等；' +
      '可选获取详情以及同一主体名下的其他备案。',
  },
);

const serviceTypeSchema = z
  .union([z.literal(1), z.literal(6), z.literal(7), z.literal(8)])
  .default(1)
  .describe('服务类型：1=网站（默认）、6=APP、7=小程序、8=快应用');

server.registerTool(
  'query_icp',
  {
    title: 'ICP 备案查询',
    description:
      '查询域名、单位名称或备案号在工信部备案系统中的公开记录。' +
      '返回服务备案号、主体备案号、主办单位名称、主办单位性质、审核日期等字段；' +
      'include_details=true 时额外请求详情接口，include_related=true 时列出同一主体名下的其他备案。',
    // Explicit hints let MCP hosts show permission prompts and pass
    // directory checks that require all four boolean annotations.
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    inputSchema: {
      query: z
        .string()
        .min(1)
        .describe('域名、单位名称或备案号，例如 baidu.com / 北京百度网讯科技有限公司 / 京ICP证030173号'),
      service_type: serviceTypeSchema,
      page: z.number().int().min(1).default(1).describe('页码，默认 1'),
      page_size: z.number().int().min(1).max(100).default(10).describe('每页条数，默认 10'),
      include_details: z.boolean().default(false).describe('是否调用详情接口补充 serviceId 等详情'),
      include_related: z
        .boolean()
        .default(false)
        .describe('是否列出同一主办单位名下的其他备案（便于了解备案主体全貌）'),
      max_related: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(20)
        .describe('关联备案最多返回多少条，默认 20'),
    },
  },
  async (args) => {
    try {
      const result = await client.query(args.query, {
        serviceType: args.service_type,
        page: args.page,
        pageSize: args.page_size,
      });

      if (args.include_details) {
        for (const row of result.records) {
          row.detail = await client.detail(row, result.session);
        }
      }
      if (args.include_related) {
        const relatedCache = new Map();
        for (const row of result.records) {
          if (!row.unitName) continue;
          if (!relatedCache.has(row.unitName)) {
            relatedCache.set(
              row.unitName,
              await client.relatedRecords(
                row.unitName,
                result.serviceType,
                result.session,
                args.max_related,
              ),
            );
          }
          row.related = relatedCache.get(row.unitName);
        }
      }

      delete result.session;
      return {
        content: [{ type: 'text', text: formatResult(result) }],
      };
    } catch (err) {
      return {
        content: [{ type: 'text', text: `ICP 备案查询失败：${err.message}` }],
        isError: true,
      };
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`[icp-beian-mcp] v${VERSION} ready (stdio)${verbose ? ' [debug]' : ''}`);
