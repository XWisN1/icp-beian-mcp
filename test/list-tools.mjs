#!/usr/bin/env node
/**
 * Verify that the MCP server exposes query_icp with all four boolean tool
 * annotations required by MCP directories. This test does not touch the
 * network.
 */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, 'server.mjs')],
  cwd: root,
  env: { ...process.env, ICP_DEBUG: '0' },
  stderr: 'inherit',
});
const client = new Client({ name: 'icp-list-tools', version: '1.0.0' });
await client.connect(transport);

try {
  const { tools } = await client.listTools();
  const tool = tools.find((item) => item.name === 'query_icp');
  assert.ok(tool, 'query_icp tool is missing');
  assert.equal(tool.annotations?.readOnlyHint, true);
  assert.equal(tool.annotations?.destructiveHint, false);
  assert.equal(tool.annotations?.idempotentHint, true);
  assert.equal(tool.annotations?.openWorldHint, true);
  console.log('query_icp annotations:', JSON.stringify(tool.annotations));
  console.log('ok - query_icp declares all four boolean annotations');
} finally {
  await client.close();
}
