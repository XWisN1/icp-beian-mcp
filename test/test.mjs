#!/usr/bin/env node
/**
 * Unit + integration test.
 *
 *   node test/test.mjs           # unit tests only
 *   ICP_NETWORK_TEST=1 node test/test.mjs  # also performs a live query
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeQuery, IcpClient } from '../lib/client.mjs';
import { findGapX } from '../lib/captcha.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`not ok - ${name}`);
    throw err;
  }
}

test('normalizeQuery strips scheme, www and path', () => {
  assert.equal(normalizeQuery('  https://www.baidu.com/s?wd=1  '), 'baidu.com');
  assert.equal(normalizeQuery('baidu.com'), 'baidu.com');
  assert.equal(normalizeQuery('北京百度网讯科技有限公司'), '北京百度网讯科技有限公司');
  assert.equal(normalizeQuery('京ICP证030173号'), '京ICP证030173号');
});

test('captcha gap detection finds the flat cut-out', () => {
  const big = fs.readFileSync(path.join(here, 'fixtures/api-big.png'));
  const small = fs.readFileSync(path.join(here, 'fixtures/api-small.png'));
  const gap = findGapX(big, small, 31);
  assert.ok(gap.x >= 0 && gap.x <= 430, `unexpected x ${gap.x}`);
  assert.ok(gap.variance <= 1, `unexpected variance ${gap.variance}`);
});

if (process.env.ICP_NETWORK_TEST === '1') {
  const client = new IcpClient({ verbose: true });
  const result = await client.query('baidu.com', { pageSize: 10 });
  assert.equal(result.total, 1);
  assert.equal(result.records[0].domain, 'baidu.com');
  assert.equal(result.records[0].unitName, '北京百度网讯科技有限公司');
  assert.equal(result.records[0].serviceLicence, '京ICP证030173号-1');
  console.log('ok - live query baidu.com');
  passed++;
}

console.log(`\n${passed} test(s) passed`);
