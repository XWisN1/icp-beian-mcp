import { SERVICE_TYPES } from './client.mjs';

export function summarize(result) {
  const lines = [];
  lines.push(`查询：${result.query}（${result.serviceTypeLabel || SERVICE_TYPES[result.serviceType]}）`);
  if (!result.records?.length) {
    lines.push(
      result.total > 0
        ? `第 ${result.page ?? 1} 页没有记录（共 ${result.total} 条）。`
        : '未查询到备案记录。',
    );
    return lines.join('\n');
  }
  lines.push(`共 ${result.total} 条备案记录，本页 ${result.records.length} 条。`);

  result.records.forEach((row, i) => {
    lines.push('');
    lines.push(`${i + 1}. ${row.domain || '(无域名)'} — ${row.serviceLicence || row.mainLicence || '(无备案号)'}`);
    lines.push(`   主办单位：${row.unitName || '-'}（${row.natureName || '-'}）`);
    lines.push(`   主体备案号：${row.mainLicence || '-'}`);
    lines.push(`   审核日期：${row.updateRecordTime?.slice(0, 10) || '-'}`);
    if (row.contentTypeName) lines.push(`   内容类型：${row.contentTypeName}`);
    if (row.detail) {
      const d = row.detail;
      lines.push(`   详情：主体 ${d.unitName || '-'} / 域名 ${d.domain || '-'} / 服务备案号 ${d.serviceLicence || '-'}`);
    }
    if (row.related) {
      const names = row.related.records.map((r) => r.domain).filter(Boolean);
      lines.push(
        `   该主体名下共 ${row.related.total} 条备案` +
          (names.length ? `，如：${names.slice(0, 8).join('、')}${names.length > 8 ? ' 等' : ''}` : ''),
      );
    }
  });
  return lines.join('\n');
}

export function formatResult(result, { summary = true } = {}) {
  const json = JSON.stringify(result, null, 2);
  return summary ? `${summarize(result)}\n\n\`\`\`json\n${json}\n\`\`\`` : json;
}
