import crypto from 'node:crypto';
import { findGapX } from './captcha.mjs';
import { setupProxy } from './proxy.mjs';

export const API_BASE = 'https://hlwicpfwc.miit.gov.cn/icpproject_query/api';
export const SITE_BASE = 'https://beian.miit.gov.cn';
export const SERVICE_TYPES = {
  1: '网站',
  6: 'APP',
  7: '小程序',
  8: '快应用',
};
export const SERVICE_TYPE_LABELS = {
  网站: 1,
  APP: 6,
  app: 6,
  小程序: 7,
  快应用: 8,
};

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

const COMMON_HEADERS = {
  'user-agent': UA,
  origin: SITE_BASE,
  referer: SITE_BASE + '/',
  'accept-language': 'zh-CN,zh;q=0.9',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class IcpError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'IcpError';
    this.step = options.step;
    this.code = options.code;
    this.details = options.details;
  }
}

export function normalizeQuery(input) {
  let q = String(input ?? '').trim();
  if (!q) throw new IcpError('查询内容不能为空', { step: 'input' });

  // The site explicitly rejects full URLs and www-prefixed host names.
  if (/^https?:\/\//i.test(q)) {
    try {
      q = new URL(q).hostname;
    } catch {
      q = q.replace(/^https?:\/\//i, '');
    }
  }
  q = q.replace(/[/?#].*$/, '').replace(/^www\./i, '');
  return q;
}

export class IcpClient {
  constructor(options = {}) {
    this.timeoutMs = options.timeoutMs ?? 25_000;
    this.maxCaptchaAttempts = options.maxCaptchaAttempts ?? 4;
    this.verbose = options.verbose ?? false;
    this.proxy = setupProxy();
    this.cookies = new Map();
    this.authCache = null;
  }

  log(...args) {
    if (this.verbose) console.error('[icp]', ...args);
  }

  cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  absorbCookies(response) {
    const setCookies = response.headers.getSetCookie?.() ?? [];
    for (const line of setCookies) {
      const [pair] = line.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
  }

  async post(path, body, { headers = {}, form = false, step = path } = {}) {
    const url = path.startsWith('http') ? path : API_BASE + path;
    const h = {
      ...COMMON_HEADERS,
      accept: 'application/json, text/plain, */*',
      ...headers,
    };
    let payload;
    if (form) {
      h['content-type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
      payload = new URLSearchParams(body).toString();
    } else {
      h['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    if (this.cookies.size) h.cookie = this.cookieHeader();

    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: h,
        body: payload,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new IcpError(`请求 ${path} 失败：${err.message}`, { step });
    }
    this.absorbCookies(response);

    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new IcpError(
        `接口 ${path} 返回非 JSON（HTTP ${response.status}）：${text.slice(0, 160)}`,
        { step, code: response.status },
      );
    }
    return { json, response, text };
  }

  async authenticate(force = false) {
    const now = Date.now();
    if (!force && this.authCache && this.authCache.expiresAt > now + 5_000) {
      return this.authCache.token;
    }

    const timeStamp = String(now);
    const authKey = crypto.createHash('md5').update('testtest' + timeStamp).digest('hex');
    const { json } = await this.post('/auth', { authKey, timeStamp }, { form: true, step: 'auth' });
    if (json.code !== 200 || !json.params?.bussiness) {
      throw new IcpError(`认证失败：${json.msg || JSON.stringify(json)}`, {
        step: 'auth',
        code: json.code,
      });
    }
    const ttl = Math.min(Number(json.params.expire) || 300_000, 290_000);
    this.authCache = { token: json.params.bussiness, expiresAt: now + ttl };
    this.log('auth ok, token expires in', Math.round(ttl / 1000), 's');
    return this.authCache.token;
  }

  async solveCaptcha(token) {
    const clientUid = 'point-' + crypto.randomUUID();
    const { json: imageJson } = await this.post(
      '/image/getCheckImagePoint',
      { clientUid },
      { headers: { token }, step: 'captcha-image' },
    );
    if (imageJson.code !== 200 || !imageJson.params?.bigImage) {
      throw new IcpError(`获取验证码失败：${imageJson.msg || JSON.stringify(imageJson)}`, {
        step: 'captcha-image',
        code: imageJson.code,
      });
    }

    const { uuid, bigImage, smallImage, height } = imageJson.params;
    const gap = findGapX(
      Buffer.from(bigImage, 'base64'),
      Buffer.from(smallImage, 'base64'),
      Number(height),
    );
    this.log('captcha gap x=', gap.x, 'plateau=', gap.plateau, 'hole=', gap.hole);

    const { json: checkJson } = await this.post(
      '/image/checkImage',
      { key: uuid, value: String(gap.x) },
      { headers: { token }, step: 'captcha-check' },
    );
    if (!checkJson.success || !checkJson.params) {
      throw new IcpError(`滑块验证失败：${checkJson.msg || JSON.stringify(checkJson)}`, {
        step: 'captcha-check',
        code: checkJson.code,
      });
    }
    return { uuid, sign: checkJson.params };
  }

  async withSession(fn) {
    let lastError;
    for (let attempt = 1; attempt <= this.maxCaptchaAttempts; attempt++) {
      try {
        const token = await this.authenticate(attempt > 1);
        const { uuid, sign } = await this.solveCaptcha(token);
        return await fn({ token, uuid, sign });
      } catch (err) {
        lastError = err;
        this.log(`attempt ${attempt} failed:`, err.message);
        if (attempt < this.maxCaptchaAttempts) await sleep(400 * attempt);
      }
    }
    throw lastError;
  }

  async query(term, options = {}) {
    const unitName = normalizeQuery(term);
    const serviceType = Number(options.serviceType ?? 1);
    if (!SERVICE_TYPES[serviceType]) {
      throw new IcpError(`不支持的 serviceType：${serviceType}（可选 1/6/7/8）`, { step: 'input' });
    }
    const pageNum = options.page ?? 1;
    const pageSize = options.pageSize ?? 10;

    const result = await this.withSession(async ({ token, uuid, sign }) => {
      const { json, response } = await this.post(
        '/icpAbbreviateInfo/queryByCondition',
        {
          pageNum: String(pageNum ?? ''),
          pageSize: String(pageSize ?? ''),
          unitName,
          serviceType,
        },
        { headers: { token, uuid, sign }, step: 'query' },
      );
      if (json.code !== 200) {
        throw new IcpError(`查询失败：${json.msg || JSON.stringify(json)}`, {
          step: 'query',
          code: json.code,
        });
      }
      return {
        params: json.params ?? {},
        rci: response.headers.get('rci') || '',
        token,
        uuid,
        sign,
      };
    });

    const rows = (result.params.list ?? []).map(normalizeRow);
    return {
      query: unitName,
      serviceType,
      serviceTypeLabel: SERVICE_TYPES[serviceType],
      total: result.params.total ?? rows.length,
      page: result.params.pageNum ?? pageNum,
      pageSize: result.params.pageSize ?? pageSize,
      records: rows,
      session: { token: result.token, uuid: result.uuid, sign: result.sign, rci: result.rci },
    };
  }

  async detail(row, session) {
    if (!session) throw new IcpError('缺少查询会话，无法获取详情', { step: 'detail' });
    const { json } = await this.post(
      '/icpAbbreviateInfo/queryDetailByServiceIdAndDomainId',
      { mainId: row.mainId, domainId: row.domainId, serviceId: row.serviceId },
      {
        headers: {
          token: session.token,
          uuid: session.uuid,
          sign: session.sign,
          rci: session.rci,
        },
        step: 'detail',
      },
    );
    if (json.code !== 200) {
      throw new IcpError(`获取详情失败：${json.msg || JSON.stringify(json)}`, {
        step: 'detail',
        code: json.code,
      });
    }
    return normalizeRow(json.params ?? {});
  }

  /**
   * Query the same entity (unitName) to list its other filed services.
   * Uses the already-issued sign, so no second captcha is needed.
   */
  async relatedRecords(unitName, serviceType, session, limit = 20) {
    if (!unitName || !session) return { total: 0, records: [] };
    const { json } = await this.post(
      '/icpAbbreviateInfo/queryByCondition',
      { pageNum: '1', pageSize: String(Math.max(limit, 1)), unitName, serviceType },
      {
        headers: { token: session.token, uuid: session.uuid, sign: session.sign },
        step: 'related',
      },
    );
    if (json.code !== 200) {
      this.log('related query failed:', json.msg);
      return { total: 0, records: [], error: json.msg };
    }
    const rows = (json.params?.list ?? []).map(normalizeRow);
    return { total: json.params?.total ?? rows.length, records: rows.slice(0, limit) };
  }
}

export function normalizeRow(raw) {
  return {
    domain: raw.domain ?? '',
    unitName: raw.unitName ?? '',
    natureName: raw.natureName ?? '',
    mainLicence: raw.mainLicence ?? '',
    serviceLicence: raw.serviceLicence ?? '',
    updateRecordTime: raw.updateRecordTime ?? '',
    contentTypeName: raw.contentTypeName ?? '',
    leaderName: raw.leaderName ?? '',
    limitAccess: raw.limitAccess ?? '',
    mainId: raw.mainId ?? null,
    domainId: raw.domainId ?? null,
    serviceId: raw.serviceId ?? null,
  };
}
