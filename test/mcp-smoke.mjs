#!/usr/bin/env node
/**
 * End-to-end MCP smoke test: starts server.mjs as a child process and calls
 * query_icp over the real MCP stdio protocol.
 *
 * Usage: node test/mcp-smoke.mjs [query]
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const query = process.argv[2] || 'baidu.com';

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, 'server.mjs')],
  cwd: root,
  env: { ...process.env, ICP_DEBUG: process.env.ICP_DEBUG ?? '0' },
  stderr: 'inherit',
});

const client = new Client({ name: 'icp-smoke', version: '1.0.0' });
await client.connect(transport);

const { tools } = await client.listTools();
console.log('tools:', tools.map((t) => t.name).join(', '));

const started = Date.now();
const result = await client.callTool({
  name: 'query_icp',
  arguments: { query, include_details: true, include_related: false },
});
const elapsed = Date.now() - started;

if (result.isError) {
  console.error('TOOL ERROR:', result.content?.[0]?.text);
  process.exitCode = 1;
} else {
  console.log(`\nquery_icp("${query}") in ${elapsed}ms:\n`);
  console.log(result.content?.[0]?.text);
}

await client.close();
