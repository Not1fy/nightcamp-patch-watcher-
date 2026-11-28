'use strict';

const ANNOUNCEMENT_FILE_RE =
  /(announce|annpop|annstrip|annkeys|megaticker|banner|srvsel|server|maint|event|season|checkin|bossrace|topup|promo|code\.js|mail\.js)/i;

function extractDomainMigrationMap(indexHtml) {
  const html = String(indexHtml || '');
  const scriptMatch = html.match(/<script\b[^>]*id=["']nc-move-carry["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!scriptMatch) return {};
  const body = scriptMatch[1];
  const mapMatch = body.match(/\bvar\s+M\s*=\s*(\{[^}]+\})/);
  if (!mapMatch) return {};
  try {
    const parsed = JSON.parse(mapMatch[1]);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const clean = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof k === 'string' && typeof v === 'string') {
          clean[k] = v;
        }
      }
      return clean;
    }
  } catch {
    // ignore malformed inline map
  }
  return {};
}

function parseOnlineServerList(metaContent, redirectOnlineServer) {
  const set = new Set();
  if (redirectOnlineServer) set.add(String(redirectOnlineServer).trim());
  if (metaContent) {
    for (const part of String(metaContent).split(/[\s,;]+/)) {
      const trimmed = part.trim();
      if (/^https?:\/\//i.test(trimmed)) {
        set.add(trimmed);
      }
    }
  }
  return Array.from(set).sort();
}

function analyzeServerAndAnnouncements(oldSnap, newSnap, diffReport) {
  const oldServers = new Set(
    Array.isArray(oldSnap?.onlineServerList)
      ? oldSnap.onlineServerList
      : parseOnlineServerList(oldSnap?.onlineServer, oldSnap?.onlineServer)
  );
  const newServers = new Set(
    Array.isArray(newSnap?.onlineServerList)
      ? newSnap.onlineServerList
      : parseOnlineServerList(newSnap?.onlineServer, newSnap?.onlineServer)
  );

  const serverChanges = [];
  for (const s of newServers) {
    if (!oldServers.has(s)) {
      serverChanges.push({ type: 'added', server: s });
    }
  }
  for (const s of oldServers) {
    if (!newServers.has(s)) {
      serverChanges.push({ type: 'removed', server: s });
    }
  }

  const oldMap = oldSnap?.domainMigrationMap || {};
  const newMap = newSnap?.domainMigrationMap || {};
  const domainChanges = [];

  for (const [fromDomain, toDomain] of Object.entries(newMap)) {
    if (!Object.prototype.hasOwnProperty.call(oldMap, fromDomain)) {
      domainChanges.push({ type: 'added', from: fromDomain, to: toDomain });
    } else if (oldMap[fromDomain] !== toDomain) {
      domainChanges.push({ type: 'changed', from: fromDomain, oldTo: oldMap[fromDomain], to: toDomain });
    }
  }
  for (const [fromDomain, toDomain] of Object.entries(oldMap)) {
    if (!Object.prototype.hasOwnProperty.call(newMap, fromDomain)) {
      domainChanges.push({ type: 'removed', from: fromDomain, to: toDomain });
    }
  }

  const announcementFiles = [];
  for (const f of diffReport.modifiedFiles || []) {
    const hay = `${f.label} ${f.moduleName || ''} ${f.comment || ''} ${f.headerSummary || ''}`;
    if (ANNOUNCEMENT_FILE_RE.test(hay)) {
      const previewLines = [];
      for (const hunk of f.hunks || []) {
        for (const l of hunk.lines || []) {
          if (l.type === 'add' && l.text.trim()) {
            previewLines.push(l.text.trim().slice(0, 120));
            if (previewLines.length >= 4) break;
          }
        }
        if (previewLines.length >= 4) break;
      }
      announcementFiles.push({
        label: f.label,
        kind: 'modified',
        addedLines: f.addedLines,
        removedLines: f.removedLines,
        preview: previewLines
      });
    }
  }

  for (const f of diffReport.addedFiles || []) {
    const hay = `${f.label} ${f.moduleName || ''} ${f.comment || ''} ${f.headerSummary || ''}`;
    if (ANNOUNCEMENT_FILE_RE.test(hay)) {
      announcementFiles.push({
        label: f.label,
        kind: 'added',
        addedLines: f.lineCount,
        removedLines: 0,
        preview: (f.previewLines || []).slice(0, 3).map((x) => x.trim().slice(0, 120))
      });
    }
  }

  const hasServerChanges = serverChanges.length > 0 || domainChanges.length > 0 || Boolean(diffReport.serverChanged);
  const hasAnnouncementChanges = announcementFiles.length > 0;

  return {
    hasServerChanges,
    hasAnnouncementChanges,
    currentServers: Array.from(newServers),
    serverChanges,
    domainChanges,
    announcementFiles
  };
}

module.exports = {
  extractDomainMigrationMap,
  parseOnlineServerList,
  analyzeServerAndAnnouncements
};
