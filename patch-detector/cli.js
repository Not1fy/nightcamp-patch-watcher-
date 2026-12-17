#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn, execFileSync } = require('child_process');

// Zero-dependency .env loader (does not overwrite existing OS/CI environment variables)
function loadLocalEnv() {
  const candidates = [
    path.join(process.cwd(), '.env'),
    path.join(__dirname, '..', '.env')
  ];
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    try {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const key = line.slice(0, eq).trim();
        let val = line.slice(eq + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key && process.env[key] === undefined) {
          process.env[key] = val;
        }
      }
      break;
    } catch {
      // ignore unreadable .env
    }
  }
}
loadLocalEnv();

const { PatchStore } = require('./store');
const {
  fetchVersionJson,
  fetchRootRedirect,
  fetchNewsSitemap,
  fetchNewsArticleText,
  fetchBuildIndexHtml,
  findNewsForVersion,
  hydrateScriptsWithCas,
  hydrateStylesheetHashes
} = require('./fetcher');
const { compareSnapshots } = require('./differ');
const { parseOnlineServerList } = require('./server-monitor');
const { analyzePatchWithGemini } = require('./ai-analyst');
const {
  C,
  formatThaiTime,
  formatBytes,
  buildTimelineEntry,
  printDiffConsole,
  generateMarkdownReport,
  generateHtmlReport,
  generateReportsIndexHtml,
  sendDiscordWebhook,
  sendDiscordNewsWebhook,
  sendDiscordTestWebhook
} = require('./reporter');

function parseCliArgs(argv) {
  const args = argv.slice(2);
  const positionals = [];
  const flags = {};

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = args[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }

  return {
    command: positionals[0] || null,
    rest: positionals.slice(1),
    flags
  };
}

function openFileInBrowser(filePath) {
  const resolved = path.resolve(filePath);
  if (process.platform === 'win32') {
    const child = spawn('explorer.exe', [resolved], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
    return true;
  }
  const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(cmd, [resolved], { detached: true, stdio: 'ignore' });
  child.unref();
  return true;
}

function writeProgressLine(text) {
  if (process.stdout.isTTY) {
    process.stdout.write(`\r\x1b[K  ${text}`);
  }
}

function clearProgressLine() {
  if (process.stdout.isTTY) {
    process.stdout.write('\r\x1b[K');
  }
}

function buildCiReportLinks(reportPaths) {
  if (!reportPaths) return {};
  const mdName = path.basename(reportPaths.mdPath);
  const htmlName = path.basename(reportPaths.htmlPath);
  const out = {};

  if (process.env.GITHUB_REPOSITORY) {
    const branch = process.env.GITHUB_REF_NAME || 'main';
    out.reportUrl = `https://github.com/${process.env.GITHUB_REPOSITORY}/blob/${branch}/patch-data/reports/${mdName}`;
  }
  if (process.env.REPORT_BASE_URL) {
    const base = String(process.env.REPORT_BASE_URL).replace(/\/+$/, '');
    out.htmlReportUrl = `${base}/${htmlName}`;
  }
  return out;
}

async function captureLiveSnapshot(store, options = {}) {
  const {
    downloadCas = true,
    ciMode = false,
    hashCss = true,
    useEtags = false,
    silentProgress = false
  } = options;

  const state = store.getState();

  if (!silentProgress) writeProgressLine('กำลังตรวจสอบ version.json, หน้าเข้าเกม และข่าวแพตช์...');

  const [verRes, rootRes, newsRes] = await Promise.all([
    fetchVersionJson(useEtags ? state.etags.versionJson : null),
    fetchRootRedirect(useEtags ? state.etags.rootHtml : null),
    fetchNewsSitemap(useEtags ? state.etags.sitemapXml : null).catch(() => ({
      notModified: false,
      etag: state.etags.sitemapXml,
      news: []
    }))
  ]);

  if (!silentProgress) clearProgressLine();

  const nextEtags = {
    versionJson: verRes.etag || state.etags.versionJson,
    rootHtml: rootRes.etag || state.etags.rootHtml,
    sitemapXml: newsRes.etag || state.etags.sitemapXml
  };

  // Fast path in watch/ETag mode when ALL 3 lightweight endpoints returned 304 Not Modified
  if (
    useEtags &&
    state.latestSnapshotId &&
    verRes.notModified &&
    rootRes.notModified &&
    newsRes.notModified
  ) {
    state.lastCheckedAt = new Date().toISOString();
    state.etags = nextEtags;
    store.saveState(state);
    return {
      status: 'unchanged-304',
      state,
      snapshot: null,
      diffReport: null
    };
  }

  // If one endpoint returned 304 while another changed, fetch the 304 one cleanly without ETag
  const versionData = verRes.notModified ? (await fetchVersionJson(null)).data : verRes.data;
  const rootData = rootRes.notModified ? (await fetchRootRedirect(null)).data : rootRes.data;
  const newsList = newsRes.notModified
    ? (await fetchNewsSitemap(null).catch(() => ({ news: [] }))).news || []
    : newsRes.news || [];

  const activeBuild = rootData?.redirectBuild || versionData?.build;
  if (!activeBuild) {
    throw new Error('ไม่สามารถอ่านชื่อ Build จาก play.nightcamp.app ได้');
  }

  if (!silentProgress) writeProgressLine(`กำลังโหลดโครงสร้างไฟล์ของ ${activeBuild}...`);
  const buildIndex = await fetchBuildIndexHtml(activeBuild);
  if (!silentProgress) clearProgressLine();

  const parsed = buildIndex.parsed;
  const previousSnap = state.latestSnapshotId ? store.loadSnapshot(state.latestSnapshotId) : null;

  // Detect if anything actually changed compared to latest saved snapshot
  const onlineServer = rootData?.onlineServer || parsed.onlineServers || null;
  const newsUrl = findNewsForVersion(newsList, versionData?.version);

  // Also detect equivalent build/scripts/css/named-inline when migrating from older pre-filter snapshots
  const sameScriptsAndCss =
    Boolean(previousSnap) &&
    JSON.stringify((previousSnap.scripts || []).map((s) => s.hash)) ===
      JSON.stringify(parsed.scripts.map((s) => s.hash)) &&
    JSON.stringify((previousSnap.stylesheets || []).map((c) => c.href)) ===
      JSON.stringify(parsed.stylesheets.map((c) => c.href)) &&
    JSON.stringify(
      (previousSnap.inlineScripts || [])
        .filter((s) => /^nc-/i.test(String(s.id || '')))
        .map((s) => `${s.id}:${s.hash}`)
    ) ===
      JSON.stringify(
        parsed.inlineScripts
          .filter((s) => /^nc-/i.test(String(s.id || '')))
          .map((s) => `${s.id}:${s.hash}`)
      );

  const isSameBuildAndManifest =
    previousSnap &&
    previousSnap.build === activeBuild &&
    previousSnap.version === versionData?.version &&
    previousSnap.onlineServer === onlineServer &&
    (previousSnap.manifestHash === parsed.manifestHash || sameScriptsAndCss);

  // Hydrate CSS hashes if enabled
  if (hashCss && parsed.stylesheets.length > 0 && (!isSameBuildAndManifest || !previousSnap?.stylesheets?.[0]?.sha256)) {
    await hydrateStylesheetHashes(activeBuild, parsed.stylesheets, {
      concurrency: 10,
      onProgress: silentProgress
        ? null
        : ({ done, total }) => writeProgressLine(`กำลังตรวจแฮช CSS (${done}/${total})...`)
    });
    if (!silentProgress) clearProgressLine();
  } else if (isSameBuildAndManifest && previousSnap?.stylesheets) {
    // Reuse previous CSS hashes if identical build/manifest
    const prevCssMap = new Map(previousSnap.stylesheets.map((c) => [c.href, c]));
    for (const css of parsed.stylesheets) {
      const prev = prevCssMap.get(css.href);
      if (prev) {
        css.sha256 = prev.sha256;
        css.byteLength = prev.byteLength;
      }
    }
  }

  // Check if new news articles appeared even when game build stayed the same
  const prevNewsSet = new Set(state.latestNewsUrls || []);
  const newlyPublishedNews = newsList.filter((n) => !prevNewsSet.has(n.url));

  if (isSameBuildAndManifest && !options.forceSnapshot) {
    let snapDirty = false;
    // Upgrade legacy pre-filter snapshot manifestHash so Cloudflare injected scripts never re-trigger
    if (previousSnap && previousSnap.manifestHash !== parsed.manifestHash) {
      previousSnap.manifestHash = parsed.manifestHash;
      previousSnap.inlineScripts = parsed.inlineScripts;
      previousSnap.indexHtmlHash = parsed.indexHtmlHash;
      snapDirty = true;
    }

    // In PC mode (non-CI), ensure missing CAS files are hydrated if user didn't cache them before
    if (downloadCas && !ciMode) {
      const casStats = await hydrateScriptsWithCas(parsed.scripts, store, {
        downloadMissing: true,
        concurrency: 10,
        onProgress: silentProgress
          ? null
          : ({ done, total }) => writeProgressLine(`กำลังแคชไฟล์โค้ด /cas/*.js ที่ยังไม่ครบ (${done}/${total})...`)
      });
      if (!silentProgress) clearProgressLine();
      if (casStats.downloaded > 0) {
        previousSnap.scripts = parsed.scripts;
        snapDirty = true;
      }
    }

    if (snapDirty && previousSnap) {
      store.saveSnapshot(previousSnap);
    }

    state.lastCheckedAt = new Date().toISOString();
    state.etags = nextEtags;
    state.latestManifestHash = parsed.manifestHash;
    state.latestNewsUrls = newsList.map((n) => n.url);
    store.saveState(state);

    return {
      status: newlyPublishedNews.length > 0 ? 'news-only' : 'unchanged',
      state,
      snapshot: previousSnap,
      newlyPublishedNews,
      diffReport: null
    };
  }

  // Hydrate /cas/*.js files:
  // - In CI mode: download ONLY hashes that changed between previousSnap and new build (fast & lightweight!)
  // - In local PC mode: download all missing hashes so full offline archive is always ready
  let casInfo = { totalUnique: parsed.scripts.length, missingBefore: 0, downloaded: 0, failed: 0 };
  if (downloadCas) {
    if (ciMode) {
      if (previousSnap) {
        const oldSet = new Set((previousSnap.scripts || []).map((s) => s.hash));
        const newSet = new Set(parsed.scripts.map((s) => s.hash));
        const changedNewScripts = parsed.scripts.filter((s) => !oldSet.has(s.hash));
        const changedOldScripts = (previousSnap.scripts || []).filter((s) => !newSet.has(s.hash));
        const toHydrate = [...changedNewScripts, ...changedOldScripts];
        if (toHydrate.length > 0) {
          casInfo = await hydrateScriptsWithCas(toHydrate, store, {
            downloadMissing: true,
            concurrency: 10,
            onProgress: silentProgress
              ? null
              : ({ done, total }) =>
                  writeProgressLine(`กำลังโหลดเฉพาะไฟล์ /cas/*.js ที่เปลี่ยน (${done}/${total})...`)
          });
          if (!silentProgress) clearProgressLine();
        }
      }
    } else {
      casInfo = await hydrateScriptsWithCas(parsed.scripts, store, {
        downloadMissing: true,
        concurrency: 10,
        onProgress: silentProgress
          ? null
          : ({ done, total }) =>
              writeProgressLine(`กำลังแคชไฟล์โค้ดเกม /cas/*.js (${done}/${total} ไฟล์ใหม่)...`)
      });
      if (!silentProgress) clearProgressLine();

      // Also on-demand hydrate any old changed hashes missing from local CAS (e.g. restored from slim snapshot)
      if (previousSnap) {
        const newSet = new Set(parsed.scripts.map((s) => s.hash));
        const missingOld = (previousSnap.scripts || []).filter(
          (s) => !newSet.has(s.hash) && !store.hasCas(s.hash)
        );
        if (missingOld.length > 0) {
          await hydrateScriptsWithCas(missingOld, store, { downloadMissing: true, concurrency: 10 });
        }
      }
    }
  }

  const snapshotId = store.allocateSnapshotId(activeBuild, parsed.manifestHash);
  const snapshot = {
    schemaVersion: 2,
    snapshotId,
    capturedAt: new Date().toISOString(),
    build: activeBuild,
    versionJsonBuild: versionData?.build || null,
    redirectBuild: rootData?.redirectBuild || null,
    metaBuild: parsed.metaBuild || null,
    version: versionData?.version || 'unknown',
    date: versionData?.date || null,
    force: Boolean(versionData?.force),
    note: versionData?.note || '',
    notes: versionData?.notes || [],
    onlineServer,
    onlineServerList: parseOnlineServerList(parsed.onlineServers, rootData?.onlineServer),
    domainMigrationMap: parsed.domainMigrationMap || {},
    newsUrl,
    newsList: newsList.slice(0, 30),
    indexHtmlHash: parsed.indexHtmlHash,
    manifestHash: parsed.manifestHash,
    scripts: parsed.scripts,
    inlineScripts: parsed.inlineScripts,
    stylesheets: parsed.stylesheets
  };

  store.saveSnapshot(snapshot);

  let diffReport = null;
  let reportPaths = null;
  let kind = 'baseline';

  if (previousSnap && previousSnap.snapshotId !== snapshot.snapshotId) {
    diffReport = compareSnapshots(previousSnap, snapshot, store, {
      watchKeywords: options.watchKeywords
    });
    kind = diffReport.patchKind === 'official' ? 'official' : 'silent';

    if (snapshot.newsUrl) {
      const article = await fetchNewsArticleText(snapshot.newsUrl).catch(() => ({ ok: false }));
      if (article && article.ok) {
        diffReport.to.newsArticle = article;
      }
    }

    if (options.useAi !== false && process.env.GEMINI_API_KEY) {
      if (!silentProgress) writeProgressLine('กำลังให้ Gemini AI วิเคราะห์เจาะลึกแพตช์เป็นหมวดหมู่...');
      const aiRes = await analyzePatchWithGemini(diffReport).catch((err) => ({
        ok: false,
        reason: err.message
      }));
      if (!silentProgress) clearProgressLine();
      if (aiRes && aiRes.ok) {
        diffReport.aiSummary = aiRes;
      }
    }

    const baseName = `diff_${previousSnap.snapshotId}_to_${snapshot.snapshotId}`;
    const mdPath = store.saveReport(`${baseName}.md`, generateMarkdownReport(diffReport));
    const htmlPath = store.saveReport(`${baseName}.html`, generateHtmlReport(diffReport));
    store.upsertTimelineEntry(buildTimelineEntry(diffReport, `${baseName}.html`, `${baseName}.md`));
    reportPaths = { mdPath, htmlPath };
  }

  const nextHistory = state.history.filter((h) => h.snapshotId !== snapshot.snapshotId);
  nextHistory.push({
    snapshotId: snapshot.snapshotId,
    build: snapshot.build,
    version: snapshot.version,
    date: snapshot.date,
    capturedAt: snapshot.capturedAt,
    force: snapshot.force,
    kind,
    scriptCount: snapshot.scripts.length,
    cssCount: snapshot.stylesheets.length,
    manifestHash: snapshot.manifestHash,
    newsUrl: snapshot.newsUrl
  });

  state.lastCheckedAt = new Date().toISOString();
  state.etags = nextEtags;
  state.latestSnapshotId = snapshot.snapshotId;
  state.latestBuild = snapshot.build;
  state.latestVersion = snapshot.version;
  state.latestOnlineServer = snapshot.onlineServer;
  state.latestManifestHash = snapshot.manifestHash;
  state.latestNewsUrls = newsList.map((n) => n.url);
  state.history = nextHistory;
  store.saveState(state);

  // Refresh reports/index.html whenever a new diff report is created
  if (reportPaths) {
    const allReports = store.listReports('.html');
    const timeline = store.loadTimeline();
    store.saveReport('index.html', generateReportsIndexHtml(allReports, state, timeline));
  }

  return {
    status: previousSnap ? 'changed' : 'baseline',
    kind,
    casInfo,
    state,
    snapshot,
    previousSnap,
    diffReport,
    reportPaths,
    newlyPublishedNews
  };
}

async function handleCheck(store, flags = {}) {
  const downloadCas = !flags['no-cas'];
  const ciMode = Boolean(flags.ci);
  const hashCss = !flags['no-css'];
  const webhookUrl = typeof flags.webhook === 'string' ? flags.webhook : process.env.DISCORD_WEBHOOK_URL || null;

  const result = await captureLiveSnapshot(store, {
    downloadCas,
    ciMode,
    hashCss,
    useEtags: false,
    useAi: !flags['no-ai'],
    watchKeywords: typeof flags.keywords === 'string' ? flags.keywords : process.env.DISCORD_WATCH_KEYWORDS || '',
    forceSnapshot: Boolean(flags.force)
  });

  if (result.status === 'baseline') {
    const snap = result.snapshot;
    console.log('');
    console.log(`${C.green}${C.bold}✅ บันทึกต้นฉบับแพตช์แรก (Baseline Snapshot) เรียบร้อยแล้ว!${C.reset}`);
    console.log(`   Version : ${C.bold}v${snap.version}${C.reset}  (Build: ${C.cyan}${snap.build}${C.reset})`);
    console.log(`   อัปเดต   : ${formatThaiTime(snap.date)}  ${snap.force ? `${C.red}[FORCE]${C.reset}` : ''}`);
    console.log(`   ไฟล์โค้ด : ${snap.scripts.length} JS modules (/cas/*.js) | ${snap.stylesheets.length} CSS files`);
    if (result.casInfo && !ciMode) {
      console.log(`   CAS Cache: ดาวน์โหลดเก็บไว้ ${result.casInfo.downloaded} ไฟล์ (พร้อมทำ Deep Diff ทันทีเมื่อแพตช์หน้ามา!)`);
    } else if (ciMode) {
      console.log(`   CI Mode  : เก็บเฉพาะ Manifest/Hash (จะโหลดเฉพาะไฟล์ /cas/*.js ที่เปลี่ยนตอนแพตช์หน้ามา)`);
    }
    if (snap.newsUrl) {
      console.log(`   ข่าวแพตช์ : ${C.cyan}${snap.newsUrl}${C.reset}`);
    }
    if (snap.notes.length > 0) {
      console.log(`\n   ${C.yellow}${C.bold}📋 Patch Notes ล่าสุด (${snap.notes.length} ข้อ):${C.reset}`);
      snap.notes.forEach((n) => console.log(`      • ${n}`));
    }
    return result;
  }

  if (result.status === 'unchanged' || result.status === 'unchanged-304') {
    const snap = result.snapshot || store.loadSnapshot(result.state.latestSnapshotId);
    console.log('');
    console.log(
      `${C.green}✓ ยังไม่มีแพตช์ใหม่${C.reset} — ล่าสุดยังคงเป็น ${C.bold}v${snap?.version || result.state.latestVersion}${C.reset} (${C.cyan}${snap?.build || result.state.latestBuild}${C.reset})`
    );
    console.log(`  ${C.dim}ตรวจเมื่อ: ${formatThaiTime(result.state.lastCheckedAt)}${C.reset}`);
    return result;
  }

  if (result.status === 'news-only') {
    console.log('');
    console.log(`${C.cyan}${C.bold}📰 พบประกาศข่าวแพตช์ใหม่บน nightcamp.app/news!${C.reset}`);
    for (const art of result.newlyPublishedNews) {
      console.log(`   • ${C.cyan}${art.url}${C.reset} (${formatThaiTime(art.lastmod)})`);
    }
    console.log(`  ${C.dim}(ตัวเกมยังคงเป็น Build ${result.state.latestBuild})${C.reset}`);
    if (webhookUrl) {
      try {
        await sendDiscordNewsWebhook(webhookUrl, result.newlyPublishedNews, result.state);
        console.log(`  ${C.magenta}📣 ส่งแจ้งเตือนข่าวใหม่เข้า Discord Webhook เรียบร้อยแล้ว${C.reset}`);
      } catch (err) {
        console.error(`  ${C.red}⚠ ส่ง Discord Webhook ไม่สำเร็จ: ${err.message}${C.reset}`);
      }
    }
    return result;
  }

  if (result.status === 'changed' && result.diffReport) {
    process.stdout.write('\x07'); // terminal bell alert
    printDiffConsole(result.diffReport, { full: Boolean(flags.full), filter: flags.filter || null });
    if (result.reportPaths) {
      console.log(`  ${C.green}💾 บันทึกรายงาน Markdown :${C.reset} ${result.reportPaths.mdPath}`);
      console.log(`  ${C.green}🌐 บันทึกรายงาน HTML     :${C.reset} ${result.reportPaths.htmlPath}`);
      if (flags.open) {
        openFileInBrowser(result.reportPaths.htmlPath);
      }
    }
    if (webhookUrl) {
      try {
        await sendDiscordWebhook(webhookUrl, result.diffReport, buildCiReportLinks(result.reportPaths));
        console.log(`  ${C.magenta}📣 ส่งแจ้งเตือนเข้า Discord Webhook เรียบร้อยแล้ว${C.reset}`);
      } catch (err) {
        console.error(`  ${C.red}⚠ ส่ง Discord Webhook ไม่สำเร็จ: ${err.message}${C.reset}`);
      }
    }
  }

  return result;
}

function resolveGitCommand() {
  if (process.platform !== 'win32') return 'git';
  try {
    const out = execFileSync('where.exe', ['git'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000
    });
    const candidates = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const exe = candidates.find((p) => p.toLowerCase().endsWith('.exe'));
    if (exe) return exe;
    const cmdShim = candidates.find((p) => p.toLowerCase().endsWith('.cmd') || p.toLowerCase().endsWith('.bat'));
    if (cmdShim && fs.existsSync(cmdShim)) {
      const content = fs.readFileSync(cmdShim, 'utf8');
      const m = content.match(/"([^"]+git\.exe)"/i);
      if (m && fs.existsSync(m[1])) return m[1];
    }
  } catch {
    // ignore and fall back to 'git'
  }
  return 'git';
}

function tryAutoPushReports(repoDir, label) {
  const pushToken = (process.env.GITHUB_PUSH_TOKEN || '').trim();
  const sanitizeErr = (msg) => {
    let text = String(msg || '');
    if (pushToken) text = text.split(pushToken).join('[REDACTED]');
    return text.replace(/basic\s+[A-Za-z0-9+/=]+/gi, 'basic [REDACTED]');
  };

  try {
    const gitBin = resolveGitCommand();
    const safeDirArg = ['-c', `safe.directory=${repoDir.replace(/\\/g, '/')}`];
    const opts = { cwd: repoDir, stdio: 'pipe', timeout: 60000 };

    execFileSync(gitBin, [...safeDirArg, 'add', '--', 'patch-data/state.json', 'patch-data/snapshots', 'patch-data/reports'], opts);
    const staged = execFileSync(gitBin, [...safeDirArg, 'diff', '--cached', '--name-only'], { ...opts, encoding: 'utf8' }).trim();
    if (!staged) return false;

    const gitName = (process.env.GIT_AUTHOR_NAME || 'Not1fy').trim();
    const gitEmail = (process.env.GIT_AUTHOR_EMAIL || 'Not1fy@users.noreply.github.com').trim();
    execFileSync(
      gitBin,
      [...safeDirArg, '-c', `user.name=${gitName}`, '-c', `user.email=${gitEmail}`, 'commit', '-m', `chore(patch): detect Night Camp ${label} [skip ci]`],
      opts
    );

    const pushArgs = [...safeDirArg];
    if (pushToken) {
      const basicAuth = Buffer.from(`x-access-token:${pushToken}`, 'utf8').toString('base64');
      pushArgs.push('-c', `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basicAuth}`);
    }
    pushArgs.push('push', 'origin', 'main');

    execFileSync(gitBin, pushArgs, {
      ...opts,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
    });
    return true;
  } catch (err) {
    console.error(`  ${C.yellow}⚠ Auto-push ไปยัง GitHub ไม่สำเร็จ: ${sanitizeErr(err.message)}${C.reset}`);
    return false;
  }
}

async function handleWatch(store, flags = {}, options = {}) {
  const intervalSec = Math.max(15, Math.min(3600, Number(flags.interval) || Number(process.env.WATCH_INTERVAL_SECONDS) || 60));
  const downloadCas = !flags['no-cas'];
  const hashCss = !flags['no-css'];
  const autoPush = Boolean(flags['auto-push'] || String(process.env.AUTO_PUSH_REPORTS || '').toLowerCase() === 'true');
  const webhookUrl = typeof flags.webhook === 'string' ? flags.webhook : process.env.DISCORD_WEBHOOK_URL || null;
  const watchKeywords = typeof flags.keywords === 'string' ? flags.keywords : process.env.DISCORD_WATCH_KEYWORDS || '';
  const returnToMenuOnSigint = Boolean(options.returnToMenuOnSigint);

  console.log('');
  console.log(`${C.cyan}${C.bold}👀 เริ่มโหมดเฝ้าแพตช์ Night Camp อัตโนมัติ (เช็คทุก ${intervalSec} วินาที)${C.reset}`);
  console.log(`   ${C.dim}ประหยัดเน็ตด้วย ETag (If-None-Match) | กด Ctrl+C เพื่อหยุด${C.reset}`);
  if (webhookUrl) {
    console.log(`   ${C.magenta}Discord Webhook : เปิดใช้งาน ✅${C.reset}`);
  }
  if (process.env.GEMINI_API_KEY) {
    console.log(`   ${C.magenta}Gemini AI       : เปิดใช้งาน ✅${C.reset}`);
  }
  if (watchKeywords) {
    console.log(`   ${C.yellow}Watchlist       : ${watchKeywords}${C.reset}`);
  }
  if (autoPush) {
    console.log(`   ${C.cyan}Auto-Push Pages : เปิดใช้งาน ✅ (อัปเดต GitHub Pages อัตโนมัติเมื่อเจอแพตช์)${C.reset}`);
  }

  // Ensure baseline exists first
  if (!store.getState().latestSnapshotId) {
    await handleCheck(store, flags);
  }

  let stopped = false;
  let timer = null;
  let resolveStop = null;

  const stopPromise = new Promise((resolve) => {
    resolveStop = resolve;
  });

  const onSigInt = () => {
    if (stopped) return;
    stopped = true;
    if (timer) clearTimeout(timer);
    clearProgressLine();
    console.log(`\n${C.yellow}⏹ หยุดโหมดเฝ้าแพตช์แล้ว${C.reset}`);
    if (resolveStop) resolveStop();
  };

  process.once('SIGINT', onSigInt);
  process.once('SIGTERM', onSigInt);

  let lastHeartbeatAt = 0;
  let consecutiveErrors = 0;
  let lastErrorLogAt = 0;
  const HEARTBEAT_LOG_MS = 10 * 60 * 1000; // 10 minutes for non-TTY daemon logs
  const SILENT_SPAM_WINDOW_MS = 15 * 60 * 1000;
  const recentSilentByBuild = new Map(); // "version|build" -> timestamps[]

  function isSilentSpamBlocked(diffReport) {
    if (!diffReport || diffReport.patchKind !== 'silent') return false;
    const s = diffReport.summary || {};
    const zeroRealDiff =
      (s.modifiedScripts || 0) === 0 &&
      (s.addedScripts || 0) === 0 &&
      (s.removedScripts || 0) === 0 &&
      (s.modifiedCss || 0) === 0 &&
      (s.addedCss || 0) === 0 &&
      (s.removedCss || 0) === 0 &&
      !diffReport.buildChanged &&
      !diffReport.serverChanged;
    if (zeroRealDiff) return true;

    const key = `${diffReport.to?.version || ''}|${diffReport.to?.build || ''}`;
    const now = Date.now();
    const recent = (recentSilentByBuild.get(key) || []).filter((ts) => now - ts < SILENT_SPAM_WINDOW_MS);
    recent.push(now);
    recentSilentByBuild.set(key, recent);
    return recent.length > 2;
  }

  async function tick() {
    if (stopped) return;
    const nowStr = new Date().toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok' });
    try {
      const res = await captureLiveSnapshot(store, {
        downloadCas,
        hashCss,
        useEtags: true,
        useAi: !flags['no-ai'],
        watchKeywords,
        silentProgress: true
      });

      if (consecutiveErrors > 0) {
        console.log(`[${nowStr}] ✅ กลับมาเชื่อมต่อ play.nightcamp.app ได้ปกติแล้ว! (หลังขัดข้อง ${consecutiveErrors} รอบ)`);
        consecutiveErrors = 0;
        lastErrorLogAt = 0;
      }

      if (res.status === 'changed' && res.diffReport) {
        clearProgressLine();
        if (isSilentSpamBlocked(res.diffReport)) {
          console.warn(
            `${C.yellow}[${nowStr}] 🛡 Anti-Spam Guard: ข้ามการส่ง Discord/Auto-Push สำหรับ Silent Change ซ้ำบน ${res.diffReport.to?.build} (ไม่พบไฟล์ JS/CSS เปลี่ยนแปลงจริงหรือเกินโควต้า)${C.reset}`
          );
        } else {
          process.stdout.write('\x07');
          printDiffConsole(res.diffReport, { full: false });
          if (res.reportPaths) {
            console.log(`  ${C.green}🌐 HTML Report:${C.reset} ${res.reportPaths.htmlPath}`);
            if (flags.open) openFileInBrowser(res.reportPaths.htmlPath);
          }
          if (autoPush) {
            const pushed = tryAutoPushReports(
              path.dirname(store.dataDir),
              `v${res.snapshot.version} (${res.snapshot.build})`
            );
            if (pushed) {
              console.log(`  ${C.cyan}☁️ Push รายงานขึ้น GitHub Pages เรียบร้อยแล้ว${C.reset}`);
            }
          }
          if (webhookUrl) {
            try {
              await sendDiscordWebhook(webhookUrl, res.diffReport, buildCiReportLinks(res.reportPaths));
              console.log(`  ${C.magenta}📣 ส่งแจ้งเตือนเข้า Discord Webhook แล้ว${C.reset}`);
            } catch (err) {
              console.error(`  ${C.red}⚠ Webhook Error: ${err.message}${C.reset}`);
            }
          }
        }
      } else if (res.status === 'news-only') {
        clearProgressLine();
        process.stdout.write('\x07');
        console.log(`\n${C.cyan}[${nowStr}] 📰 พบข่าวแพตช์ใหม่:${C.reset}`);
        res.newlyPublishedNews.forEach((a) => console.log(`   • ${a.url}`));
        if (autoPush) {
          tryAutoPushReports(path.dirname(store.dataDir), 'news update');
        }
        if (webhookUrl) {
          try {
            await sendDiscordNewsWebhook(webhookUrl, res.newlyPublishedNews, res.state);
            console.log(`  ${C.magenta}📣 ส่งแจ้งเตือนข่าวใหม่เข้า Discord Webhook แล้ว${C.reset}`);
          } catch (err) {
            console.error(`  ${C.red}⚠ Webhook Error: ${err.message}${C.reset}`);
          }
        }
      } else {
        const st = res.state;
        const tag = res.status === 'unchanged-304' ? '304 Not Modified' : 'No Change';
        if (process.stdout.isTTY) {
          writeProgressLine(
            `${C.dim}[${nowStr}] เช็คแล้ว (${tag}) | ล่าสุด v${st.latestVersion} (${st.latestBuild}) | รอ ${intervalSec}s...${C.reset}`
          );
        } else {
          const nowMs = Date.now();
          if (nowMs - lastHeartbeatAt >= HEARTBEAT_LOG_MS) {
            lastHeartbeatAt = nowMs;
            console.log(
              `[${nowStr}] ✓ เช็คแล้ว (${tag}) | ล่าสุด v${st.latestVersion} (${st.latestBuild}) | เช็คทุก ${intervalSec}s`
            );
          }
        }
      }
    } catch (err) {
      clearProgressLine();
      consecutiveErrors++;
      const nowMs = Date.now();
      if (process.stdout.isTTY || consecutiveErrors === 1 || nowMs - lastErrorLogAt >= HEARTBEAT_LOG_MS) {
        lastErrorLogAt = nowMs;
        const suffix = consecutiveErrors > 1 ? ` (ต่อเนื่อง ${consecutiveErrors} รอบ — ลดการพิมพ์ซ้ำทุก 10 นาที)` : '';
        console.error(`${C.red}[${nowStr}] ⚠ เช็คไม่สำเร็จ (จะลองใหม่รอบหน้า): ${err.message}${suffix}${C.reset}`);
      }
    }

    if (!stopped) {
      timer = setTimeout(tick, intervalSec * 1000);
    }
  }

  await tick();
  await stopPromise;
  process.removeListener('SIGINT', onSigInt);
  process.removeListener('SIGTERM', onSigInt);
  if (!returnToMenuOnSigint) {
    process.exit(0);
  }
}

function handleDiff(store, rest = [], flags = {}) {
  const snaps = store.listSnapshots();
  if (snaps.length < 2) {
    console.log('');
    console.log(`${C.yellow}ℹ ตอนนี้มี Snapshot เพียง ${snaps.length} รายการ (ต้องมีอย่างน้อย 2 Build จึงจะเทียบ Diff ได้)${C.reset}`);
    console.log(`  ${C.dim}ระบบได้เก็บ Build ปัจจุบันไว้เป็นต้นฉบับแล้ว เมื่อเกมออกแพตช์หน้าค่อยรัน Check หรือ Watch ระบบจะเทียบให้อัตโนมัติทันที!${C.reset}`);
    return null;
  }

  const fromId = rest[0] || snaps[snaps.length - 2].snapshotId;
  const toId = rest[1] || snaps[snaps.length - 1].snapshotId;

  const oldSnap = store.loadSnapshot(fromId);
  const newSnap = store.loadSnapshot(toId);
  if (!oldSnap) throw new Error(`ไม่พบ Snapshot ต้นทาง: ${fromId}`);
  if (!newSnap) throw new Error(`ไม่พบ Snapshot ปลายทาง: ${toId}`);

  const diffReport = compareSnapshots(oldSnap, newSnap, store);
  const baseName = `diff_${oldSnap.snapshotId}_to_${newSnap.snapshotId}`;
  const mdPath = store.saveReport(`${baseName}.md`, generateMarkdownReport(diffReport));
  const htmlPath = store.saveReport(`${baseName}.html`, generateHtmlReport(diffReport));

  printDiffConsole(diffReport, {
    full: Boolean(flags.full),
    filter: typeof flags.filter === 'string' ? flags.filter : null
  });
  console.log(`  ${C.green}💾 Markdown :${C.reset} ${mdPath}`);
  console.log(`  ${C.green}🌐 HTML     :${C.reset} ${htmlPath}`);

  if (flags.open) {
    openFileInBrowser(htmlPath);
    console.log(`  ${C.cyan}↗ เปิดรายงานในเบราว์เซอร์แล้ว${C.reset}`);
  }
  return { diffReport, mdPath, htmlPath };
}

async function handleRebuild(store, flags = {}) {
  const snaps = store.listSnapshots();
  if (snaps.length < 2) {
    console.log(`${C.yellow}ℹ ต้องมีอย่างน้อย 2 Snapshot เพื่อสร้าง Timeline และรายงานใหม่ครับ${C.reset}`);
    return [];
  }

  const useAi = !flags['no-ai'] && Boolean(process.env.GEMINI_API_KEY);
  const watchKeywords = typeof flags.keywords === 'string' ? flags.keywords : process.env.DISCORD_WATCH_KEYWORDS || '';
  const maxPairs = Number(flags.limit) > 0 ? Number(flags.limit) : snaps.length - 1;
  const startIdx = Math.max(1, snaps.length - maxPairs);

  console.log(`${C.cyan}${C.bold}🔄 กำลังสร้างรายงาน v3.0 และ Daily Timeline ใหม่ (${snaps.length - startIdx} แพตช์ | AI: ${useAi ? 'ON' : 'OFF'})...${C.reset}`);

  const rebuilt = [];
  for (let i = startIdx; i < snaps.length; i++) {
    const oldSnap = store.loadSnapshot(snaps[i - 1].snapshotId);
    const newSnap = store.loadSnapshot(snaps[i].snapshotId);
    if (!oldSnap || !newSnap) continue;

    const label = `${oldSnap.snapshotId} (v${oldSnap.version}) -> ${newSnap.snapshotId} (v${newSnap.version})`;
    console.log(`\n  ${C.cyan}▸${C.reset} กำลังวิเคราะห์ ${C.bold}${label}${C.reset}...`);

    const diffReport = compareSnapshots(oldSnap, newSnap, store, { watchKeywords });
    if (useAi) {
      const aiRes = await analyzePatchWithGemini(diffReport).catch((err) => ({ ok: false, reason: err.message }));
      if (aiRes && aiRes.ok) {
        diffReport.aiSummary = aiRes;
        console.log(
          `    ${C.green}✓ AI (${aiRes.model}):${C.reset} ${aiRes.headline} (${(aiRes.categories || []).length} หมวด, ${(aiRes.hiddenChanges || []).length} แอบแก้ลับ)`
        );
      } else {
        console.log(`    ${C.yellow}⚠ AI skipped/failed:${C.reset} ${aiRes?.reason || 'unknown'}`);
      }
    }

    const baseName = `diff_${oldSnap.snapshotId}_to_${newSnap.snapshotId}`;
    const mdPath = store.saveReport(`${baseName}.md`, generateMarkdownReport(diffReport));
    const htmlPath = store.saveReport(`${baseName}.html`, generateHtmlReport(diffReport));
    store.upsertTimelineEntry(buildTimelineEntry(diffReport, `${baseName}.html`, `${baseName}.md`));
    console.log(
      `    ${C.dim}Files: ${diffReport.summary.modifiedScripts} mod / +${diffReport.summary.addedScripts} add | Tweaks: ${diffReport.datamine.numericTweaks.length} | DevComments: ${diffReport.datamine.devComments.length} | Assets: ${diffReport.datamine.newImages.length}${C.reset}`
    );
    rebuilt.push({ diffReport, mdPath, htmlPath });
  }

  const state = store.getState();
  const allReports = store.listReports('.html');
  const timeline = store.loadTimeline();
  const indexPath = store.saveReport('index.html', generateReportsIndexHtml(allReports, state, timeline));
  console.log(`\n${C.green}${C.bold}✅ อัปเดต Daily Timeline เรียบร้อยแล้ว:${C.reset} ${indexPath}`);
  return rebuilt;
}

function handleHistory(store) {
  const snaps = store.listSnapshots();
  const casStats = store.getCasCacheStats();

  console.log('');
  console.log(`${C.cyan}${C.bold}📚 ประวัติ Build / Snapshot ในเครื่อง (${snaps.length} รายการ)${C.reset}`);
  console.log(`   ${C.dim}CAS Cache: ${casStats.fileCount} ไฟล์ (${formatBytes(casStats.totalBytes)})${C.reset}`);
  console.log(`${C.cyan}${'─'.repeat(72)}${C.reset}`);

  if (snaps.length === 0) {
    console.log(`  ${C.dim}(ยังไม่มี Snapshot — กด [1] หรือรัน npm run patch:check เพื่อเก็บต้นฉบับแรก)${C.reset}`);
    return;
  }

  snaps.forEach((s, i) => {
    const num = String(i + 1).padStart(2, ' ');
    console.log(
      `  ${C.bold}${num}.${C.reset} ${C.green}v${s.version}${C.reset}  ${C.cyan}${s.snapshotId}${C.reset}  ${C.dim}(${s.scriptCount} JS / ${s.cssCount} CSS) | ${formatThaiTime(s.date || s.capturedAt)}${C.reset}`
    );
    if (s.newsUrl) {
      console.log(`      ${C.dim}News: ${s.newsUrl}${C.reset}`);
    }
  });
}

async function handleNews(flags = {}) {
  const limit = Math.max(1, Math.min(50, Number(flags.limit) || 12));
  writeProgressLine('กำลังดึงข้อมูลจาก version.json และ nightcamp.app/sitemap.xml...');
  const [verRes, newsRes] = await Promise.all([
    fetchVersionJson(null),
    fetchNewsSitemap(null)
  ]);
  clearProgressLine();

  const ver = verRes.data;
  const news = newsRes.news || [];

  console.log('');
  console.log(`${C.cyan}${C.bold}📰 Night Camp — ประกาศแพตช์ล่าสุด (v${ver.version} / ${ver.build})${C.reset}`);
  console.log(`   ${C.dim}อัปเดตเมื่อ: ${formatThaiTime(ver.date)} | Force Reload: ${ver.force ? 'Yes' : 'No'}${C.reset}`);
  console.log(`${C.cyan}${'─'.repeat(72)}${C.reset}`);

  if (ver.notes.length > 0) {
    console.log(`  ${C.yellow}${C.bold}สรุป Patch Notes ในเกม:${C.reset}`);
    ver.notes.forEach((n) => console.log(`   • ${n}`));
  }

  console.log(`\n  ${C.bold}🔗 ลิงก์บทความประกาศแพตช์บน nightcamp.app/news (${Math.min(limit, news.length)} จาก ${news.length}):${C.reset}`);
  for (const item of news.slice(0, limit)) {
    console.log(`   • ${C.cyan}${item.url}${C.reset}  ${C.dim}(${formatThaiTime(item.lastmod)})${C.reset}`);
  }
}

function handleOpenLatestReport(store) {
  const htmlReports = store.listReports('.html').filter((r) => r.name !== 'index.html');
  if (htmlReports.length === 0) {
    console.log('');
    console.log(`${C.yellow}ℹ ยังไม่มีไฟล์รายงาน Diff (HTML) ในเครื่องครับ${C.reset}`);
    console.log(`  ${C.dim}รายงานจะถูกสร้างอัตโนมัติทันทีเมื่อตรวจพบแพตช์ใหม่หรือสั่ง Diff ระหว่าง 2 Build${C.reset}`);
    return false;
  }
  const latest = htmlReports[0];
  openFileInBrowser(latest.fullPath);
  console.log(`\n${C.green}🌐 เปิดรายงานล่าสุดในเบราว์เซอร์แล้ว:${C.reset} ${latest.fullPath}`);
  return true;
}

async function handleTestWebhook(store, flags = {}) {
  const webhookUrl = typeof flags.webhook === 'string' ? flags.webhook : process.env.DISCORD_WEBHOOK_URL || null;
  if (!webhookUrl) {
    throw new Error('กรุณาระบุ --webhook <url> หรือตั้งค่า Environment Variable DISCORD_WEBHOOK_URL');
  }
  await sendDiscordTestWebhook(webhookUrl, store.getState());
  console.log(`${C.green}✅ ส่งข้อความทดสอบเข้า Discord Webhook เรียบร้อยแล้ว!${C.reset}`);
}

function printHelp() {
  console.log(`
${C.cyan}${C.bold}🏕️  Night Camp Patch Detector & Deep Diff CLI${C.reset}

${C.bold}วิธีใช้ง่ายที่สุด (เมนูภาษาไทย ไม่ต้องจำคำสั่ง):${C.reset}
  ${C.green}npm run patch${C.reset}

${C.bold}คำสั่งลัดโดยตรง:${C.reset}
  npm run patch:check              เช็คแพตช์ใหม่ 1 ครั้ง + เก็บ Snapshot + Deep Diff
  npm run patch:watch              เฝ้าแพตช์อัตโนมัติต่อเนื่อง (ทุก 60 วินาที)
  npm run patch:diff               เทียบ Deep Diff ระหว่าง 2 Build ล่าสุด
  npm run patch:news               ดูประกาศ Patch Notes และลิงก์ข่าวทั้งหมด
  npm run patch:history            ดูประวัติ Build / Snapshot ที่เก็บไว้ในเครื่อง

${C.bold}ตัวเลือกเสริม (Flags):${C.reset}
  --interval <วินาที>              ปรับความถี่ในโหมด watch (เช่น --interval 30)
  --filter <คำค้น>                 กรองผล diff เฉพาะเรื่อง (เช่น --filter skill)
  --full                           แสดง Diff โค้ดครบทุกบรรทัดบน Terminal
  --open                           เปิดรายงาน HTML Visual Diff ในเบราว์เซอร์ทันที
  --no-cas                         ข้ามการแคชไฟล์ /cas/*.js
  --webhook <discord_webhook_url>  ส่งแจ้งเตือนเข้า Discord (หรือตั้ง env DISCORD_WEBHOOK_URL)
`);
}

function askLine(rl, prompt) {
  return new Promise((resolve) => {
    rl.question(prompt, (ans) => resolve(String(ans || '').trim()));
  });
}

async function runInteractiveMenu(store) {
  let rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    let running = true;
    while (running) {
      const state = store.getState();
      const snaps = store.listSnapshots();
      const casStats = store.getCasCacheStats();
      const reports = store.listReports('.html');

      console.log('');
      console.log(`${C.cyan}╔══════════════════════════════════════════════════════════════╗${C.reset}`);
      console.log(`${C.cyan}║${C.reset}   ${C.bold}🏕️  Night Camp Patch Detector & Deep Diff (v1.0)${C.reset}         ${C.cyan}║${C.reset}`);
      console.log(`${C.cyan}╠══════════════════════════════════════════════════════════════╣${C.reset}`);
      if (state.latestBuild) {
        console.log(
          `${C.cyan}║${C.reset}  ล่าสุด : ${C.green}${C.bold}v${state.latestVersion}${C.reset} (${C.cyan}${state.latestBuild}${C.reset})`
        );
        console.log(
          `${C.cyan}║${C.reset}  ข้อมูล : ${snaps.length} Snapshots | ${casStats.fileCount} ไฟล์โค้ด (${formatBytes(casStats.totalBytes)}) | ${reports.length} รายงาน HTML`
        );
      } else {
        console.log(
          `${C.cyan}║${C.reset}  ${C.yellow}ยังไม่มีข้อมูลต้นฉบับ — แนะนำกด [1] เพื่อเก็บแพตช์ปัจจุบันก่อนครับ${C.reset}`
        );
      }
      console.log(`${C.cyan}╠══════════════════════════════════════════════════════════════╣${C.reset}`);
      console.log(`${C.cyan}║${C.reset}  ${C.bold}[1]${C.reset} เช็คแพตช์ใหม่เดี๋ยวนี้ (Check Now & เก็บต้นฉบับ)`);
      console.log(`${C.cyan}║${C.reset}  ${C.bold}[2]${C.reset} เปิดเฝ้าแพตช์อัตโนมัติ (Watch Mode แบบ Real-time)`);
      console.log(`${C.cyan}║${C.reset}  ${C.bold}[3]${C.reset} ดู Deep Diff เปรียบเทียบโค้ดแพตช์ (Terminal + ค้นหาได้)`);
      console.log(`${C.cyan}║${C.reset}  ${C.bold}[4]${C.reset} ดูประกาศ Patch Notes & ลิงก์ข่าวทั้งหมด`);
      console.log(`${C.cyan}║${C.reset}  ${C.bold}[5]${C.reset} ดูประวัติ Build / Snapshot ที่เก็บไว้ในเครื่อง`);
      console.log(`${C.cyan}║${C.reset}  ${C.bold}[6]${C.reset} เปิดรายงาน Visual Diff (HTML) ล่าสุดในเบราว์เซอร์`);
      console.log(`${C.cyan}║${C.reset}  ${C.bold}[0]${C.reset} ออกจากโปรแกรม`);
      console.log(`${C.cyan}╚══════════════════════════════════════════════════════════════╝${C.reset}`);

      const choice = await askLine(rl, `\n${C.bold}เลือกเมนู (0-6): ${C.reset}`);

      try {
        switch (choice) {
          case '1':
            await handleCheck(store, {});
            break;
          case '2': {
            const secInput = await askLine(
              rl,
              `${C.dim}ให้เช็คทุกกี่วินาที? (กด Enter เพื่อใช้ค่าเริ่มต้น 60 วิ): ${C.reset}`
            );
            const interval = Number(secInput) >= 15 ? Number(secInput) : 60;
            rl.close();
            await handleWatch(store, { interval }, { returnToMenuOnSigint: true });
            rl = readline.createInterface({ input: process.stdin, output: process.stdout });
            break;
          }
          case '3': {
            const kw = await askLine(
              rl,
              `${C.dim}พิมพ์คำค้นหาเฉพาะระบบ เช่น skill, boss, drop (หรือกด Enter ดูทั้งหมด): ${C.reset}`
            );
            handleDiff(store, [], { filter: kw || null });
            break;
          }
          case '4':
            await handleNews({});
            break;
          case '5':
            handleHistory(store);
            break;
          case '6':
            handleOpenLatestReport(store);
            break;
          case '0':
          case 'q':
          case 'exit':
            running = false;
            console.log(`${C.dim}ปิดโปรแกรมเรียบร้อยครับ${C.reset}`);
            break;
          default:
            console.log(`${C.yellow}กรุณาพิมพ์ตัวเลข 0 ถึง 6 ครับ${C.reset}`);
        }
      } catch (err) {
        console.error(`\n${C.red}❌ เกิดข้อผิดพลาด: ${err.message}${C.reset}`);
      }
    }
  } finally {
    rl.close();
  }
}

async function main() {
  const { command, rest, flags } = parseCliArgs(process.argv);
  const store = new PatchStore(typeof flags['data-dir'] === 'string' ? flags['data-dir'] : undefined);

  if (!command) {
    if (!process.stdin.isTTY) {
      printHelp();
      return;
    }
    await runInteractiveMenu(store);
    return;
  }

  switch (command) {
    case 'menu':
      await runInteractiveMenu(store);
      break;
    case 'check':
      await handleCheck(store, flags);
      break;
    case 'snapshot':
      await handleCheck(store, { ...flags, force: true });
      break;
    case 'watch':
      await handleWatch(store, flags);
      break;
    case 'diff':
      handleDiff(store, rest, flags);
      break;
    case 'rebuild':
      await handleRebuild(store, flags);
      break;
    case 'history':
      handleHistory(store);
      break;
    case 'news':
      await handleNews(flags);
      break;
    case 'open':
      handleOpenLatestReport(store);
      break;
    case 'test-webhook':
      await handleTestWebhook(store, flags);
      break;
    case 'help':
    case '--help':
    case '-h':
      printHelp();
      break;
    default:
      console.error(`${C.red}ไม่รู้จักคำสั่ง "${command}"${C.reset}`);
      printHelp();
      process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`${C.red}Fatal Error: ${err.message}${C.reset}`);
    process.exit(1);
  });
}

module.exports = {
  main,
  parseCliArgs,
  captureLiveSnapshot,
  handleCheck,
  handleDiff,
  handleHistory,
  handleNews
};
