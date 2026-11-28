'use strict';

const PLAY_ORIGIN = 'https://play.nightcamp.app';

const ASSET_PATH_RE = /\b(assets\/[a-zA-Z0-9_./-]+\.(png|webp|jpg|jpeg|gif|svg|mp3|ogg|wav|json))\b/gi;
const IMAGE_EXTS = new Set(['png', 'webp', 'jpg', 'jpeg', 'gif', 'svg']);
const AUDIO_EXTS = new Set(['mp3', 'ogg', 'wav']);

// Match simple numeric assignment / object property lines like:
//   baseDmg: 140,   |   const DROP_RATE = 0.05;   |   "maxHp": 50000
const NUM_PROP_RE = /(?:\b(?:const|let|var)\s+)?["']?([a-zA-Z_$][a-zA-Z0-9_$.]{1,42})["']?\s*[:=]\s*(-?\d+(?:\.\d+)?)\b/;

// Match new game entity definitions in added lines (id/name/title/boss/skill/rune/pet/item/map)
const ENTITY_ID_RE = /\b(id|bossId|mobId|monsterId|skillId|runeId|petId|itemId|mapId|eventId|questId)\s*:\s*['"]([a-zA-Z0-9_.-]{2,48})['"]/;
const ENTITY_NAME_RE = /\b(name|title|label|th|nameTh)\s*:\s*['"]([^'"\\]{2,64})['"]/;

function extractAssetsFromText(text) {
  const found = [];
  const raw = String(text || '');
  let m;
  ASSET_PATH_RE.lastIndex = 0;
  while ((m = ASSET_PATH_RE.exec(raw)) !== null) {
    const assetPath = m[1].replace(/\/+/g, '/');
    const ext = m[2].toLowerCase();
    found.push({ path: assetPath, ext });
  }
  return found;
}

function buildAssetUrl(build, assetPath) {
  if (!build || !assetPath) return '';
  const cleanBuild = encodeURIComponent(String(build).trim());
  const cleanPath = String(assetPath)
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `${PLAY_ORIGIN}/${cleanBuild}/${cleanPath}`;
}

function extractNumericTweaks(modifiedFiles = []) {
  const tweaks = [];
  const seen = new Set();

  for (const file of modifiedFiles) {
    for (const hunk of file.hunks || []) {
      const delProps = new Map();
      const addProps = new Map();

      for (const line of hunk.lines || []) {
        if (line.type === 'context') continue;
        const m = String(line.text || '').match(NUM_PROP_RE);
        if (!m) continue;
        const key = m[1];
        const val = Number(m[2]);
        if (!Number.isFinite(val)) continue;
        // Skip trivial loop counters / indices
        if (/^(i|j|k|x|y|w|h|px|py|dx|dy|idx|len|version)$/i.test(key)) continue;

        if (line.type === 'del' && !delProps.has(key)) {
          delProps.set(key, val);
        } else if (line.type === 'add' && !addProps.has(key)) {
          addProps.set(key, val);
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
    }
  }

  return tweaks.slice(0, 40);
}

function extractNewEntities(diffReport) {
  const entities = [];
  const seen = new Set();

  function scanLine(fileLabel, text) {
    const idMatch = String(text || '').match(ENTITY_ID_RE);
    const nameMatch = String(text || '').match(ENTITY_NAME_RE);
    if (!idMatch && !nameMatch) return;

    const kind = idMatch ? idMatch[1] : nameMatch[1];
    const value = idMatch && nameMatch
      ? `${idMatch[2]} (${nameMatch[2]})`
      : idMatch
        ? idMatch[2]
        : nameMatch[2];

    const key = `${fileLabel}|${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    entities.push({ file: fileLabel, kind, value });
  }

  for (const file of diffReport.modifiedFiles || []) {
    for (const hunk of file.hunks || []) {
      for (const line of hunk.lines || []) {
        if (line.type === 'add') {
          scanLine(file.label, line.text);
        }
      }
    }
  }

  for (const file of diffReport.addedFiles || []) {
    for (const line of file.previewLines || []) {
      scanLine(file.label, line);
    }
  }

  return entities.slice(0, 35);
}

function analyzeDatamine(diffReport, buildId = null) {
  const activeBuild = buildId || diffReport?.to?.build || '';
  const removedAssetSet = new Set();
  const addedAssets = new Map(); // path -> { path, ext, url, file }

  for (const file of diffReport.modifiedFiles || []) {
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
    for (const hunk of file.hunks || []) {
      for (const line of hunk.lines || []) {
        if (line.type !== 'add') continue;
        for (const a of extractAssetsFromText(line.text)) {
          if (removedAssetSet.has(a.path) || addedAssets.has(a.path)) continue;
          addedAssets.set(a.path, {
            path: a.path,
            ext: a.ext,
            url: buildAssetUrl(activeBuild, a.path),
            file: file.label
          });
        }
      }
    }
  }

  for (const file of diffReport.addedFiles || []) {
    for (const line of file.previewLines || []) {
      for (const a of extractAssetsFromText(line)) {
        if (addedAssets.has(a.path)) continue;
        addedAssets.set(a.path, {
          path: a.path,
          ext: a.ext,
          url: buildAssetUrl(activeBuild, a.path),
          file: file.label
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

  return {
    newImages: newImages.slice(0, 36),
    newAudio: newAudio.slice(0, 20),
    newDataAssets: newDataAssets.slice(0, 20),
    numericTweaks,
    newEntities,
    totalFindings:
      newImages.length + newAudio.length + newDataAssets.length + numericTweaks.length + newEntities.length
  };
}

module.exports = {
  extractAssetsFromText,
  buildAssetUrl,
  extractNumericTweaks,
  extractNewEntities,
  analyzeDatamine
};
