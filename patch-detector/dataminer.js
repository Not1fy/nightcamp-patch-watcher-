'use strict';

const PLAY_ORIGIN = 'https://play.nightcamp.app';

const ASSET_PATH_RE = /\b(assets\/[a-zA-Z0-9_./-]+\.(png|webp|jpg|jpeg|gif|svg|mp3|ogg|wav|json))\b/gi;
const IMAGE_EXTS = new Set(['png', 'webp', 'jpg', 'jpeg', 'gif', 'svg']);
const AUDIO_EXTS = new Set(['mp3', 'ogg', 'wav']);

// Global match for numeric properties/constants/assignments even when multiple appear on one line:
//   { atk: 120, crit: 15, rate: 0.05 } | const CHASE_MAX = 2; | maxHp = 50000
const NUM_PROP_GLOBAL_RE = /(?:\b(?:const|let|var)\s+)?["']?([a-zA-Z_$][a-zA-Z0-9_$.]{1,42})["']?\s*[:=]\s*(-?\d+(?:\.\d+)?)\b/g;

// Match new game entity definitions in added lines (id/name/title/boss/skill/rune/pet/item/map)
const ENTITY_ID_RE = /\b(id|bossId|mobId|monsterId|skillId|runeId|petId|itemId|mapId|eventId|questId|key|code)\s*:\s*['"]([a-zA-Z0-9_.-]{2,48})['"]/;
const ENTITY_NAME_RE = /\b(name|title|label|th|nameTh|desc|text)\s*:\s*['"]([^'"\\]{2,72})['"]/;

// Skip trivial geometry/loop/DOM variables from numeric balance tweaks
const IGNORED_NUMERIC_KEYS = /^(i|j|k|x|y|z|w|h|px|py|dx|dy|rx|ry|tx|ty|ox|oy|sx|sy|vx|vy|idx|len|length|version|index|width|height|top|left|right|bottom|fontSize|zIndex|opacity|alpha|lineWidth|padding|margin|radius|r|g|b|a|col|row|page|tab|port)$/i;

function extractAssetsFromText(text) {
  const found = [];
  const raw = String(text || '');
  if (raw.length > 10000) return found;
  let m;
  ASSET_PATH_RE.lastIndex = 0;
  while ((m = ASSET_PATH_RE.exec(raw)) !== null) {
    const assetPath = m[1].replace(/\/+/g, '/');
    const ext = m[2].toLowerCase();
    found.push({ path: assetPath, ext });
  }
  return found;
}

function buildAssetUrl(build, assetPath, casUrl = null) {
  if (casUrl) return casUrl;
  if (!build || !assetPath) return '';
  const cleanBuild = encodeURIComponent(String(build).trim());
  const cleanPath = String(assetPath)
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `${PLAY_ORIGIN}/${cleanBuild}/${cleanPath}`;
}

function extractLineContextTag(lineText) {
  const s = String(lineText || '');
  // Try to grab an id/name/quoted label on the same line (e.g. `['boss_sword', ...]` or `id: 'baphomet'`)
  const idMatch = s.match(/\b(?:id|key|skill|boss|item|name)\s*:\s*['"]([^'"]{2,36})['"]/);
  if (idMatch) return idMatch[1];
  const arrMatch = s.match(/\[\s*['"]([^'"]{2,36})['"]\s*,/);
  if (arrMatch) return arrMatch[1];
  const constMatch = s.match(/\b(?:const|let|var)\s+([A-Z0-9_]{2,28})\s*=/);
  if (constMatch) return constMatch[1];
  return '';
}

function extractNumericPropsFromLine(lineText) {
  const results = [];
  const raw = String(lineText || '');
  // Skip pure comment lines & huge minified lines
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*') || raw.length > 2000) {
    return results;
  }
  // Strip trailing // comment so numbers in prose comments don't masquerade as code assignments
  const codeOnly = raw.replace(/\/\/.*$/, '');
  const ctx = extractLineContextTag(codeOnly);

  let m;
  NUM_PROP_GLOBAL_RE.lastIndex = 0;
  while ((m = NUM_PROP_GLOBAL_RE.exec(codeOnly)) !== null) {
    const key = m[1];
    const val = Number(m[2]);
    if (!Number.isFinite(val)) continue;
    const baseKey = key.includes('.') ? key.split('.').pop() : key;
    if (IGNORED_NUMERIC_KEYS.test(baseKey)) continue;
    const qualifiedKey = ctx && !key.includes(ctx) ? `${ctx}.${key}` : key;
    results.push({ key: qualifiedKey, rawKey: key, val, context: ctx });
  }
  return results;
}

function extractNumericTweaks(modifiedFiles = []) {
  const tweaks = [];
  const seen = new Set();

  for (const file of modifiedFiles) {
    if (file.isGeneratedManifest) continue;
    for (const hunk of file.hunks || []) {
      const delProps = new Map();
      const addProps = new Map();

      for (const line of hunk.lines || []) {
        if (line.type === 'context') continue;
        const props = extractNumericPropsFromLine(line.text);
        for (const p of props) {
          if (line.type === 'del') {
            if (!delProps.has(p.key)) delProps.set(p.key, p.val);
          } else if (line.type === 'add') {
            if (!addProps.has(p.key)) addProps.set(p.key, p.val);
          }
        }
      }

      for (const [key, oldVal] of delProps.entries()) {
        if (!addProps.has(key)) continue;
        const newVal = addProps.get(key);
        if (oldVal === newVal) continue;
        const sig = `${file.label}|${key}|${oldVal}|${newVal}`;
        if (seen.has(sig)) continue;
        seen.add(sig);

        let deltaPct = null;
        if (oldVal !== 0) {
          deltaPct = Math.round(((newVal - oldVal) / Math.abs(oldVal)) * 1000) / 10;
        }
        tweaks.push({
          file: file.label,
          key,
          oldVal,
          newVal,
          deltaPct
        });
      }

      // Also catch single-key inline array row value tweaks (e.g. `['item_id', 0.03]` -> `['item_id', 0.06]`)
      const delRows = new Map();
      const addRows = new Map();
      for (const line of hunk.lines || []) {
        if (line.type === 'context') continue;
        const m = String(line.text || '').match(/\[\s*['"]([^'"]{2,42})['"]\s*,\s*(-?\d+(?:\.\d+)?)/);
        if (!m) continue;
        const rowKey = m[1];
        const rowVal = Number(m[2]);
        if (!Number.isFinite(rowVal)) continue;
        if (line.type === 'del' && !delRows.has(rowKey)) delRows.set(rowKey, rowVal);
        if (line.type === 'add' && !addRows.has(rowKey)) addRows.set(rowKey, rowVal);
      }
      for (const [rowKey, oldVal] of delRows.entries()) {
        if (!addRows.has(rowKey)) continue;
        const newVal = addRows.get(rowKey);
        if (oldVal === newVal) continue;
        const sig = `${file.label}|row:${rowKey}|${oldVal}|${newVal}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        const deltaPct = oldVal !== 0 ? Math.round(((newVal - oldVal) / Math.abs(oldVal)) * 1000) / 10 : null;
        tweaks.push({
          file: file.label,
          key: rowKey,
          oldVal,
          newVal,
          deltaPct
        });
      }
    }
  }

  return tweaks.slice(0, 60);
}

// Extract Night Camp developer comments (Thai quotes, Feedback tickets, design rationales)
function extractDevComments(diffReport) {
  const comments = [];
  const seen = new Set();

  function pushComment(fileLabel, action, rawText) {
    const cleaned = String(rawText || '')
      .replace(/^\/\*+|\*+\/$|^\/\/+/g, '')
      .replace(/^\*+\s?/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 18) return;
    if (/^(generated by|eslint|jshint|use strict|---|===)/i.test(cleaned)) return;
    const key = `${fileLabel}|${action}|${cleaned.slice(0, 90)}`;
    if (seen.has(key)) return;
    seen.add(key);
    comments.push({
      file: fileLabel,
      action,
      text: cleaned.slice(0, 260)
    });
  }

  for (const file of diffReport.modifiedFiles || []) {
    if (file.isGeneratedManifest) continue;
    for (const hunk of file.hunks || []) {
      let bufType = null;
      let bufParts = [];

      const flush = () => {
        if (bufParts.length > 0 && bufType) {
          pushComment(file.label, bufType, bufParts.join(' '));
        }
        bufType = null;
        bufParts = [];
      };

      for (const line of hunk.lines || []) {
        if (line.type === 'context') {
          flush();
          continue;
        }
        const trimmed = String(line.text || '').trim();
        const isComment =
          trimmed.startsWith('//') ||
          trimmed.startsWith('/*') ||
          trimmed.startsWith('* ');
        if (isComment) {
          const piece = trimmed
            .replace(/^\/\*+\s*/, '')
            .replace(/\*+\/\s*$/, '')
            .replace(/^\/\/+\s*/, '')
            .replace(/^\*\s*/, '')
            .trim();
          if (bufType === line.type && bufParts.join(' ').length < 220) {
            if (piece) bufParts.push(piece);
          } else {
            flush();
            bufType = line.type;
            if (piece) bufParts.push(piece);
          }
        } else {
          flush();
        }
      }
      flush();
    }
  }

  // Also grab top design comments from brand-new added files
  for (const file of diffReport.addedFiles || []) {
    const topLines = (file.analysisLines || file.previewLines || []).slice(0, 25);
    const blockParts = [];
    for (const raw of topLines) {
      const t = String(raw || '').trim();
      if (!t) continue;
      if (t.startsWith('/*') || t.startsWith('*') || t.startsWith('//')) {
        const piece = t
          .replace(/^\/\*+\s*/, '')
          .replace(/\*+\/\s*$/, '')
          .replace(/^\/\/+\s*/, '')
          .replace(/^\*\s*/, '')
          .trim();
        if (piece) blockParts.push(piece);
      } else if (blockParts.length > 0) {
        break;
      }
    }
    if (blockParts.length > 0) {
      pushComment(file.label, 'new-file', blockParts.join(' '));
    }
  }

  return comments.slice(0, 45);
}

function extractNewEntities(diffReport) {
  const entities = [];
  const seen = new Set();

  function scanLine(fileLabel, text) {
    const raw = String(text || '');
    if (raw.length > 1500) return;
    const idMatch = raw.match(ENTITY_ID_RE);
    const nameMatch = raw.match(ENTITY_NAME_RE);
    if (!idMatch && !nameMatch) return;

    const kind = idMatch ? idMatch[1] : nameMatch[1];
    const value =
      idMatch && nameMatch
        ? `${idMatch[2]} (${nameMatch[2]})`
        : idMatch
          ? idMatch[2]
          : nameMatch[2];

    if (value.length < 2) return;
    const key = `${fileLabel}|${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    entities.push({ file: fileLabel, kind, value });
  }

  for (const file of diffReport.modifiedFiles || []) {
    if (file.isGeneratedManifest) continue;
    for (const hunk of file.hunks || []) {
      for (const line of hunk.lines || []) {
        if (line.type === 'add') {
          scanLine(file.label, line.text);
        }
      }
    }
  }

  for (const file of diffReport.addedFiles || []) {
    const scanLines = file.analysisLines || file.previewLines || [];
    for (const line of scanLines) {
      scanLine(file.label, line);
    }
  }

  return entities.slice(0, 50);
}

function analyzeDatamine(diffReport, buildId = null) {
  const activeBuild = buildId || diffReport?.to?.build || '';
  const removedAssetSet = new Set();
  const addedAssets = new Map(); // path -> { path, ext, url, file, status }

  // 1. Pull exact added/updated asset spoilers from structured manifest diffs (NC.CAS, NC.WEBP_BUILD, NC.WPN_HD)
  for (const file of diffReport.modifiedFiles || []) {
    if (!file.isGeneratedManifest || !file.manifestDiff) continue;
    const md = file.manifestDiff;
    for (const a of md.added || []) {
      if (!a.path || addedAssets.has(a.path)) continue;
      addedAssets.set(a.path, {
        path: a.path,
        ext: a.ext || 'webp',
        url: buildAssetUrl(activeBuild, a.path, a.casUrl),
        file: md.kind,
        status: 'added'
      });
    }
    for (const m of md.modified || []) {
      if (!m.path || addedAssets.has(m.path)) continue;
      addedAssets.set(m.path, {
        path: m.path,
        ext: m.ext || 'webp',
        url: buildAssetUrl(activeBuild, m.path, m.casUrl),
        file: md.kind,
        status: 'updated'
      });
    }
  }

  // 2. Also scan regular code diffs for asset paths
  for (const file of diffReport.modifiedFiles || []) {
    if (file.isGeneratedManifest) continue;
    for (const hunk of file.hunks || []) {
      for (const line of hunk.lines || []) {
        if (line.type === 'del') {
          for (const a of extractAssetsFromText(line.text)) {
            removedAssetSet.add(a.path);
          }
        }
      }
    }
  }

  for (const file of diffReport.modifiedFiles || []) {
    if (file.isGeneratedManifest) continue;
    for (const hunk of file.hunks || []) {
      for (const line of hunk.lines || []) {
        if (line.type !== 'add') continue;
        for (const a of extractAssetsFromText(line.text)) {
          if (removedAssetSet.has(a.path) || addedAssets.has(a.path)) continue;
          addedAssets.set(a.path, {
            path: a.path,
            ext: a.ext,
            url: buildAssetUrl(activeBuild, a.path),
            file: file.label,
            status: 'added'
          });
        }
      }
    }
  }

  for (const file of diffReport.addedFiles || []) {
    for (const line of file.analysisLines || file.previewLines || []) {
      for (const a of extractAssetsFromText(line)) {
        if (addedAssets.has(a.path)) continue;
        addedAssets.set(a.path, {
          path: a.path,
          ext: a.ext,
          url: buildAssetUrl(activeBuild, a.path),
          file: file.label,
          status: 'added'
        });
      }
    }
  }

  const newImages = [];
  const newAudio = [];
  const newDataAssets = [];

  for (const item of addedAssets.values()) {
    if (IMAGE_EXTS.has(item.ext)) {
      newImages.push(item);
    } else if (AUDIO_EXTS.has(item.ext)) {
      newAudio.push(item);
    } else {
      newDataAssets.push(item);
    }
  }

  const numericTweaks = extractNumericTweaks(diffReport.modifiedFiles || []);
  const newEntities = extractNewEntities(diffReport);
  const devComments = extractDevComments(diffReport);

  return {
    newImages: newImages.slice(0, 48),
    newAudio: newAudio.slice(0, 24),
    newDataAssets: newDataAssets.slice(0, 24),
    numericTweaks,
    newEntities,
    devComments,
    totalFindings:
      newImages.length +
      newAudio.length +
      newDataAssets.length +
      numericTweaks.length +
      newEntities.length +
      devComments.length
  };
}

module.exports = {
  extractAssetsFromText,
  buildAssetUrl,
  extractNumericTweaks,
  extractNewEntities,
  extractDevComments,
  analyzeDatamine
};
