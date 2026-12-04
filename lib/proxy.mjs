/**
 * Optional proxy support.
 *
 * Node >= 24 already honours HTTP(S)_PROXY when NODE_USE_ENV_PROXY=1 is set.
 * When the process is started without that flag (for example as an MCP child
 * process), install an undici ProxyAgent explicitly so the MIIT API can still
 * be reached behind a local proxy.
 */
import { ProxyAgent, setGlobalDispatcher, getGlobalDispatcher } from 'undici';

const PROXY_ENV = [
  'https_proxy',
  'HTTPS_PROXY',
  'http_proxy',
  'HTTP_PROXY',
];

export function setupProxy() {
  const raw = PROXY_ENV.map((k) => process.env[k]).find(Boolean);
  if (!raw) return { enabled: false };

  // NODE_USE_ENV_PROXY makes Node's built-in fetch proxy already; installing
  // another dispatcher is still safe, but avoid double work.
  if (process.env.NODE_USE_ENV_PROXY === '1' && getGlobalDispatcher()?.constructor?.name === 'ProxyAgent') {
    return { enabled: true, url: raw, source: 'node-env-proxy' };
  }

  try {
    setGlobalDispatcher(new ProxyAgent(raw));
    return { enabled: true, url: raw, source: 'undici' };
  } catch (err) {
    return { enabled: false, error: String(err) };
  }
}
