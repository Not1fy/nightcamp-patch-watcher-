'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_DATA_DIR = path.join(__dirname, '..', 'patch-data');
const SAFE_HASH_RE = /^[a-f0-9]{6,64}$/i;
const SAFE_ID_RE = /^[a-zA-Z0-9._-]+$/;

function atomicWriteFileSync(filePath, content, createBackup = false) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');

  if (createBackup && fs.existsSync(filePath)) {
    try {
      fs.copyFileSync(filePath, `${filePath}.backup`);
    } catch {
      // ignore backup copy failure so primary atomic rename still proceeds
    }
  }

  fs.renameSync(tmpPath, filePath);
}

function defaultState() {
  return {
    schemaVersion: 1,
    lastCheckedAt: null,
    etags: {
      versionJson: null,
      rootHtml: null,
      sitemapXml: null
    },
    latestSnapshotId: null,
    latestBuild: null,
    latestVersion: null,
    latestOnlineServer: null,
    latestManifestHash: null,
    latestNewsUrls: [],
    history: []
  };
}

class PatchStore {
  constructor(dataDir = DEFAULT_DATA_DIR) {
    this.dataDir = path.resolve(dataDir);
    this.snapshotsDir = path.join(this.dataDir, 'snapshots');
    this.casDir = path.join(this.dataDir, 'cas');
    this.reportsDir = path.join(this.dataDir, 'reports');
    this.statePath = path.join(this.dataDir, 'state.json');
    this.timelinePath = path.join(this.reportsDir, 'timeline.json');

    fs.mkdirSync(this.snapshotsDir, { recursive: true });
    fs.mkdirSync(this.casDir, { recursive: true });
    fs.mkdirSync(this.reportsDir, { recursive: true });
  }

  sanitizeId(raw) {
    const cleaned = String(raw || '')
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 120);
    if (!cleaned || cleaned === '.' || cleaned === '..' || !SAFE_ID_RE.test(cleaned)) {
      throw new Error(`Invalid snapshot/report identifier: ${raw}`);
    }
    return cleaned;
  }

  sanitizeHash(hash) {
    const cleaned = String(hash || '').trim().toLowerCase();
    if (!SAFE_HASH_RE.test(cleaned)) {
      throw new Error(`Invalid CAS hash: ${hash}`);
    }
    return cleaned;
  }

  getState() {
    const base = defaultState();
    const candidates = [this.statePath, `${this.statePath}.backup`];
    for (const filePath of candidates) {
      if (!fs.existsSync(filePath)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          return {
            ...base,
            ...parsed,
            etags: {
              ...base.etags,
              ...(parsed.etags || {})
            },
            latestNewsUrls: Array.isArray(parsed.latestNewsUrls) ? parsed.latestNewsUrls : [],
            history: Array.isArray(parsed.history) ? parsed.history : []
          };
        }
      } catch {
        // try backup if primary JSON is corrupted
      }
    }
    return base;
  }

  saveState(state) {
    const merged = {
      ...defaultState(),
      ...(state || {}),
      etags: {
        ...defaultState().etags,
        ...(state?.etags || {})
      },
      latestNewsUrls: Array.isArray(state?.latestNewsUrls) ? state.latestNewsUrls : [],
      history: Array.isArray(state?.history) ? state.history : []
    };
    atomicWriteFileSync(this.statePath, `${JSON.stringify(merged, null, 2)}\n`, true);
    return merged;
  }

  allocateSnapshotId(build, manifestHash) {
    const baseId = this.sanitizeId(build || `build-${Date.now()}`);
    const existingPath = path.join(this.snapshotsDir, `${baseId}.json`);
    if (!fs.existsSync(existingPath)) {
      return baseId;
    }
    try {
      const existing = JSON.parse(fs.readFileSync(existingPath, 'utf8'));
      if (existing && existing.manifestHash === manifestHash) {
        return baseId;
      }
    } catch {
      // fall through to disambiguated ID
    }
    const shortHash = String(manifestHash || Date.now().toString(16)).slice(0, 8);
    return this.sanitizeId(`${baseId}__${shortHash}`);
  }

  saveSnapshot(snapshot) {
    if (!snapshot || !snapshot.snapshotId) {
      throw new Error('Snapshot must include snapshotId');
    }
    const safeId = this.sanitizeId(snapshot.snapshotId);
    const outPath = path.join(this.snapshotsDir, `${safeId}.json`);
    atomicWriteFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`, true);
    return outPath;
  }

  loadSnapshot(snapshotId) {
    const safeId = this.sanitizeId(snapshotId);
    const targetPath = path.join(this.snapshotsDir, `${safeId}.json`);
    const candidates = [targetPath, `${targetPath}.backup`];
    for (const filePath of candidates) {
      if (!fs.existsSync(filePath)) continue;
      try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
      } catch {
        // fallback to backup
      }
    }
    return null;
  }

  listSnapshots() {
    if (!fs.existsSync(this.snapshotsDir)) return [];
    const files = fs
      .readdirSync(this.snapshotsDir)
      .filter((f) => f.endsWith('.json') && !f.endsWith('.backup'));

    const items = [];
    for (const file of files) {
      const fullPath = path.join(this.snapshotsDir, file);
      try {
        const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        items.push({
          snapshotId: data.snapshotId || file.replace(/\.json$/, ''),
          build: data.build || 'unknown',
          version: data.version || 'unknown',
          date: data.date || null,
          capturedAt: data.capturedAt || null,
          force: Boolean(data.force),
          scriptCount: Array.isArray(data.scripts) ? data.scripts.length : 0,
          cssCount: Array.isArray(data.stylesheets) ? data.stylesheets.length : 0,
          manifestHash: data.manifestHash || null,
          newsUrl: data.newsUrl || null
        });
      } catch {
        // skip unreadable file
      }
    }

    return items.sort((a, b) => {
      const ta = Date.parse(a.capturedAt || a.date || 0) || 0;
      const tb = Date.parse(b.capturedAt || b.date || 0) || 0;
      return ta - tb;
    });
  }

  getCasPath(hash) {
    const safe = this.sanitizeHash(hash);
    return path.join(this.casDir, `${safe}.js`);
  }

  hasCas(hash) {
    try {
      return fs.existsSync(this.getCasPath(hash));
    } catch {
      return false;
    }
  }

  readCas(hash) {
    try {
      const p = this.getCasPath(hash);
      if (!fs.existsSync(p)) return null;
      return fs.readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  }

  writeCas(hash, content) {
    const p = this.getCasPath(hash);
    if (fs.existsSync(p)) return p;
    atomicWriteFileSync(p, String(content ?? ''), false);
    return p;
  }

  getCasCacheStats() {
    if (!fs.existsSync(this.casDir)) return { fileCount: 0, totalBytes: 0 };
    const files = fs.readdirSync(this.casDir).filter((f) => f.endsWith('.js'));
    let totalBytes = 0;
    for (const f of files) {
      try {
        totalBytes += fs.statSync(path.join(this.casDir, f)).size;
      } catch {
        // ignore
      }
    }
    return { fileCount: files.length, totalBytes };
  }

  saveReport(filename, content) {
    const safeName = this.sanitizeId(filename);
    const outPath = path.join(this.reportsDir, safeName);
    atomicWriteFileSync(outPath, String(content ?? ''), false);
    return outPath;
  }

  loadTimeline() {
    const candidates = [this.timelinePath, `${this.timelinePath}.backup`];
    for (const filePath of candidates) {
      if (!fs.existsSync(filePath)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (Array.isArray(parsed)) {
          return parsed.sort((a, b) => {
            const ta = Date.parse(a.date || a.generatedAt || 0) || 0;
            const tb = Date.parse(b.date || b.generatedAt || 0) || 0;
            return tb - ta;
          });
        }
      } catch {
        // try backup
      }
    }
    return [];
  }

  saveTimeline(entries) {
    const clean = (Array.isArray(entries) ? entries : [])
      .filter((e) => e && e.reportFile)
      .sort((a, b) => {
        const ta = Date.parse(a.date || a.generatedAt || 0) || 0;
        const tb = Date.parse(b.date || b.generatedAt || 0) || 0;
        return tb - ta;
      })
      .slice(0, 300);
    atomicWriteFileSync(this.timelinePath, `${JSON.stringify(clean, null, 2)}\n`, true);
    return clean;
  }

  upsertTimelineEntry(entry) {
    if (!entry || !entry.reportFile) return this.loadTimeline();
    const list = this.loadTimeline().filter((e) => e.reportFile !== entry.reportFile);
    list.unshift(entry);
    return this.saveTimeline(list);
  }

  listReports(ext = null) {
    if (!fs.existsSync(this.reportsDir)) return [];
    const files = fs
      .readdirSync(this.reportsDir)
      .filter((f) => (!ext ? true : f.endsWith(ext)))
      .map((f) => {
        const fullPath = path.join(this.reportsDir, f);
        let mtimeMs = 0;
        let size = 0;
        try {
          const st = fs.statSync(fullPath);
          mtimeMs = st.mtimeMs;
          size = st.size;
        } catch {
          // ignore
        }
        return { name: f, fullPath, mtimeMs, size };
      });
    return files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  }
}

module.exports = {
  PatchStore,
  DEFAULT_DATA_DIR,
  atomicWriteFileSync
};
