'use strict';

const { analyzeDatamine } = require('./dataminer');
const { analyzeServerAndAnnouncements } = require('./server-monitor');

// Gameplay & system signal patterns (identifier-friendly for camelCase & SNAKE_CASE)
const SIGNAL_PATTERNS = [
  { tag: 'Combat/Skill', re: /(skill|dmg|damage|crit|cooldown|casttime|poison|burn|stun|buff|debuff|combo|ult|(?:^|[^a-z])(?:atk|matk|def|mdef|aoe|dps|cd)(?:[^a-z]|$))/i },
  { tag: 'Drop/Loot', re: /(drop|loot|droprate|chance|rarity|gacha|chest|reward|craft|fuse|synth|bossgear|(?:^|[^a-z])rate(?:[^a-z]|$))/i },
  { tag: 'Monster/Boss', re: /(boss|monster|enemy|baphomet|spawn|minion|aggro|maxhp|wave|dungeon|dailydun|(?:^|[^a-z])(?:mob|hp)(?:[^a-z]|$))/i },
  { tag: 'Economy/Trade', re: /(market|cmarket|trade|shop|gemshop|vend|price|gold|zeny|diamond|topup|premium|refine|(?:^|[^a-z])(?:gem|tax|fee)(?:[^a-z]|$))/i },
  { tag: 'Pet/Rune', re: /(rune|runepouch|equip|gear|weapon|armor|socket|upgrade|refine|setfx|(?:^|[^a-z])(?:pet|stat|option)(?:[^a-z]|$))/i },
  { tag: 'Auto/QoL', re: /(autofarm|autosupport|autopremium|party|guild|quest|journal|channel|teleport|mobile|touchscroll|powersave|(?:^|[^a-z])(?:auto|map)(?:[^a-z]|$))/i },
  { tag: 'Event/Season', re: /(event|season|checkin|battlepass|pass|banner|bossrace|festival|promo|reward|ranked)/i },
  { tag: 'Auth/Security', re: /(verify|email|login|auth|token|anticheat|botcheck|botreport|server|gsi|(?:^|[^a-z])(?:otp|ban|api)(?:[^a-z]|$))/i }
];

function displayLabelForScript(entry) {
  if (!entry) return 'unknown.js';
  if (entry.moduleName) return entry.moduleName;
  if (entry.comment) {
    const shortComment = entry.comment.split(/[(:—–-]/)[0].trim();
    if (shortComment && shortComment.length <= 48) {
      return `${shortComment} (${entry.hash.slice(0, 8)})`;
    }
  }
  return `cas/${entry.hash}.js`;
}

// Parse auto-generated Night Camp asset manifests (NC.CAS, NC.WEBP_BUILD, NC.WPN_HD)
// so 530 KB single-line asset hash tables become clean added/modified/removed asset diffs!
function parseGeneratedAssetManifest(code) {
  const raw = String(code || '');
  if (!raw) return null;

  // 1) NC.CAS = { base: '/cas/', dirs: { "assets/": "axe.webp:683a86c55a12,..." } };
  if (/\bNC\.CAS\s*=\s*\{/.test(raw)) {
    const dirsIdx = raw.indexOf('dirs:');
    if (dirsIdx !== -1) {
      const braceStart = raw.indexOf('{', dirsIdx);
      const braceEnd = raw.lastIndexOf('}');
      if (braceStart !== -1 && braceEnd > braceStart) {
        // Find matching closing brace of dirs object
        const outerSlice = raw.slice(braceStart, braceEnd);
        const lastInnerBrace = outerSlice.lastIndexOf('}');
        if (lastInnerBrace !== -1) {
          try {
            const dirsObj = JSON.parse(outerSlice.slice(0, lastInnerBrace + 1));
            const entries = new Map();
            for (const [dir, csv] of Object.entries(dirsObj)) {
              const prefix = String(dir || '').replace(/^\/+/, '');
              for (const token of String(csv || '').split(',')) {
                const trimmed = token.trim();
                if (!trimmed) continue;
                const colon = trimmed.lastIndexOf(':');
                if (colon > 0) {
                  const file = trimmed.slice(0, colon);
                  const hash = trimmed.slice(colon + 1);
                  const extMatch = file.match(/\.([a-z0-9]+)$/i);
                  const ext = extMatch ? extMatch[1].toLowerCase() : '';
                  const assetPath = `${prefix}${file}`.replace(/\/+/g, '/');
                  entries.set(assetPath, {
                    hash,
                    ext,
                    casUrl: ext ? `https://play.nightcamp.app/cas/${hash}.${ext}` : null
                  });
                }
              }
            }
            return { kind: 'NC.CAS', totalAssets: entries.size, entries };
          } catch {
            // fall through
          }
        }
      }
    }
  }

  // 2) NC.WEBP_BUILD = { dirs: { "assets/": "axe,barrel,..." } };
  if (/\bNC\.WEBP_BUILD\s*=\s*\{/.test(raw)) {
    const dirsIdx = raw.indexOf('dirs:');
    if (dirsIdx !== -1) {
      const braceStart = raw.indexOf('{', dirsIdx);
      const braceEnd = raw.lastIndexOf('}');
      if (braceStart !== -1 && braceEnd > braceStart) {
        const outerSlice = raw.slice(braceStart, braceEnd);
        const lastInnerBrace = outerSlice.lastIndexOf('}');
        if (lastInnerBrace !== -1) {
          try {
            const dirsObj = JSON.parse(outerSlice.slice(0, lastInnerBrace + 1));
            const entries = new Map();
            for (const [dir, csv] of Object.entries(dirsObj)) {
              const prefix = String(dir || '').replace(/^\/+/, '');
              for (const name of String(csv || '').split(',')) {
                const clean = name.trim();
                if (!clean) continue;
                const assetPath = `${prefix}${clean}.webp`.replace(/\/+/g, '/');
                entries.set(assetPath, { hash: 'webp', ext: 'webp', casUrl: null });
              }
            }
            return { kind: 'NC.WEBP_BUILD', totalAssets: entries.size, entries };
          } catch {
            // fall through
          }
        }
      }
    }
  }

  // 3) NC.WPN_HD = { "scale": 4, "sets": { "greatswords": "gs_a,gs_b,..." } };
  if (/\bNC\.WPN_HD\s*=\s*\{/.test(raw)) {
    const eqIdx = raw.indexOf('=', raw.indexOf('NC.WPN_HD'));
    const braceStart = raw.indexOf('{', eqIdx);
    const braceEnd = raw.lastIndexOf('}');
    if (braceStart !== -1 && braceEnd > braceStart) {
      try {
        const parsed = JSON.parse(raw.slice(braceStart, braceEnd + 1));
        const sets = parsed?.sets || {};
        const entries = new Map();
        for (const [setName, csv] of Object.entries(sets)) {
          for (const name of String(csv || '').split(',')) {
            const clean = name.trim();
            if (!clean) continue;
            const assetPath = `assets/wpn_hd/${setName}/${clean}.webp`;
            entries.set(assetPath, { hash: 'hd', ext: 'webp', casUrl: null });
          }
        }
        return { kind: 'NC.WPN_HD', totalAssets: entries.size, entries };
      } catch {
        // fall through
      }
    }
  }

  return null;
}

function diffGeneratedManifest(oldCode, newCode) {
  const oldM = parseGeneratedAssetManifest(oldCode);
  const newM = parseGeneratedAssetManifest(newCode);
  if (!oldM || !newM || oldM.kind !== newM.kind) return null;

  const added = [];
  const modified = [];
  const removed = [];

  for (const [assetPath, info] of newM.entries.entries()) {
    if (!oldM.entries.has(assetPath)) {
      added.push({ path: assetPath, hash: info.hash, ext: info.ext, casUrl: info.casUrl });
    } else {
      const prev = oldM.entries.get(assetPath);
      if (prev.hash !== info.hash) {
        modified.push({
          path: assetPath,
          oldHash: prev.hash,
          newHash: info.hash,
          ext: info.ext,
          casUrl: info.casUrl
        });
      }
    }
  }

  for (const [assetPath, info] of oldM.entries.entries()) {
    if (!newM.entries.has(assetPath)) {
      removed.push({ path: assetPath, hash: info.hash, ext: info.ext });
    }
  }

  const lines = [];
  const MAX_PREVIEW = 80;
  let shown = 0;

  for (const a of added) {
    if (shown >= MAX_PREVIEW) break;
    lines.push({ type: 'add', oldNo: null, newNo: ++shown, text: `[ASSET ADDED] ${a.path}${a.hash && a.hash !== 'webp' && a.hash !== 'hd' ? ` (${a.hash})` : ''}` });
  }
  for (const m of modified) {
    if (shown >= MAX_PREVIEW) break;
    lines.push({ type: 'add', oldNo: null, newNo: ++shown, text: `[ASSET UPDATED] ${m.path} (${m.oldHash} -> ${m.newHash})` });
  }
  for (const r of removed) {
    if (shown >= MAX_PREVIEW) break;
    lines.push({ type: 'del', oldNo: ++shown, newNo: null, text: `[ASSET REMOVED] ${r.path}` });
  }

  const totalChanged = added.length + modified.length + removed.length;
  if (totalChanged > shown) {
    lines.push({
      type: 'context',
      oldNo: null,
      newNo: null,
      text: `... และอีก ${totalChanged - shown} asset (รวมเพิ่ม +${added.length}, อัปเดต ~${modified.length}, ลบ -${removed.length})`
    });
  }

  return {
    kind: newM.kind,
    totalAssets: newM.totalAssets,
    added,
    modified,
    removed,
    diff: {
      addedLines: added.length + modified.length,
      removedLines: removed.length,
      hunks: lines.length > 0
        ? [{ oldStart: 1, oldCount: removed.length, newStart: 1, newCount: added.length + modified.length, lines }]
        : [],
      truncated: totalChanged > MAX_PREVIEW
    }
  };
}

// 3-Tier Matcher: Module Header Name -> Inline HTML Comment -> Unchanged Neighbor Slot Anchor
function matchScripts(oldScripts = [], newScripts = []) {
  const oldByHash = new Map();
  const newByHash = new Map();

  for (const s of oldScripts) {
    if (!oldByHash.has(s.hash)) oldByHash.set(s.hash, s);
  }
  for (const s of newScripts) {
    if (!newByHash.has(s.hash)) newByHash.set(s.hash, s);
  }

  const unchangedHashes = new Set();
  for (const hash of oldByHash.keys()) {
    if (newByHash.has(hash)) {
      unchangedHashes.add(hash);
    }
  }

  const removedPool = oldScripts.filter((s) => !unchangedHashes.has(s.hash));
  const addedPool = newScripts.filter((s) => !unchangedHashes.has(s.hash));

  const matchedOld = new Set();
  const matchedNew = new Set();
  const modified = [];

  function pair(oldEntry, newEntry, matchMethod) {
    matchedOld.add(oldEntry.hash);
    matchedNew.add(newEntry.hash);
    modified.push({
      oldEntry,
      newEntry,
      matchMethod,
      label: displayLabelForScript(newEntry) || displayLabelForScript(oldEntry)
    });
  }

  // Tier 1: Exact moduleName match (e.g. "skills.js", "online/lobby.js")
  const addedByModule = new Map();
  for (const a of addedPool) {
    if (!a.moduleName) continue;
    const key = a.moduleName.toLowerCase();
    if (!addedByModule.has(key)) addedByModule.set(key, []);
    addedByModule.get(key).push(a);
  }

  for (const r of removedPool) {
    if (!r.moduleName || matchedOld.has(r.hash)) continue;
    const key = r.moduleName.toLowerCase();
    const candidates = (addedByModule.get(key) || []).filter((a) => !matchedNew.has(a.hash));
    if (candidates.length === 1) {
      pair(r, candidates[0], 'moduleName');
    } else if (candidates.length > 1) {
      candidates.sort((x, y) => Math.abs(x.index - r.index) - Math.abs(y.index - r.index));
      pair(r, candidates[0], 'moduleName');
    }
  }

  function hasConflictingModuleName(oldEntry, newEntry) {
    return Boolean(
      oldEntry.moduleName &&
        newEntry.moduleName &&
        oldEntry.moduleName.toLowerCase() !== newEntry.moduleName.toLowerCase()
    );
  }

  // Tier 2: Exact non-empty HTML comment match
  const addedByComment = new Map();
  for (const a of addedPool) {
    if (matchedNew.has(a.hash) || !a.comment) continue;
    const key = a.comment.toLowerCase();
    if (!addedByComment.has(key)) addedByComment.set(key, []);
    addedByComment.get(key).push(a);
  }

  for (const r of removedPool) {
    if (matchedOld.has(r.hash) || !r.comment) continue;
    const key = r.comment.toLowerCase();
    const candidates = (addedByComment.get(key) || []).filter(
      (a) => !matchedNew.has(a.hash) && !hasConflictingModuleName(r, a)
    );
    if (candidates.length === 1) {
      pair(r, candidates[0], 'comment');
    }
  }

  // Tier 3: Neighbor unchanged anchor slot matching (only when module names don't conflict)
  function getAnchors(list, targetEntry) {
    const pos = list.indexOf(targetEntry);
    const pivot = pos >= 0 ? pos : Math.max(0, Math.min(list.length - 1, Number(targetEntry?.index) || 0));
    let left = '__START__';
    for (let i = pivot - 1; i >= 0; i--) {
      if (list[i] && unchangedHashes.has(list[i].hash)) {
        left = list[i].hash;
        break;
      }
    }
    let right = '__END__';
    for (let i = pivot + 1; i < list.length; i++) {
      if (list[i] && unchangedHashes.has(list[i].hash)) {
        right = list[i].hash;
        break;
      }
    }
    return `${left}|${right}`;
  }

  const addedByAnchor = new Map();
  for (const a of addedPool) {
    if (matchedNew.has(a.hash)) continue;
    const key = getAnchors(newScripts, a);
    if (!addedByAnchor.has(key)) addedByAnchor.set(key, []);
    addedByAnchor.get(key).push(a);
  }

  const removedByAnchor = new Map();
  for (const r of removedPool) {
    if (matchedOld.has(r.hash)) continue;
    const key = getAnchors(oldScripts, r);
    if (!removedByAnchor.has(key)) removedByAnchor.set(key, []);
    removedByAnchor.get(key).push(r);
  }

  for (const [anchorKey, remGroup] of removedByAnchor.entries()) {
    const addGroup = (addedByAnchor.get(anchorKey) || []).filter((a) => !matchedNew.has(a.hash));
    if (remGroup.length === addGroup.length && remGroup.length > 0 && remGroup.length <= 4) {
      for (let i = 0; i < remGroup.length; i++) {
        if (
          !matchedOld.has(remGroup[i].hash) &&
          !matchedNew.has(addGroup[i].hash) &&
          !hasConflictingModuleName(remGroup[i], addGroup[i])
        ) {
          pair(remGroup[i], addGroup[i], 'slot');
        }
      }
    }
  }

  const removed = removedPool
    .filter((r) => !matchedOld.has(r.hash))
    .map((entry) => ({ entry, label: displayLabelForScript(entry) }));

  const added = addedPool
    .filter((a) => !matchedNew.has(a.hash))
    .map((entry) => ({ entry, label: displayLabelForScript(entry) }));

  modified.sort((a, b) => a.newEntry.index - b.newEntry.index);

  return {
    unchangedCount: unchangedHashes.size,
    modified,
    added,
    removed
  };
}

// Patience Unique-Line Anchor Splitter (O(N log N) LIS) so large JS files (2,000-15,000 lines)
// produce exact line-by-line hunks instead of hitting DP cell limits!
function findPatienceAnchors(oldLines, oStart, oEnd, newLines, nStart, nEnd) {
  const oldCounts = new Map();
  const oldPos = new Map();
  for (let i = oStart; i < oEnd; i++) {
    const line = oldLines[i];
    if (!line.trim()) continue;
    const c = (oldCounts.get(line) || 0) + 1;
    oldCounts.set(line, c);
    if (c === 1) oldPos.set(line, i);
  }

  const newCounts = new Map();
  const newPos = new Map();
  for (let j = nStart; j < nEnd; j++) {
    const line = newLines[j];
    if (!line.trim()) continue;
    const c = (newCounts.get(line) || 0) + 1;
    newCounts.set(line, c);
    if (c === 1) newPos.set(line, j);
  }

  // Collect matched unique pairs in ascending order of oldIdx
  const pairs = [];
  for (let i = oStart; i < oEnd; i++) {
    const line = oldLines[i];
    if (oldCounts.get(line) === 1 && newCounts.get(line) === 1) {
      pairs.push({ oi: i, ni: newPos.get(line) });
    }
  }

  if (pairs.length === 0) return [];

  // Longest Increasing Subsequence on `ni` using patience binary search
  const tailsIdx = []; // index into `pairs`
  const prevLink = new Int32Array(pairs.length).fill(-1);

  for (let k = 0; k < pairs.length; k++) {
    const targetNi = pairs[k].ni;
    let lo = 0;
    let hi = tailsIdx.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tailsIdx[mid]].ni < targetNi) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prevLink[k] = tailsIdx[lo - 1];
    tailsIdx[lo] = k;
  }

  const lis = [];
  let cur = tailsIdx[tailsIdx.length - 1];
  while (cur !== -1) {
    lis.push(pairs[cur]);
    cur = prevLink[cur];
  }
  lis.reverse();
  return lis;
}

function diffRangeOps(oldLines, oStart, oEnd, newLines, nStart, nEnd, ops, state, depth = 0) {
  // Trim common prefix & suffix within this range
  let os = oStart;
  let oe = oEnd;
  let ns = nStart;
  let ne = nEnd;

  const prefixOps = [];
  while (os < oe && ns < ne && oldLines[os] === newLines[ns]) {
    prefixOps.push({ type: 'context', oldNo: os + 1, newNo: ns + 1, text: oldLines[os] });
    os++;
    ns++;
  }

  const suffixOps = [];
  while (oe > os && ne > ns && oldLines[oe - 1] === newLines[ne - 1]) {
    oe--;
    ne--;
    suffixOps.push({ type: 'context', oldNo: oe + 1, newNo: ne + 1, text: oldLines[oe] });
  }
  suffixOps.reverse();

  for (const op of prefixOps) ops.push(op);

  const m = oe - os;
  const n = ne - ns;
  const MAX_DP_CELLS = 2_500_000;

  if (m === 0 && n === 0) {
    // identical range
  } else if (m === 0) {
    for (let j = ns; j < ne; j++) {
      ops.push({ type: 'add', oldNo: null, newNo: j + 1, text: newLines[j] });
    }
  } else if (n === 0) {
    for (let i = os; i < oe; i++) {
      ops.push({ type: 'del', oldNo: i + 1, newNo: null, text: oldLines[i] });
    }
  } else if (m * n <= MAX_DP_CELLS) {
    const width = n + 1;
    const dp = new Int32Array((m + 1) * width);

    for (let i = m - 1; i >= 0; i--) {
      const rowOffset = i * width;
      const nextRowOffset = (i + 1) * width;
      const aLine = oldLines[os + i];
      for (let j = n - 1; j >= 0; j--) {
        if (aLine === newLines[ns + j]) {
          dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
        } else {
          const down = dp[nextRowOffset + j];
          const right = dp[rowOffset + j + 1];
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (oldLines[os + i] === newLines[ns + j]) {
        ops.push({ type: 'context', oldNo: os + i + 1, newNo: ns + j + 1, text: oldLines[os + i] });
        i++;
        j++;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
        ops.push({ type: 'del', oldNo: os + i + 1, newNo: null, text: oldLines[os + i] });
        i++;
      } else {
        ops.push({ type: 'add', oldNo: null, newNo: ns + j + 1, text: newLines[ns + j] });
        j++;
      }
    }
    while (i < m) {
      ops.push({ type: 'del', oldNo: os + i + 1, newNo: null, text: oldLines[os + i] });
      i++;
    }
    while (j < n) {
      ops.push({ type: 'add', oldNo: null, newNo: ns + j + 1, text: newLines[ns + j] });
      j++;
    }
  } else {
    // Large region: split using Patience unique matching anchors
    const anchors = depth < 6 ? findPatienceAnchors(oldLines, os, oe, newLines, ns, ne) : [];
    if (anchors.length > 0) {
      let prevO = os;
      let prevN = ns;
      for (const anchor of anchors) {
        if (anchor.oi > prevO || anchor.ni > prevN) {
          diffRangeOps(oldLines, prevO, anchor.oi, newLines, prevN, anchor.ni, ops, state, depth + 1);
        }
        ops.push({
          type: 'context',
          oldNo: anchor.oi + 1,
          newNo: anchor.ni + 1,
          text: oldLines[anchor.oi]
        });
        prevO = anchor.oi + 1;
        prevN = anchor.ni + 1;
      }
      if (prevO < oe || prevN < ne) {
        diffRangeOps(oldLines, prevO, oe, newLines, prevN, ne, ops, state, depth + 1);
      }
    } else {
      // Truly massive rewrite with no unique anchor lines: safe capped fallback
      state.truncated = true;
      const cap = 400;
      const oldCap = Math.min(m, cap);
      const newCap = Math.min(n, cap);
      for (let i = 0; i < oldCap; i++) {
        ops.push({ type: 'del', oldNo: os + i + 1, newNo: null, text: oldLines[os + i] });
      }
      if (m > cap) {
        ops.push({
          type: 'del',
          oldNo: null,
          newNo: null,
          text: `... (${m - cap} more removed lines omitted due to massive rewrite)`
        });
      }
      for (let j = 0; j < newCap; j++) {
        ops.push({ type: 'add', oldNo: null, newNo: ns + j + 1, text: newLines[ns + j] });
      }
      if (n > cap) {
        ops.push({
          type: 'add',
          oldNo: null,
          newNo: null,
          text: `... (${n - cap} more added lines omitted due to massive rewrite)`
        });
      }
    }
  }

  for (const op of suffixOps) ops.push(op);
}

// Fast, memory-safe Patience + LCS Unified Diff
function computeUnifiedDiff(oldText, newText, contextLines = 3) {
  const oldLines = String(oldText ?? '').replace(/\r\n/g, '\n').split('\n');
  const newLines = String(newText ?? '').replace(/\r\n/g, '\n').split('\n');

  const ops = [];
  const state = { truncated: false };
  diffRangeOps(oldLines, 0, oldLines.length, newLines, 0, newLines.length, ops, state, 0);

  let addedLines = 0;
  let removedLines = 0;
  const changeIndices = [];
  for (let idx = 0; idx < ops.length; idx++) {
    if (ops[idx].type === 'add') {
      addedLines++;
      changeIndices.push(idx);
    } else if (ops[idx].type === 'del') {
      removedLines++;
      changeIndices.push(idx);
    }
  }

  if (changeIndices.length === 0) {
    return { addedLines: 0, removedLines: 0, hunks: [], truncated: state.truncated };
  }

  const hunks = [];
  let rangeStart = Math.max(0, changeIndices[0] - contextLines);
  let rangeEnd = Math.min(ops.length - 1, changeIndices[0] + contextLines);

  for (let c = 1; c < changeIndices.length; c++) {
    const nextStart = Math.max(0, changeIndices[c] - contextLines);
    const nextEnd = Math.min(ops.length - 1, changeIndices[c] + contextLines);
    if (nextStart <= rangeEnd + 1) {
      rangeEnd = nextEnd;
    } else {
      hunks.push(buildHunk(ops.slice(rangeStart, rangeEnd + 1)));
      rangeStart = nextStart;
      rangeEnd = nextEnd;
    }
  }
  hunks.push(buildHunk(ops.slice(rangeStart, rangeEnd + 1)));

  return { addedLines, removedLines, hunks, truncated: state.truncated };
}

function buildHunk(slice) {
  const firstOld = slice.find((l) => l.oldNo !== null)?.oldNo || 0;
  const firstNew = slice.find((l) => l.newNo !== null)?.newNo || 0;
  const oldCount = slice.filter((l) => l.type !== 'add').length;
  const newCount = slice.filter((l) => l.type !== 'del').length;
  return {
    oldStart: firstOld,
    oldCount,
    newStart: firstNew,
    newCount,
    lines: slice
  };
}

function extractSignals(diffResult, fileMeta = {}) {
  if (fileMeta.isGeneratedManifest) return ['Asset Manifest'];
  const tags = new Set();
  const metaHay = `${fileMeta.label || ''} ${fileMeta.moduleName || ''} ${fileMeta.headerSummary || ''}`;
  for (const sig of SIGNAL_PATTERNS) {
    if (sig.re.test(metaHay)) tags.add(sig.tag);
  }
  for (const hunk of diffResult.hunks || []) {
    for (const line of hunk.lines) {
      if (line.type === 'context') continue;
      // Ignore single mega-long generated lines
      if (String(line.text || '').length > 4000) continue;
      for (const sig of SIGNAL_PATTERNS) {
        if (sig.re.test(line.text)) {
          tags.add(sig.tag);
        }
      }
    }
  }
  return Array.from(tags);
}

function compareStylesheets(oldCss = [], newCss = []) {
  const oldMap = new Map(oldCss.map((c) => [c.href, c]));
  const newMap = new Map(newCss.map((c) => [c.href, c]));

  const added = [];
  const removed = [];
  const modified = [];

  for (const [href, item] of newMap.entries()) {
    if (!oldMap.has(href)) {
      added.push(item);
    } else {
      const prev = oldMap.get(href);
      if (prev.sha256 && item.sha256 && prev.sha256 !== item.sha256) {
        modified.push({
          href,
          comment: item.comment || prev.comment || '',
          oldHash: prev.sha256,
          newHash: item.sha256,
          oldBytes: prev.byteLength || 0,
          newBytes: item.byteLength || 0
        });
      }
    }
  }

  for (const [href, item] of oldMap.entries()) {
    if (!newMap.has(href)) {
      removed.push(item);
    }
  }

  return { added, removed, modified };
}

const INJECTED_INLINE_PREVIEW_RE =
  /__CF\$cv\$params|\/cdn-cgi\/|challenge-platform|cloudflareinsights|rocket-loader|cf-beacon|contentDocument\|\|\(a\.contentWindow&&a\.contentWindow\.document\)/i;

function compareInlineScripts(oldInline = [], newInline = []) {
  const cleanOld = oldInline.filter((s) => !INJECTED_INLINE_PREVIEW_RE.test(String(s?.preview || '')));
  const cleanNew = newInline.filter((s) => !INJECTED_INLINE_PREVIEW_RE.test(String(s?.preview || '')));
  const oldMap = new Map(cleanOld.map((s) => [s.id, s]));
  const newMap = new Map(cleanNew.map((s) => [s.id, s]));
  const changes = [];

  for (const [id, item] of newMap.entries()) {
    if (!oldMap.has(id)) {
      changes.push({ type: 'added', id, newHash: item.hash, preview: item.preview });
    } else if (oldMap.get(id).hash !== item.hash) {
      changes.push({
        type: 'modified',
        id,
        oldHash: oldMap.get(id).hash,
        newHash: item.hash,
        preview: item.preview
      });
    }
  }
  for (const [id, item] of oldMap.entries()) {
    if (!newMap.has(id)) {
      changes.push({ type: 'removed', id, oldHash: item.hash, preview: item.preview });
    }
  }
  return changes;
}

function parseWatchKeywords(rawKeywords) {
  if (Array.isArray(rawKeywords)) {
    return rawKeywords.map((k) => String(k || '').trim().toLowerCase()).filter((k) => k.length >= 2);
  }
  return String(rawKeywords || '')
    .split(/[,;\n]+/)
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 2);
}

function matchWatchlistKeywords(diffReport, rawKeywords) {
  const keywords = parseWatchKeywords(rawKeywords);
  if (keywords.length === 0) return [];

  const matches = [];
  for (const kw of keywords) {
    const matchedFiles = new Set();
    let matchedInNotes = false;

    for (const note of diffReport.to?.notes || []) {
      if (String(note).toLowerCase().includes(kw)) {
        matchedInNotes = true;
      }
    }

    for (const f of diffReport.modifiedFiles || []) {
      if (f.isGeneratedManifest) {
        // Match only against actual added/modified/removed asset paths
        const assetHit = [
          ...(f.manifestDiff?.added || []),
          ...(f.manifestDiff?.modified || []),
          ...(f.manifestDiff?.removed || [])
        ].some((a) => String(a.path || '').toLowerCase().includes(kw));
        if (assetHit) matchedFiles.add(f.label);
        continue;
      }
      const metaHay = `${f.label} ${f.moduleName || ''} ${f.comment || ''} ${f.headerSummary || ''}`.toLowerCase();
      if (metaHay.includes(kw)) {
        matchedFiles.add(f.label);
        continue;
      }
      let hit = false;
      for (const hunk of f.hunks || []) {
        for (const l of hunk.lines || []) {
          if (l.type !== 'context' && String(l.text || '').toLowerCase().includes(kw)) {
            hit = true;
            break;
          }
        }
        if (hit) break;
      }
      if (hit) matchedFiles.add(f.label);
    }

    for (const f of diffReport.addedFiles || []) {
      const hay = `${f.label} ${f.headerSummary || ''} ${(f.analysisLines || f.previewLines || []).join(' ')}`.toLowerCase();
      if (hay.includes(kw)) matchedFiles.add(f.label);
    }

    if (matchedInNotes || matchedFiles.size > 0) {
      matches.push({
        keyword: kw,
        matchedInNotes,
        files: Array.from(matchedFiles).slice(0, 8)
      });
    }
  }
  return matches;
}

function compareSnapshots(oldSnap, newSnap, store, options = {}) {
  const contextLines = options.contextLines ?? 3;
  const scriptMatch = matchScripts(oldSnap?.scripts || [], newSnap?.scripts || []);
  const cssDiff = compareStylesheets(oldSnap?.stylesheets || [], newSnap?.stylesheets || []);
  const inlineDiff = compareInlineScripts(oldSnap?.inlineScripts || [], newSnap?.inlineScripts || []);

  const modifiedFiles = [];
  let totalAddedLines = 0;
  let totalRemovedLines = 0;

  for (const item of scriptMatch.modified) {
    const oldCode = store ? store.readCas(item.oldEntry.hash) : null;
    const newCode = store ? store.readCas(item.newEntry.hash) : null;

    let diff = null;
    let signals = [];
    let codeAvailable = false;
    let isGeneratedManifest = false;
    let manifestDiff = null;

    if (oldCode !== null && newCode !== null) {
      codeAvailable = true;
      const parsedManifest = diffGeneratedManifest(oldCode, newCode);
      if (parsedManifest) {
        isGeneratedManifest = true;
        manifestDiff = {
          kind: parsedManifest.kind,
          totalAssets: parsedManifest.totalAssets,
          added: parsedManifest.added,
          modified: parsedManifest.modified,
          removed: parsedManifest.removed
        };
        diff = parsedManifest.diff;
        signals = ['Asset Manifest'];
        totalAddedLines += diff.addedLines;
        totalRemovedLines += diff.removedLines;
      } else {
        diff = computeUnifiedDiff(oldCode, newCode, contextLines);
        signals = extractSignals(diff, {
          label: item.label,
          moduleName: item.newEntry.moduleName || item.oldEntry.moduleName,
          headerSummary: item.newEntry.headerSummary || item.oldEntry.headerSummary
        });
        totalAddedLines += diff.addedLines;
        totalRemovedLines += diff.removedLines;
      }
    }

    modifiedFiles.push({
      label: item.label,
      moduleName: item.newEntry.moduleName || item.oldEntry.moduleName || null,
      headerSummary: item.newEntry.headerSummary || item.oldEntry.headerSummary || '',
      comment: item.newEntry.comment || item.oldEntry.comment || '',
      matchMethod: item.matchMethod,
      oldHash: item.oldEntry.hash,
      newHash: item.newEntry.hash,
      oldIndex: item.oldEntry.index,
      newIndex: item.newEntry.index,
      codeAvailable,
      isGeneratedManifest,
      manifestDiff,
      addedLines: diff ? diff.addedLines : 0,
      removedLines: diff ? diff.removedLines : 0,
      truncated: diff ? diff.truncated : false,
      hunks: diff ? diff.hunks : [],
      signals
    });
  }

  const addedFiles = scriptMatch.added.map(({ entry, label }) => {
    const code = store ? store.readCas(entry.hash) : null;
    const lines = code !== null ? code.replace(/\r\n/g, '\n').split('\n') : [];
    totalAddedLines += lines.length;
    return {
      label,
      moduleName: entry.moduleName || null,
      headerSummary: entry.headerSummary || '',
      comment: entry.comment || '',
      hash: entry.hash,
      index: entry.index,
      lineCount: lines.length || entry.lineCount || 0,
      byteLength: entry.byteLength || 0,
      previewLines: lines.slice(0, 60),
      analysisLines: lines.slice(0, 260)
    };
  });

  const removedFiles = scriptMatch.removed.map(({ entry, label }) => {
    const code = store ? store.readCas(entry.hash) : null;
    const lineCount = code !== null ? code.split(/\r?\n/).length : entry.lineCount || 0;
    totalRemovedLines += lineCount;
    return {
      label,
      moduleName: entry.moduleName || null,
      headerSummary: entry.headerSummary || '',
      comment: entry.comment || '',
      hash: entry.hash,
      index: entry.index,
      lineCount,
      byteLength: entry.byteLength || 0
    };
  });

  const versionChanged = (oldSnap?.version || null) !== (newSnap?.version || null);
  const buildChanged = (oldSnap?.build || null) !== (newSnap?.build || null);
  const serverChanged = (oldSnap?.onlineServer || null) !== (newSnap?.onlineServer || null);
  const namedInlineDiff = inlineDiff.filter((c) => /^nc-/i.test(String(c.id || '')));
  const hasCodeChanges =
    modifiedFiles.length > 0 ||
    addedFiles.length > 0 ||
    removedFiles.length > 0 ||
    cssDiff.modified.length > 0 ||
    cssDiff.added.length > 0 ||
    cssDiff.removed.length > 0 ||
    namedInlineDiff.length > 0;

  let patchKind = 'none';
  if (versionChanged) {
    patchKind = 'official';
  } else if (buildChanged || hasCodeChanges || serverChanged) {
    patchKind = 'silent';
  }

  const oldNewsSet = new Set((oldSnap?.newsList || []).map((n) => n.url));
  const newNewsArticles = (newSnap?.newsList || []).filter((n) => !oldNewsSet.has(n.url));

  const report = {
    generatedAt: new Date().toISOString(),
    patchKind,
    versionChanged,
    buildChanged,
    serverChanged,
    from: {
      snapshotId: oldSnap?.snapshotId || 'none',
      version: oldSnap?.version || 'unknown',
      build: oldSnap?.build || 'unknown',
      date: oldSnap?.date || null,
      onlineServer: oldSnap?.onlineServer || null,
      scriptCount: (oldSnap?.scripts || []).length,
      cssCount: (oldSnap?.stylesheets || []).length
    },
    to: {
      snapshotId: newSnap?.snapshotId || 'none',
      version: newSnap?.version || 'unknown',
      build: newSnap?.build || 'unknown',
      date: newSnap?.date || null,
      force: Boolean(newSnap?.force),
      onlineServer: newSnap?.onlineServer || null,
      scriptCount: (newSnap?.scripts || []).length,
      cssCount: (newSnap?.stylesheets || []).length,
      note: newSnap?.note || '',
      notes: Array.isArray(newSnap?.notes) ? newSnap.notes : [],
      newsUrl: newSnap?.newsUrl || null,
      newsArticle: null
    },
    summary: {
      unchangedScripts: scriptMatch.unchangedCount,
      modifiedScripts: modifiedFiles.length,
      addedScripts: addedFiles.length,
      removedScripts: removedFiles.length,
      modifiedCss: cssDiff.modified.length,
      addedCss: cssDiff.added.length,
      removedCss: cssDiff.removed.length,
      inlineChanges: inlineDiff.length,
      totalAddedLines,
      totalRemovedLines
    },
    modifiedFiles,
    addedFiles,
    removedFiles,
    cssDiff,
    inlineDiff,
    newNewsArticles,
    datamine: null,
    serverMonitor: null,
    watchlistMatches: [],
    aiSummary: null
  };

  report.datamine = analyzeDatamine(report, newSnap?.build);
  report.serverMonitor = analyzeServerAndAnnouncements(oldSnap, newSnap, report);
  report.watchlistMatches = matchWatchlistKeywords(
    report,
    options.watchKeywords ?? process.env.DISCORD_WATCH_KEYWORDS ?? ''
  );

  return report;
}

module.exports = {
  matchScripts,
  parseGeneratedAssetManifest,
  diffGeneratedManifest,
  computeUnifiedDiff,
  extractSignals,
  parseWatchKeywords,
  matchWatchlistKeywords,
  compareSnapshots,
  displayLabelForScript
};
