#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { IcpClient, SERVICE_TYPE_LABELS, SERVICE_TYPES } from './lib/client.mjs';
import { summarize } from './lib/format.mjs';

const HELP = `ICP 备案查询（beian.miit.gov.cn）

用法：
  node cli.mjs <域名|单位名称|备案号> [选项]

选项：
  --service-type <1|6|7|8>  1=网站(默认) 6=APP 7=小程序 8=快应用
  --page <n>                页码，默认 1
  --page-size <n>           每页条数，默认 10
  --details                 额外调用详情接口
  --related                 查询同一备案主体名下的其他备案（最多 max-related 条）
  --max-related <n>         关联备案返回上限，默认 20
  --text                    输出人类可读摘要（默认输出 JSON）
  --verbose                 打印调试日志
  --help                    显示帮助

示例：
  node cli.mjs baidu.com
  node cli.mjs baidu.com --details --related
  node cli.mjs 北京百度网讯科技有限公司 --page-size 50
  node cli.mjs 京ICP证030173号 --text
`;

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      'service-type': { type: 'string' },
      page: { type: 'string' },
      'page-size': { type: 'string' },
      details: { type: 'boolean', default: false },
      related: { type: 'boolean', default: false },
      'max-related': { type: 'string' },
      text: { type: 'boolean', default: false },
      verbose: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
} catch (err) {
  console.error(err.message);
  console.error(HELP);
  process.exit(2);
}

const { values, positionals } = parsed;
if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const term = positionals.join(' ').trim();
if (!term) {
  console.error(HELP);
  process.exit(2);
}

let serviceType = 1;
if (values['service-type'] !== undefined) {
  const raw = values['service-type'];
  serviceType = SERVICE_TYPE_LABELS[raw] ?? Number(raw);
  if (!SERVICE_TYPES[serviceType]) {
    console.error(`无效的 --service-type：${raw}（可选 1/6/7/8）`);
    process.exit(2);
  }
}

const client = new IcpClient({ verbose: values.verbose });

try {
  const result = await client.query(term, {
    serviceType,
    page: Number(values.page ?? 1),
    pageSize: Number(values['page-size'] ?? 10),
  });

  if (values.details) {
    for (const row of result.records) {
      row.detail = await client.detail(row, result.session);
    }
  }
  if (values.related) {
    const maxRelated = Number(values['max-related'] ?? 20);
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
            maxRelated,
          ),
        );
      }
      row.related = relatedCache.get(row.unitName);
    }
  }

  delete result.session;
  if (values.text) {
    console.log(summarize(result));
  } else {
    console.log(JSON.stringify(result, null, 2));
  }
} catch (err) {
  console.error(`查询失败：${err.message}`);
  if (values.verbose && err.stack) console.error(err.stack);
  process.exit(1);
}
