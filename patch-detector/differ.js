'use strict';

const { analyzeDatamine } = require('./dataminer');
const { analyzeServerAndAnnouncements } = require('./server-monitor');

// Gameplay & system signal patterns (identifier-friendly for camelCase & SNAKE_CASE)
const SIGNAL_PATTERNS = [
  { tag: 'Combat/Skill', re: /(skill|dmg|damage|crit|cooldown|casttime|poison|burn|stun|buff|debuff|(?:^|[^a-z])(?:atk|matk|def|mdef|aoe|dps|cd)(?:[^a-z]|$))/i },
  { tag: 'Drop/Loot', re: /(drop|loot|droprate|chance|rarity|gacha|chest|reward|craft|fuse|synth|(?:^|[^a-z])rate(?:[^a-z]|$))/i },
  { tag: 'Monster/Boss', re: /(boss|monster|enemy|baphomet|spawn|minion|aggro|maxhp|(?:^|[^a-z])(?:mob|hp)(?:[^a-z]|$))/i },
  { tag: 'Economy/Trade', re: /(market|trade|shop|vend|price|gold|zeny|diamond|topup|premium|(?:^|[^a-z])(?:gem|tax|fee)(?:[^a-z]|$))/i },
  { tag: 'Pet/Rune', re: /(rune|equip|gear|weapon|armor|socket|upgrade|refine|(?:^|[^a-z])(?:pet|stat|option)(?:[^a-z]|$))/i },
  { tag: 'Auto/QoL', re: /(autofarm|autosupport|party|guild|quest|journal|channel|teleport|(?:^|[^a-z])(?:auto|map)(?:[^a-z]|$))/i },
  { tag: 'Auth/Security', re: /(verify|email|login|auth|token|anticheat|server|(?:^|[^a-z])(?:otp|ban|api)(?:[^a-z]|$))/i }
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
      // Pick closest index if duplicate module names exist
      candidates.sort((x, y) => Math.abs(x.index - r.index) - Math.abs(y.index - r.index));
      pair(r, candidates[0], 'moduleName');
    }
  }

  // Helper: two files that both explicitly declare DIFFERENT module names must never be paired as modified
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

// Fast, memory-safe LCS Unified Diff (prefix/suffix trimming + DP guard)
function computeUnifiedDiff(oldText, newText, contextLines = 3) {
  const oldLines = String(oldText ?? '').replace(/\r\n/g, '\n').split('\n');
  const newLines = String(newText ?? '').replace(/\r\n/g, '\n').split('\n');

  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  let oldEnd = oldLines.length - 1;
  let newEnd = newLines.length - 1;
  while (oldEnd >= prefix && newEnd >= prefix && oldLines[oldEnd] === newLines[newEnd]) {
    oldEnd--;
    newEnd--;
  }

  const midOld = oldLines.slice(prefix, oldEnd + 1);
  const midNew = newLines.slice(prefix, newEnd + 1);

  if (midOld.length === 0 && midNew.length === 0) {
    return { addedLines: 0, removedLines: 0, hunks: [], truncated: false };
  }

  const ops = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ type: 'context', oldNo: i + 1, newNo: i + 1, text: oldLines[i] });
  }

  let truncated = false;
  const MAX_DP_CELLS = 2_500_000;

  if (midOld.length === 0) {
    for (let j = 0; j < midNew.length; j++) {
      ops.push({ type: 'add', oldNo: null, newNo: prefix + j + 1, text: midNew[j] });
    }
  } else if (midNew.length === 0) {
    for (let i = 0; i < midOld.length; i++) {
      ops.push({ type: 'del', oldNo: prefix + i + 1, newNo: null, text: midOld[i] });
    }
  } else if (midOld.length * midNew.length <= MAX_DP_CELLS) {
    // Classic LCS table on trimmed middle window using compact Int32Array
    const m = midOld.length;
    const n = midNew.length;
    const width = n + 1;
    const dp = new Int32Array((m + 1) * width);

    for (let i = m - 1; i >= 0; i--) {
      const rowOffset = i * width;
      const nextRowOffset = (i + 1) * width;
      const aLine = midOld[i];
      for (let j = n - 1; j >= 0; j--) {
        if (aLine === midNew[j]) {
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
      if (midOld[i] === midNew[j]) {
        ops.push({ type: 'context', oldNo: prefix + i + 1, newNo: prefix + j + 1, text: midOld[i] });
        i++;
        j++;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
        ops.push({ type: 'del', oldNo: prefix + i + 1, newNo: null, text: midOld[i] });
        i++;
      } else {
        ops.push({ type: 'add', oldNo: null, newNo: prefix + j + 1, text: midNew[j] });
        j++;
      }
    }
    while (i < m) {
      ops.push({ type: 'del', oldNo: prefix + i + 1, newNo: null, text: midOld[i] });
      i++;
    }
    while (j < n) {
      ops.push({ type: 'add', oldNo: null, newNo: prefix + j + 1, text: midNew[j] });
      j++;
    }
  } else {
    // Fallback for massive rewrites: map exact unique lines to avoid OOM/freeze
    truncated = true;
    const cap = 400;
    const oldSlice = midOld.slice(0, cap);
    const newSlice = midNew.slice(0, cap);
    for (let i = 0; i < oldSlice.length; i++) {
      ops.push({ type: 'del', oldNo: prefix + i + 1, newNo: null, text: oldSlice[i] });
    }
    if (midOld.length > cap) {
      ops.push({
        type: 'del',
        oldNo: null,
        newNo: null,
        text: `... (${midOld.length - cap} more removed lines omitted due to massive rewrite)`
      });
    }
    for (let j = 0; j < newSlice.length; j++) {
      ops.push({ type: 'add', oldNo: null, newNo: prefix + j + 1, text: newSlice[j] });
    }
    if (midNew.length > cap) {
      ops.push({
        type: 'add',
        oldNo: null,
        newNo: null,
        text: `... (${midNew.length - cap} more added lines omitted due to massive rewrite)`
      });
    }
  }

  for (let k = oldEnd + 1; k < oldLines.length; k++) {
    const newIdx = newEnd + 1 + (k - (oldEnd + 1));
    ops.push({ type: 'context', oldNo: k + 1, newNo: newIdx + 1, text: oldLines[k] });
  }

  // Group into unified diff hunks with surrounding contextLines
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
    return { addedLines: 0, removedLines: 0, hunks: [], truncated };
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

  return { addedLines, removedLines, hunks, truncated };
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

function extractSignals(diffResult) {
  const tags = new Set();
  for (const hunk of diffResult.hunks || []) {
    for (const line of hunk.lines) {
      if (line.type === 'context') continue;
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

function compareInlineScripts(oldInline = [], newInline = []) {
  const oldMap = new Map(oldInline.map((s) => [s.id, s]));
  const newMap = new Map(newInline.map((s) => [s.id, s]));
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
      const hay = `${f.label} ${f.headerSummary || ''} ${(f.previewLines || []).join(' ')}`.toLowerCase();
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

    if (oldCode !== null && newCode !== null) {
      codeAvailable = true;
      diff = computeUnifiedDiff(oldCode, newCode, contextLines);
      signals = extractSignals(diff);
      totalAddedLines += diff.addedLines;
      totalRemovedLines += diff.removedLines;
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
      addedLines: diff ? diff.addedLines : 0,
      removedLines: diff ? diff.removedLines : 0,
      truncated: diff ? diff.truncated : false,
      hunks: diff ? diff.hunks : [],
      signals
    });
  }

  const addedFiles = scriptMatch.added.map(({ entry, label }) => {
    const code = store ? store.readCas(entry.hash) : null;
    const lines = code !== null ? code.split(/\r?\n/) : [];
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
      previewLines: lines.slice(0, 40)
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
  const hasCodeChanges =
    modifiedFiles.length > 0 ||
    addedFiles.length > 0 ||
    removedFiles.length > 0 ||
    cssDiff.modified.length > 0 ||
    cssDiff.added.length > 0 ||
    cssDiff.removed.length > 0 ||
    inlineDiff.length > 0;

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
      newsUrl: newSnap?.newsUrl || null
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
  computeUnifiedDiff,
  extractSignals,
  parseWatchKeywords,
  matchWatchlistKeywords,
  compareSnapshots,
  displayLabelForScript
};
