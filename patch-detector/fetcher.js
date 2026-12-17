'use strict';

const crypto = require('crypto');
const { extractDomainMigrationMap } = require('./server-monitor');

const PLAY_ORIGIN = 'https://play.nightcamp.app';
const SITE_ORIGIN = 'https://nightcamp.app';
const VERSION_URL = `${PLAY_ORIGIN}/version.json`;
const ROOT_URL = `${PLAY_ORIGIN}/`;
const SITEMAP_URL = `${SITE_ORIGIN}/sitemap.xml`;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

function sha256(text) {
  return crypto.createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, options = {}) {
  const {
    etag = null,
    timeoutMs = 15000,
    retries = 2,
    headers: extraHeaders = {}
  } = options;

  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = {
        'User-Agent': USER_AGENT,
        Accept: '*/*',
        'Cache-Control': 'no-cache',
        ...extraHeaders
      };
      if (etag) {
        headers['If-None-Match'] = etag;
      }

      const res = await fetch(url, {
        method: 'GET',
        headers,
        redirect: 'follow',
        signal: controller.signal
      });

      if (res.status === 304) {
        return {
          ok: true,
          status: 304,
          notModified: true,
          etag: res.headers.get('etag') || etag,
          lastModified: res.headers.get('last-modified') || null,
          text: ''
        };
      }

      const text = await res.text();
      if (res.status >= 500 && attempt < retries) {
        lastError = new Error(`HTTP ${res.status} from ${url}`);
        await sleep(400 * (attempt + 1));
        continue;
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText} from ${url}`);
      }

      return {
        ok: true,
        status: res.status,
        notModified: false,
        etag: res.headers.get('etag') || null,
        lastModified: res.headers.get('last-modified') || null,
        text
      };
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await sleep(400 * (attempt + 1));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error(`Failed to fetch ${url}`);
}

async function runPool(items, concurrency, worker) {
  const limit = Math.max(1, Math.min(concurrency || 8, items.length || 1));
  let cursor = 0;
  const results = new Array(items.length);

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const runners = [];
  for (let i = 0; i < limit; i++) {
    runners.push(next());
  }
  await Promise.all(runners);
  return results;
}

async function fetchVersionJson(etag = null) {
  const res = await fetchWithRetry(VERSION_URL, { etag });
  if (res.notModified) {
    return { notModified: true, etag: res.etag, lastModified: res.lastModified, data: null };
  }
  let data;
  try {
    data = JSON.parse(res.text);
  } catch (err) {
    throw new Error(`Invalid JSON in version.json: ${err.message}`);
  }
  return {
    notModified: false,
    etag: res.etag,
    lastModified: res.lastModified,
    data: {
      build: typeof data.build === 'string' ? data.build.trim() : null,
      version: typeof data.version === 'string' ? data.version.trim() : null,
      date: typeof data.date === 'string' ? data.date.trim() : null,
      force: Boolean(data.force),
      note: typeof data.note === 'string' ? data.note.trim() : '',
      notes: Array.isArray(data.notes)
        ? data.notes.map((n) => String(n).trim()).filter(Boolean)
        : []
    }
  };
}

function parseRootRedirectHtml(html) {
  const text = String(html || '');
  const metaMatch = text.match(/url=([^"'>\s]+)/i);
  const scriptMatch = text.match(/location\.replace\(\s*['"]([^'"]+)['"]/i);
  const redirectUrl = (metaMatch && metaMatch[1]) || (scriptMatch && scriptMatch[1]) || null;

  let redirectBuild = null;
  let onlineServer = null;

  if (redirectUrl) {
    const buildMatch = redirectUrl.match(/^(?:\/)?([^/?#]+)\/index\.html/i);
    if (buildMatch) {
      redirectBuild = buildMatch[1];
    }
    const onlineMatch = redirectUrl.match(/[?&]online=([^&'"]+)/i);
    if (onlineMatch) {
      try {
        onlineServer = decodeURIComponent(onlineMatch[1]);
      } catch {
        onlineServer = onlineMatch[1];
      }
    }
  }

  return {
    redirectUrl,
    redirectBuild,
    onlineServer,
    htmlHash: sha256(text)
  };
}

async function fetchRootRedirect(etag = null) {
  const res = await fetchWithRetry(ROOT_URL, { etag });
  if (res.notModified) {
    return { notModified: true, etag: res.etag, lastModified: res.lastModified, data: null };
  }
  return {
    notModified: false,
    etag: res.etag,
    lastModified: res.lastModified,
    data: parseRootRedirectHtml(res.text)
  };
}

function parseNewsSitemapXml(xml) {
  const text = String(xml || '');
  const urls = [];
  const urlBlockRe = /<url>\s*([\s\S]*?)<\/url>/gi;
  let match;
  while ((match = urlBlockRe.exec(text)) !== null) {
    const block = match[1];
    const locMatch = block.match(/<loc>\s*([^<\s]+)\s*<\/loc>/i);
    if (!locMatch) continue;
    const loc = locMatch[1].trim();
    if (!/\/news\/.+/.test(loc)) continue;
    const lastmodMatch = block.match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i);
    const slug = loc.split('/news/')[1] || loc;
    urls.push({
      url: loc,
      slug,
      lastmod: lastmodMatch ? lastmodMatch[1].trim() : null
    });
  }

  return urls.sort((a, b) => {
    const ta = Date.parse(a.lastmod || 0) || 0;
    const tb = Date.parse(b.lastmod || 0) || 0;
    if (tb !== ta) return tb - ta;
    return b.slug.localeCompare(a.slug);
  });
}

function findNewsForVersion(newsList, version) {
  if (!version || !Array.isArray(newsList) || newsList.length === 0) return null;
  const verDashed = String(version).trim().replace(/\./g, '-');
  const exactTokenRe = new RegExp(`(^|[^0-9])${verDashed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^0-9]|$)`);
  const found = newsList.find((item) => exactTokenRe.test(item.slug || item.url || ''));
  return found ? found.url : null;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function parseNewsArticleHtml(html, url = '') {
  const raw = String(html || '');
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = decodeHtmlEntities((h1Match ? h1Match[1] : titleMatch ? titleMatch[1] : '').replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

  // Prefer <article> or <main> body when present
  const bodyMatch =
    raw.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
    raw.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) ||
    raw.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);

  let body = bodyMatch ? bodyMatch[1] : raw;
  body = body
    .replace(/<(script|style|noscript|svg|nav|header|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, '\n')
    .replace(/<\/?(?:h[1-6]|p|li|tr|div|section|br|hr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const lines = decodeHtmlEntities(body)
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2);

  const uniqueLines = [];
  let prev = '';
  for (const line of lines) {
    if (line === prev) continue;
    prev = line;
    uniqueLines.push(line);
    if (uniqueLines.length >= 160) break;
  }

  return {
    ok: uniqueLines.length > 0 || Boolean(title),
    url,
    title,
    lines: uniqueLines,
    text: uniqueLines.join('\n').slice(0, 6500)
  };
}

async function fetchNewsArticleText(url) {
  if (!url || !/^https?:\/\//i.test(url)) {
    return { ok: false, url: url || '', title: '', lines: [], text: '' };
  }
  try {
    const res = await fetchWithRetry(url, { timeoutMs: 10000, retries: 1 });
    return parseNewsArticleHtml(res.text, url);
  } catch (err) {
    return { ok: false, url, title: '', lines: [], text: '', error: err.message };
  }
}

async function fetchNewsSitemap(etag = null) {
  const res = await fetchWithRetry(SITEMAP_URL, { etag });
  if (res.notModified) {
    return { notModified: true, etag: res.etag, lastModified: res.lastModified, news: null };
  }
  return {
    notModified: false,
    etag: res.etag,
    lastModified: res.lastModified,
    news: parseNewsSitemapXml(res.text)
  };
}

function extractModuleHeader(jsCode) {
  const raw = String(jsCode || '');
  const lines = raw.split(/\r?\n/).slice(0, 12);
  let moduleName = null;
  let summary = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Pattern 1: /* onlineonly.js — description... */ or // js/online/lobby.js: description...
    const headerMatch = line.match(
      /^(?:\/\*+|\/\/)\s*([a-zA-Z0-9_./-]+\.(?:js|mjs|cjs))(?:\s*(?:—|–|-|:|\|)\s*(.*))?/i
    );
    if (headerMatch) {
      moduleName = headerMatch[1].replace(/^\.\//, '');
      summary = (headerMatch[2] || '').replace(/\*\/\s*$/, '').trim().slice(0, 180);
      break;
    }

    // Stop scanning once real code starts (not a comment or 'use strict')
    if (
      !line.startsWith('/*') &&
      !line.startsWith('*') &&
      !line.startsWith('//') &&
      !line.startsWith("'use strict'") &&
      !line.startsWith('"use strict"')
    ) {
      break;
    }
  }

  return {
    moduleName,
    summary,
    byteLength: Buffer.byteLength(raw, 'utf8'),
    lineCount: raw ? raw.split(/\r?\n/).length : 0
  };
}

// Ignore dynamic proxy / CDN / bot-protection / analytics inline scripts (e.g. Cloudflare JSD __CF$cv$params)
// whose random ray ID / timestamp changes on every single HTTP request and would otherwise cause false hotfix spam.
const INJECTED_INLINE_SCRIPT_RE =
  /__CF\$cv\$params|\/cdn-cgi\/|challenge-platform|cloudflareinsights|static\.cloudflareinsights|rocket-loader|cf-beacon|data-cf-beacon|gtag\(|googletagmanager/i;

function isInjectedProxyInlineScript(attrs = '', body = '') {
  return INJECTED_INLINE_SCRIPT_RE.test(`${attrs}\n${body}`);
}

function parseBuildIndexHtml(html) {
  const text = String(html || '');

  const ncBuildMatch = text.match(/<meta\s+name=["']nc-build["']\s+content=["']([^"']+)["']/i);
  const ncServersMatch = text.match(/<meta\s+name=["']nc-online-servers["']\s+content=["']([^"']+)["']/i);

  const scripts = [];
  const casScriptRe = /<script\b[^>]*\bsrc=["']([^"']*\/cas\/([a-f0-9]{6,64})\.js)["'][^>]*>\s*<\/script>(?:\s*<!--([\s\S]*?)-->)?/gi;
  let m;
  let scriptIndex = 0;
  while ((m = casScriptRe.exec(text)) !== null) {
    scripts.push({
      index: scriptIndex++,
      src: m[1].trim(),
      hash: m[2].trim().toLowerCase(),
      comment: m[3] ? m[3].replace(/\s+/g, ' ').trim().slice(0, 220) : '',
      moduleName: null,
      headerSummary: '',
      byteLength: 0,
      lineCount: 0
    });
  }

  // Capture legitimate inline scripts (non-src, excluding dynamic Cloudflare/CDN injected scripts)
  const inlineScripts = [];
  const inlineRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let inlineIdx = 0;
  while ((m = inlineRe.exec(text)) !== null) {
    const attrs = m[1] || '';
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const body = (m[2] || '').trim();
    if (!body) continue;
    if (isInjectedProxyInlineScript(attrs, body)) continue;
    const idMatch = attrs.match(/\bid=["']([^"']+)["']/i);
    inlineScripts.push({
      index: inlineIdx++,
      id: idMatch ? idMatch[1] : `inline-${inlineIdx}`,
      hash: sha256(body),
      byteLength: Buffer.byteLength(body, 'utf8'),
      preview: body.slice(0, 140)
    });
  }

  // Capture local stylesheets (exclude external CDN font links)
  const stylesheets = [];
  const cssRe = /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>(?:\s*<!--([\s\S]*?)-->)?/gi;
  let cssIdx = 0;
  while ((m = cssRe.exec(text)) !== null) {
    const href = m[1].trim();
    if (/^https?:\/\//i.test(href)) continue;
    stylesheets.push({
      index: cssIdx++,
      href,
      comment: m[2] ? m[2].replace(/\s+/g, ' ').trim().slice(0, 200) : '',
      sha256: null,
      byteLength: 0
    });
  }

  // Strip injected Cloudflare/proxy scripts before hashing index.html
  const normalizedHtml = text.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full, attrs, body) =>
    isInjectedProxyInlineScript(attrs || '', body || '') ? '' : full
  );

  const manifestBasis = JSON.stringify({
    scripts: scripts.map((s) => s.hash),
    inlineScripts: inlineScripts.map((s) => `${s.id}:${s.hash}`),
    stylesheets: stylesheets.map((c) => c.href)
  });

  return {
    metaBuild: ncBuildMatch ? ncBuildMatch[1].trim() : null,
    onlineServers: ncServersMatch ? ncServersMatch[1].trim() : null,
    domainMigrationMap: extractDomainMigrationMap(text),
    scripts,
    inlineScripts,
    stylesheets,
    indexHtmlHash: sha256(normalizedHtml),
    manifestHash: sha256(manifestBasis)
  };
}

async function fetchBuildIndexHtml(build) {
  if (!build) throw new Error('Build name is required to fetch index.html');
  const safeBuild = encodeURIComponent(build);
  const url = `${PLAY_ORIGIN}/${safeBuild}/index.html`;
  const res = await fetchWithRetry(url);
  return {
    url,
    lastModified: res.lastModified,
    etag: res.etag,
    parsed: parseBuildIndexHtml(res.text)
  };
}

async function hydrateScriptsWithCas(scripts, store, options = {}) {
  const {
    downloadMissing = true,
    concurrency = 10,
    onProgress = null
  } = options;

  const uniqueHashes = Array.from(new Set(scripts.map((s) => s.hash)));
  const missingHashes = uniqueHashes.filter((h) => !store.hasCas(h));

  let downloaded = 0;
  let failed = 0;

  if (downloadMissing && missingHashes.length > 0) {
    await runPool(missingHashes, concurrency, async (hash) => {
      try {
        const res = await fetchWithRetry(`${PLAY_ORIGIN}/cas/${hash}.js`, {
          timeoutMs: 15000,
          retries: 2
        });
        store.writeCas(hash, res.text);
        downloaded++;
      } catch {
        failed++;
      }
      if (typeof onProgress === 'function') {
        onProgress({
          done: downloaded + failed,
          total: missingHashes.length,
          downloaded,
          failed
        });
      }
    });
  }

  // Enrich script entries with parsed module header metadata from local CAS cache
  const metaCache = new Map();
  for (const entry of scripts) {
    if (!metaCache.has(entry.hash)) {
      const code = store.readCas(entry.hash);
      metaCache.set(entry.hash, code !== null ? extractModuleHeader(code) : null);
    }
    const meta = metaCache.get(entry.hash);
    if (meta) {
      entry.moduleName = meta.moduleName;
      entry.headerSummary = meta.summary;
      entry.byteLength = meta.byteLength;
      entry.lineCount = meta.lineCount;
    }
  }

  return {
    totalUnique: uniqueHashes.length,
    missingBefore: missingHashes.length,
    downloaded,
    failed
  };
}

async function hydrateStylesheetHashes(build, stylesheets, options = {}) {
  const { concurrency = 10, onProgress = null } = options;
  if (!build || !Array.isArray(stylesheets) || stylesheets.length === 0) {
    return { fetched: 0, failed: 0 };
  }

  let fetched = 0;
  let failed = 0;
  const safeBuild = encodeURIComponent(build);

  await runPool(stylesheets, concurrency, async (css) => {
    try {
      const cleanHref = css.href.replace(/^\/+/, '');
      const url = `${PLAY_ORIGIN}/${safeBuild}/${cleanHref}`;
      const res = await fetchWithRetry(url, { timeoutMs: 12000, retries: 1 });
      css.sha256 = sha256(res.text);
      css.byteLength = Buffer.byteLength(res.text, 'utf8');
      fetched++;
    } catch {
      failed++;
    }
    if (typeof onProgress === 'function') {
      onProgress({ done: fetched + failed, total: stylesheets.length, fetched, failed });
    }
  });

  return { fetched, failed };
}

module.exports = {
  PLAY_ORIGIN,
  SITE_ORIGIN,
  VERSION_URL,
  ROOT_URL,
  SITEMAP_URL,
  sha256,
  fetchWithRetry,
  fetchVersionJson,
  fetchRootRedirect,
  fetchNewsSitemap,
  fetchNewsArticleText,
  parseNewsArticleHtml,
  isInjectedProxyInlineScript,
  fetchBuildIndexHtml,
  parseRootRedirectHtml,
  parseNewsSitemapXml,
  parseBuildIndexHtml,
  findNewsForVersion,
  extractModuleHeader,
  hydrateScriptsWithCas,
  hydrateStylesheetHashes
};
