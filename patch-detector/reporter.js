'use strict';

const USE_COLOR = !process.env.NO_COLOR && Boolean(process.stdout.isTTY);

const C = {
  reset: USE_COLOR ? '\x1b[0m' : '',
  bold: USE_COLOR ? '\x1b[1m' : '',
  dim: USE_COLOR ? '\x1b[2m' : '',
  red: USE_COLOR ? '\x1b[31m' : '',
  green: USE_COLOR ? '\x1b[32m' : '',
  yellow: USE_COLOR ? '\x1b[33m' : '',
  blue: USE_COLOR ? '\x1b[34m' : '',
  magenta: USE_COLOR ? '\x1b[35m' : '',
  cyan: USE_COLOR ? '\x1b[36m' : '',
  white: USE_COLOR ? '\x1b[37m' : '',
  bgRed: USE_COLOR ? '\x1b[41m' : '',
  bgYellow: USE_COLOR ? '\x1b[43m' : ''
};

const CATEGORY_META = {
  new: { label: '✨ เนื้อหาและระบบใหม่', short: 'ระบบใหม่', cls: 'cat-new', emoji: '✨' },
  balance: { label: '⚖️ ปรับสมดุลและตัวเลข', short: 'ปรับสมดุล', cls: 'cat-balance', emoji: '⚖️' },
  qol: { label: '🛠️ ปรับปรุงระบบ & QoL', short: 'QoL', cls: 'cat-qol', emoji: '🛠️' },
  bugfix: { label: '🐛 แก้ไขบั๊ก & เสถียรภาพ', short: 'แก้บั๊ก', cls: 'cat-bugfix', emoji: '🐛' },
  silent: { label: '🕵️ แอบแก้ลับในโค้ด', short: 'แอบแก้ลับ', cls: 'cat-silent', emoji: '🕵️' },
  server: { label: '📡 เซิร์ฟเวอร์ & ความปลอดภัย', short: 'เซิร์ฟเวอร์', cls: 'cat-server', emoji: '📡' }
};

function getCategoryMeta(type) {
  return CATEGORY_META[String(type || '').toLowerCase()] || CATEGORY_META.qol;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHttpUrl(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    // ignore
  }
  return '';
}

function formatThaiTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function formatThaiDateOnly(iso) {
  if (!iso) return 'ไม่ระบุวันที่';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

function formatThaiClockOnly(iso) {
  if (!iso) return '--:-- น.';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:-- น.';
  const hm = d.toLocaleTimeString('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  return `${hm} น.`;
}

function getBangkokDateKey(iso) {
  const d = new Date(iso || Date.now());
  if (Number.isNaN(d.getTime())) return '0000-00-00';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value || '0000';
  const m = parts.find((p) => p.type === 'month')?.value || '00';
  const day = parts.find((p) => p.type === 'day')?.value || '00';
  return `${y}-${m}-${day}`;
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function filterFiles(list, filterKeyword) {
  if (!filterKeyword) return list;
  const kw = String(filterKeyword).toLowerCase().trim();
  if (!kw) return list;

  return list.filter((item) => {
    const hay = [
      item.label,
      item.moduleName,
      item.headerSummary,
      item.comment,
      ...(item.signals || [])
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (hay.includes(kw)) return true;

    for (const hunk of item.hunks || []) {
      for (const line of hunk.lines || []) {
        if (line.type !== 'context' && String(line.text || '').toLowerCase().includes(kw)) {
          return true;
        }
      }
    }
    return false;
  });
}

function buildTimelineEntry(diffReport, htmlFileName, mdFileName) {
  const ai = diffReport.aiSummary && diffReport.aiSummary.ok ? diffReport.aiSummary : null;
  const dm = diffReport.datamine || {};
  return {
    reportFile: htmlFileName,
    mdFile: mdFileName,
    date: diffReport.to?.date || diffReport.generatedAt || new Date().toISOString(),
    generatedAt: diffReport.generatedAt || new Date().toISOString(),
    patchKind: diffReport.patchKind || 'silent',
    force: Boolean(diffReport.to?.force),
    fromVersion: diffReport.from?.version || 'unknown',
    toVersion: diffReport.to?.version || 'unknown',
    fromBuild: diffReport.from?.build || 'unknown',
    toBuild: diffReport.to?.build || 'unknown',
    newsUrl: diffReport.to?.newsUrl || null,
    summary: {
      modifiedScripts: diffReport.summary?.modifiedScripts || 0,
      addedScripts: diffReport.summary?.addedScripts || 0,
      removedScripts: diffReport.summary?.removedScripts || 0,
      totalAddedLines: diffReport.summary?.totalAddedLines || 0,
      totalRemovedLines: diffReport.summary?.totalRemovedLines || 0
    },
    watchlist: (diffReport.watchlistMatches || []).map((w) => w.keyword),
    notes: Array.isArray(diffReport.to?.notes) ? diffReport.to.notes.slice(0, 15) : [],
    ai: ai
      ? {
          model: ai.model || '',
          headline: ai.headline || '',
          impactLevel: ai.impactLevel || 'medium',
          tldr: ai.tldr || '',
          categories: Array.isArray(ai.categories) ? ai.categories : [],
          gamerSummary: Array.isArray(ai.gamerSummary) ? ai.gamerSummary : [],
          hiddenChanges: Array.isArray(ai.hiddenChanges) ? ai.hiddenChanges : []
        }
      : null,
    numericTweaks: Array.isArray(dm.numericTweaks) ? dm.numericTweaks.slice(0, 12) : [],
    newImagesCount: Array.isArray(dm.newImages) ? dm.newImages.length : 0,
    devCommentsCount: Array.isArray(dm.devComments) ? dm.devComments.length : 0
  };
}

function printDiffConsole(diffReport, options = {}) {
  const { full = false, filter = null, maxLinesPerFile = 28 } = options;
  const isSilent = diffReport.patchKind === 'silent';

  const headerTag =
    diffReport.patchKind === 'official'
      ? `${C.bgRed}${C.white}${C.bold} NEW OFFICIAL PATCH ${C.reset}`
      : isSilent
        ? `${C.bgYellow}${C.bold} SILENT HOTFIX / BUILD CHANGE ${C.reset}`
        : `${C.cyan}${C.bold} NO CHANGES ${C.reset}`;

  console.log('');
  console.log(`${C.cyan}${'═'.repeat(68)}${C.reset}`);
  console.log(`  ${headerTag}  ${C.bold}v${diffReport.from.version} -> v${diffReport.to.version}${C.reset}`);
  console.log(`${C.cyan}${'═'.repeat(68)}${C.reset}`);
  console.log(`  ${C.dim}Build  :${C.reset} ${diffReport.from.build} ${C.cyan}->${C.reset} ${C.bold}${diffReport.to.build}${C.reset}`);
  console.log(
    `  ${C.dim}Date   :${C.reset} ${formatThaiTime(diffReport.to.date)}  ${
      diffReport.to.force ? `${C.red}${C.bold}[FORCE RELOAD]${C.reset}` : `${C.green}[Soft Update]${C.reset}`
    }`
  );
  if (diffReport.serverChanged) {
    console.log(
      `  ${C.yellow}Server :${C.reset} ${diffReport.from.onlineServer || '-'} -> ${diffReport.to.onlineServer || '-'}`
    );
  }
  if (diffReport.to.newsUrl) {
    console.log(`  ${C.dim}News   :${C.reset} ${C.cyan}${diffReport.to.newsUrl}${C.reset}`);
  }
  if (diffReport.newNewsArticles && diffReport.newNewsArticles.length > 0) {
    for (const art of diffReport.newNewsArticles) {
      if (art.url !== diffReport.to.newsUrl) {
        console.log(`  ${C.dim}Article:${C.reset} ${C.cyan}${art.url}${C.reset} (${formatThaiTime(art.lastmod)})`);
      }
    }
  }

  if (diffReport.aiSummary && diffReport.aiSummary.ok) {
    const ai = diffReport.aiSummary;
    console.log(`\n  ${C.bold}${C.magenta}🤖 AI วิเคราะห์เจาะลึก (${ai.model} | Impact: ${ai.impactLevel.toUpperCase()}):${C.reset}`);
    console.log(`     ${C.bold}${ai.headline}${C.reset}`);
    if (ai.categories && ai.categories.length > 0) {
      for (const cat of ai.categories) {
        const meta = getCategoryMeta(cat.type);
        console.log(`\n     ${C.cyan}${C.bold}[${meta.short}] ${cat.title}${C.reset}`);
        for (const b of cat.bullets || []) {
          console.log(`       • ${b}`);
        }
      }
    } else {
      for (const item of ai.gamerSummary || []) {
        console.log(`     • ${item}`);
      }
    }
    if (ai.hiddenChanges && ai.hiddenChanges.length > 0) {
      console.log(`\n     ${C.yellow}${C.bold}🕵️ แอบแก้ลับในโค้ด (ไม่พบใน Patch Notes):${C.reset}`);
      for (const h of ai.hiddenChanges) {
        console.log(`       - ${h}`);
      }
    }
  }

  if (diffReport.watchlistMatches && diffReport.watchlistMatches.length > 0) {
    const kwList = diffReport.watchlistMatches.map((w) => w.keyword).join(', ');
    console.log(`\n  ${C.bgYellow}${C.bold} ⭐ WATCHLIST MATCH ${C.reset} ${C.yellow}${kwList}${C.reset}`);
  }

  if (diffReport.serverMonitor && (diffReport.serverMonitor.hasServerChanges || diffReport.serverMonitor.hasAnnouncementChanges)) {
    const sm = diffReport.serverMonitor;
    console.log(`\n  ${C.bold}${C.cyan}📡 Server & In-Game Announcement Monitor:${C.reset}`);
    for (const sc of sm.serverChanges || []) {
      console.log(`     • Server ${sc.type.toUpperCase()}: ${sc.server}`);
    }
    for (const dc of sm.domainChanges || []) {
      console.log(`     • World Domain ${dc.type.toUpperCase()}: ${dc.from} -> ${dc.to}`);
    }
    for (const af of sm.announcementFiles || []) {
      console.log(`     • Banner/Event Module: ${af.label} (+${af.addedLines}/-${af.removedLines})`);
    }
  }

  if (diffReport.datamine && diffReport.datamine.totalFindings > 0) {
    const dm = diffReport.datamine;
    console.log(`\n  ${C.bold}${C.cyan}🕵️ Datamine & Spoiler Radar:${C.reset}`);
    if (dm.newImages.length > 0) {
      console.log(`     🖼️ รูปภาพ/สไปรต์ใหม่ (${dm.newImages.length}): ${dm.newImages.slice(0, 6).map((x) => x.path).join(', ')}${dm.newImages.length > 6 ? ' ...' : ''}`);
    }
    if (dm.numericTweaks.length > 0) {
      console.log(`     ⚖️ ปรับตัวเลขสมดุล (${dm.numericTweaks.length}):`);
      for (const t of dm.numericTweaks.slice(0, 10)) {
        const pct = t.deltaPct !== null ? ` (${t.deltaPct > 0 ? '+' : ''}${t.deltaPct}%)` : '';
        console.log(`        • [${t.file}] ${t.key}: ${t.oldVal} -> ${t.newVal}${pct}`);
      }
    }
    if (dm.devComments && dm.devComments.length > 0) {
      console.log(`     💬 Dev Comments ที่แกะได้ (${dm.devComments.length}):`);
      for (const dc of dm.devComments.slice(0, 5)) {
        console.log(`        • [${dc.file}] ${dc.text.slice(0, 140)}`);
      }
    }
    if (dm.newEntities.length > 0) {
      console.log(`     ✨ ID/ชื่อใหม่ที่พบ (${dm.newEntities.length}): ${dm.newEntities.slice(0, 8).map((e) => e.value).join(', ')}`);
    }
  }

  if (diffReport.to.notes && diffReport.to.notes.length > 0) {
    console.log(`\n  ${C.bold}${C.yellow}📋 Patch Notes (${diffReport.to.notes.length} รายการ):${C.reset}`);
    for (const note of diffReport.to.notes) {
      console.log(`     • ${note}`);
    }
  }

  const s = diffReport.summary;
  console.log(`\n  ${C.bold}🔍 Deep Code Diff Summary:${C.reset}`);
  console.log(
    `     JS Scripts : ${C.yellow}${s.modifiedScripts} แก้ไข${C.reset} | ${C.green}+${s.addedScripts} เพิ่มใหม่${C.reset} | ${C.red}-${s.removedScripts} ลบออก${C.reset} | ${C.dim}${s.unchangedScripts} เหมือนเดิม${C.reset}`
  );
  console.log(
    `     Lines Diff : ${C.green}+${s.totalAddedLines}${C.reset} / ${C.red}-${s.totalRemovedLines}${C.reset} บรรทัด`
  );
  if (s.modifiedCss || s.addedCss || s.removedCss) {
    console.log(
      `     CSS Styles : ${C.yellow}${s.modifiedCss} แก้ไข${C.reset} | ${C.green}+${s.addedCss} เพิ่มใหม่${C.reset} | ${C.red}-${s.removedCss} ลบออก${C.reset}`
    );
  }
  if (s.inlineChanges) {
    console.log(`     Inline JS  : ${C.yellow}${s.inlineChanges} จุดใน index.html เปลี่ยนแปลง${C.reset}`);
  }

  const modFiles = filterFiles(diffReport.modifiedFiles, filter);
  const addFiles = filterFiles(diffReport.addedFiles, filter);
  const remFiles = filterFiles(diffReport.removedFiles, filter);

  if (filter) {
    console.log(
      `\n  ${C.magenta}🔎 ตัวกรอง "${filter}": พบ ${modFiles.length} แก้ไข, ${addFiles.length} เพิ่ม, ${remFiles.length} ลบ${C.reset}`
    );
  }

  if (modFiles.length > 0) {
    console.log(`\n  ${C.bold}${C.yellow}── ไฟล์ JS ที่ถูกแก้ไข (${modFiles.length}) ──${C.reset}`);
    for (const f of modFiles) {
      const sigStr = f.signals.length > 0 ? ` ${C.magenta}[${f.signals.join(', ')}]${C.reset}` : '';
      const countStr = f.codeAvailable
        ? `${C.green}+${f.addedLines}${C.reset}/${C.red}-${f.removedLines}${C.reset}`
        : `${C.dim}(ไม่มีแคชโค้ดเก่าไว้เทียบ)${C.reset}`;
      console.log(
        `  ${C.yellow}✎${C.reset} ${C.bold}${f.label}${C.reset}  (${countStr}) ${C.dim}[${f.matchMethod}: ${f.oldHash.slice(0, 8)}->${f.newHash.slice(0, 8)}]${C.reset}${sigStr}`
      );
      if (f.headerSummary) {
        console.log(`     ${C.dim}${f.headerSummary}${C.reset}`);
      }

      if (f.codeAvailable && f.hunks.length > 0) {
        let printed = 0;
        const limit = full ? Infinity : maxLinesPerFile;
        for (const hunk of f.hunks) {
          if (printed >= limit) break;
          console.log(
            `     ${C.cyan}@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@${C.reset}`
          );
          for (const line of hunk.lines) {
            if (printed >= limit) break;
            const trimmed = line.text.length > 160 && !full ? `${line.text.slice(0, 160)}…` : line.text;
            if (line.type === 'add') {
              console.log(`     ${C.green}+ ${trimmed}${C.reset}`);
              printed++;
            } else if (line.type === 'del') {
              console.log(`     ${C.red}- ${trimmed}${C.reset}`);
              printed++;
            } else if (full) {
              console.log(`     ${C.dim}  ${trimmed}${C.reset}`);
              printed++;
            }
          }
        }
        const totalChanged = f.addedLines + f.removedLines;
        if (!full && totalChanged > limit) {
          console.log(
            `     ${C.dim}... ซ่อนอีก ${totalChanged - limit} บรรทัด (เปิดไฟล์ HTML Report หรือรัน diff --full เพื่อดูทั้งหมด)${C.reset}`
          );
        }
      }
    }
  }

  if (addFiles.length > 0) {
    console.log(`\n  ${C.bold}${C.green}── ไฟล์ JS ที่เพิ่มใหม่ (${addFiles.length}) ──${C.reset}`);
    for (const f of addFiles) {
      console.log(
        `  ${C.green}+${C.reset} ${C.bold}${f.label}${C.reset} ${C.dim}(${f.lineCount} lines, /cas/${f.hash}.js)${C.reset}`
      );
      if (f.headerSummary) {
        console.log(`     ${C.dim}${f.headerSummary}${C.reset}`);
      }
    }
  }

  if (remFiles.length > 0) {
    console.log(`\n  ${C.bold}${C.red}── ไฟล์ JS ที่ถูกลบออก (${remFiles.length}) ──${C.reset}`);
    for (const f of remFiles) {
      console.log(
        `  ${C.red}-${C.reset} ${C.bold}${f.label}${C.reset} ${C.dim}(${f.lineCount} lines, /cas/${f.hash}.js)${C.reset}`
      );
    }
  }

  const { modified: modCss, added: addCss, removed: remCss } = diffReport.cssDiff;
  if (modCss.length + addCss.length + remCss.length > 0) {
    console.log(`\n  ${C.bold}${C.cyan}── CSS Stylesheets ที่เปลี่ยนแปลง ──${C.reset}`);
    for (const c of modCss) {
      console.log(`  ${C.yellow}✎${C.reset} ${c.href} ${C.dim}(${formatBytes(c.oldBytes)} -> ${formatBytes(c.newBytes)})${C.reset}`);
    }
    for (const c of addCss) {
      console.log(`  ${C.green}+${C.reset} ${c.href}`);
    }
    for (const c of remCss) {
      console.log(`  ${C.red}-${C.reset} ${c.href}`);
    }
  }

  console.log(`${C.cyan}${'─'.repeat(68)}${C.reset}`);
}

function generateMarkdownReport(diffReport) {
  const lines = [];
  const badge =
    diffReport.patchKind === 'official'
      ? 'Official Patch'
      : diffReport.patchKind === 'silent'
        ? 'Silent Hotfix / Build Change'
        : 'No Changes';

  lines.push(`# Night Camp Patch Diff: v${diffReport.from.version} -> v${diffReport.to.version}`);
  lines.push('');
  lines.push(`- **ประเภท:** ${badge}`);
  lines.push(`- **Build:** \`${diffReport.from.build}\` -> \`${diffReport.to.build}\``);
  lines.push(`- **วันที่ Build ใหม่:** ${diffReport.to.date || '-'} (${formatThaiTime(diffReport.to.date)})`);
  lines.push(`- **Force Reload:** ${diffReport.to.force ? 'Yes (`force: true`)' : 'No'}`);
  if (diffReport.to.onlineServer) {
    lines.push(`- **Online Server:** \`${diffReport.to.onlineServer}\``);
  }
  if (diffReport.to.newsUrl) {
    lines.push(`- **ประกาศแพตช์ฉบับเต็ม:** ${diffReport.to.newsUrl}`);
  }
  lines.push('');

  if (diffReport.aiSummary && diffReport.aiSummary.ok) {
    const ai = diffReport.aiSummary;
    lines.push(`## 🤖 AI วิเคราะห์แพตช์เจาะลึก (\`${ai.model}\` · Impact: \`${ai.impactLevel}\`)`);
    lines.push('');
    lines.push(`> **${ai.headline}**`);
    if (ai.tldr) {
      lines.push(`> *${ai.tldr}*`);
    }
    lines.push('');

    if (Array.isArray(ai.categories) && ai.categories.length > 0) {
      for (const cat of ai.categories) {
        const meta = getCategoryMeta(cat.type);
        const fileTags = cat.files?.length ? ` *(${cat.files.map((x) => `\`${x}\``).join(', ')})*` : '';
        lines.push(`### ${cat.title} — \`${meta.short}\`${fileTags}`);
        for (const b of cat.bullets || []) {
          lines.push(`- ${b}`);
        }
        lines.push('');
      }
    } else {
      for (const item of ai.gamerSummary || []) {
        lines.push(`- ${item}`);
      }
      lines.push('');
    }

    if (ai.hiddenChanges && ai.hiddenChanges.length > 0) {
      lines.push('### 🕵️ สิ่งที่แอบแก้ลับในโค้ด (Silent / Unannounced)');
      for (const h of ai.hiddenChanges) {
        lines.push(`- ${h}`);
      }
      lines.push('');
    }
  }

  if (diffReport.watchlistMatches && diffReport.watchlistMatches.length > 0) {
    lines.push('## ⭐ Watchlist Keywords Matched');
    for (const w of diffReport.watchlistMatches) {
      lines.push(`- **\`${w.keyword}\`** — ${w.files.length ? w.files.map((x) => `\`${x}\``).join(', ') : 'Patch Notes'}`);
    }
    lines.push('');
  }

  if (diffReport.serverMonitor && (diffReport.serverMonitor.hasServerChanges || diffReport.serverMonitor.hasAnnouncementChanges)) {
    const sm = diffReport.serverMonitor;
    lines.push('## 📡 Server & In-Game Announcement Changes');
    for (const sc of sm.serverChanges || []) {
      lines.push(`- Server ${sc.type}: \`${sc.server}\``);
    }
    for (const dc of sm.domainChanges || []) {
      lines.push(`- World Domain ${dc.type}: \`${dc.from}\` → \`${dc.to}\``);
    }
    for (const af of sm.announcementFiles || []) {
      lines.push(`- Announcement/Event Module: \`${af.label}\` (+${af.addedLines}/-${af.removedLines})`);
    }
    lines.push('');
  }

  if (diffReport.datamine && diffReport.datamine.totalFindings > 0) {
    const dm = diffReport.datamine;
    lines.push('## 🕵️ Datamine & Spoiler Radar');
    if (dm.numericTweaks.length > 0) {
      lines.push('');
      lines.push('| ไฟล์ | ตัวแปร/ค่าพลัง | เดิม | ใหม่ | เปลี่ยนแปลง |');
      lines.push('| :--- | :--- | ---: | ---: | ---: |');
      for (const t of dm.numericTweaks.slice(0, 40)) {
        const pct = t.deltaPct !== null ? `${t.deltaPct > 0 ? '+' : ''}${t.deltaPct}%` : '-';
        lines.push(`| \`${t.file}\` | \`${t.key}\` | ${t.oldVal} | ${t.newVal} | ${pct} |`);
      }
    }
    if (dm.devComments && dm.devComments.length > 0) {
      lines.push('');
      lines.push(`### 💬 Developer Comments ที่แกะได้จากโค้ด (${dm.devComments.length})`);
      for (const dc of dm.devComments.slice(0, 25)) {
        lines.push(`- **\`${dc.file}\`** (${dc.action}): ${dc.text}`);
      }
    }
    if (dm.newImages.length > 0) {
      lines.push('');
      lines.push(`### 🖼️ รูปภาพ/สไปรต์ใหม่และอัปเดต (${dm.newImages.length})`);
      for (const img of dm.newImages.slice(0, 32)) {
        const tag = img.status === 'updated' ? '[UPDATED] ' : '';
        lines.push(`- ${tag}\`${img.path}\` *(จาก \`${img.file}\`)* — ${img.url}`);
      }
    }
    if (dm.newEntities.length > 0) {
      lines.push('');
      lines.push(`### ✨ ชื่อ/ID ใหม่ที่พบในโค้ด (${dm.newEntities.length})`);
      for (const e of dm.newEntities.slice(0, 30)) {
        lines.push(`- **${e.value}** (\`${e.kind}\` ใน \`${e.file}\`)`);
      }
    }
    lines.push('');
  }

  if (diffReport.to.notes && diffReport.to.notes.length > 0) {
    lines.push('## Patch Notes (จาก version.json)');
    for (const note of diffReport.to.notes) {
      lines.push(`- ${note}`);
    }
    lines.push('');
  }

  const s = diffReport.summary;
  lines.push('## สรุปการเปลี่ยนแปลงระดับไฟล์ (Deep Diff)');
  lines.push('');
  lines.push('| หมวด | แก้ไข | เพิ่มใหม่ | ลบออก | ไม่เปลี่ยน |');
  lines.push('| :--- | ---: | ---: | ---: | ---: |');
  lines.push(`| JS Modules (\`/cas/*.js\`) | ${s.modifiedScripts} | ${s.addedScripts} | ${s.removedScripts} | ${s.unchangedScripts} |`);
  lines.push(`| CSS Stylesheets | ${s.modifiedCss} | ${s.addedCss} | ${s.removedCss} | - |`);
  lines.push(`| Total Diff Lines | +${s.totalAddedLines} / -${s.totalRemovedLines} | - | - | - |`);
  lines.push('');

  if (diffReport.addedFiles.length > 0) {
    lines.push(`## ไฟล์ JS ที่เพิ่มใหม่ (${diffReport.addedFiles.length})`);
    for (const f of diffReport.addedFiles) {
      lines.push(`- **\`${f.label}\`** (\`/cas/${f.hash}.js\`, ${f.lineCount} lines)${f.headerSummary ? ` — ${f.headerSummary}` : ''}`);
    }
    lines.push('');
  }

  if (diffReport.removedFiles.length > 0) {
    lines.push(`## ไฟล์ JS ที่ถูกลบออก (${diffReport.removedFiles.length})`);
    for (const f of diffReport.removedFiles) {
      lines.push(`- **\`${f.label}\`** (\`/cas/${f.hash}.js\`, ${f.lineCount} lines)`);
    }
    lines.push('');
  }

  if (diffReport.modifiedFiles.length > 0) {
    lines.push(`## รายละเอียดโค้ดที่แก้ไข (${diffReport.modifiedFiles.length} ไฟล์)`);
    lines.push('');
    for (const f of diffReport.modifiedFiles) {
      const sigs = f.signals.length > 0 ? ` | Tags: ${f.signals.join(', ')}` : '';
      lines.push(`### \`${f.label}\` (+${f.addedLines} / -${f.removedLines})`);
      lines.push(`- Match: \`${f.matchMethod}\` | \`${f.oldHash}\` -> \`${f.newHash}\`${sigs}`);
      if (f.headerSummary) lines.push(`- คำอธิบาย: ${f.headerSummary}`);
      lines.push('');
      if (!f.codeAvailable) {
        lines.push('> *(ไม่พบไฟล์แคชโค้ดต้นฉบับสำหรับเทียบระดับบรรทัด)*');
        lines.push('');
        continue;
      }
      lines.push('```diff');
      let lineBudget = f.isGeneratedManifest ? 90 : 320;
      for (const hunk of f.hunks) {
        if (lineBudget <= 0) break;
        lines.push(`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`);
        for (const l of hunk.lines) {
          if (lineBudget <= 0) break;
          const prefix = l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' ';
          const txt = String(l.text || '');
          lines.push(`${prefix}${txt.length > 400 ? `${txt.slice(0, 400)} ...[truncated]` : txt}`);
          lineBudget--;
        }
      }
      if (lineBudget <= 0) {
        lines.push('... (truncated in Markdown summary; inspect HTML report for full context)');
      }
      lines.push('```');
      lines.push('');
    }
  }

  if (diffReport.cssDiff.modified.length + diffReport.cssDiff.added.length + diffReport.cssDiff.removed.length > 0) {
    lines.push('## CSS Changes');
    for (const c of diffReport.cssDiff.modified) {
      lines.push(`- Modified: \`${c.href}\` (${formatBytes(c.oldBytes)} -> ${formatBytes(c.newBytes)})`);
    }
    for (const c of diffReport.cssDiff.added) {
      lines.push(`- Added: \`${c.href}\``);
    }
    for (const c of diffReport.cssDiff.removed) {
      lines.push(`- Removed: \`${c.href}\``);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

function renderCategoryCardsHtml(categories = []) {
  if (!Array.isArray(categories) || categories.length === 0) return '';
  return `<div class="cat-grid">${categories
    .map((cat) => {
      const meta = getCategoryMeta(cat.type);
      const filesHtml =
        cat.files && cat.files.length > 0
          ? `<div class="cat-files">${cat.files.map((fn) => `<code>${escapeHtml(fn)}</code>`).join('')}</div>`
          : '';
      return `<article class="cat-card ${meta.cls}" data-cat="${escapeHtml(cat.type || 'qol')}">
        <div class="cat-top">
          <span class="cat-pill ${meta.cls}">${escapeHtml(meta.label)}</span>
          ${filesHtml}
        </div>
        <h3 class="cat-title">${escapeHtml(cat.title)}</h3>
        <ul class="cat-bullets">${(cat.bullets || []).map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>
      </article>`;
    })
    .join('')}</div>`;
}

function generateHtmlReport(diffReport) {
  const s = diffReport.summary;
  const kindBadge =
    diffReport.patchKind === 'official'
      ? '<span class="badge badge-official">OFFICIAL PATCH</span>'
      : diffReport.patchKind === 'silent'
        ? '<span class="badge badge-silent">SILENT HOTFIX</span>'
        : '<span class="badge badge-neutral">NO CHANGES</span>';

  const forceBadge = diffReport.to.force
    ? '<span class="badge badge-force">FORCE RELOAD</span>'
    : '<span class="badge badge-soft">SOFT UPDATE</span>';

  const safeNewsUrl = safeHttpUrl(diffReport.to.newsUrl);
  const newsLinkHtml = safeNewsUrl
    ? `<a class="news-btn" href="${escapeHtml(safeNewsUrl)}" target="_blank" rel="noopener noreferrer">📰 ประกาศแพตช์ทางการ ↗</a>`
    : '';

  const aiSectionHtml =
    diffReport.aiSummary && diffReport.aiSummary.ok
      ? `<section class="card ai-card">
          <div class="ai-head">
            <h2>🤖 AI เจาะลึกแพตช์ (Deep Code Intelligence)</h2>
            <span class="badge badge-ai">IMPACT: ${escapeHtml(diffReport.aiSummary.impactLevel.toUpperCase())} · ${escapeHtml(diffReport.aiSummary.model)}</span>
          </div>
          <p class="ai-headline">${escapeHtml(diffReport.aiSummary.headline)}</p>
          ${diffReport.aiSummary.tldr ? `<p class="ai-tldr">${escapeHtml(diffReport.aiSummary.tldr)}</p>` : ''}
          ${
            diffReport.aiSummary.categories && diffReport.aiSummary.categories.length > 0
              ? renderCategoryCardsHtml(diffReport.aiSummary.categories)
              : `<ul class="notes-list">${(diffReport.aiSummary.gamerSummary || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`
          }
          ${
            diffReport.aiSummary.hiddenChanges && diffReport.aiSummary.hiddenChanges.length > 0
              ? `<div class="hidden-box"><strong>🕵️ แอบแก้ลับในโค้ด (Silent / ไม่พบในประกาศทางการ):</strong><ul>${diffReport.aiSummary.hiddenChanges.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul></div>`
              : ''
          }
        </section>`
      : '';

  const watchlistHtml =
    diffReport.watchlistMatches && diffReport.watchlistMatches.length > 0
      ? `<section class="card watch-card">
          <h2>⭐ Watchlist Match (คำสำคัญที่ตั้งจับตาไว้)</h2>
          <div class="chip-row">${diffReport.watchlistMatches
            .map(
              (w) =>
                `<span class="watch-chip">⭐ ${escapeHtml(w.keyword)}${w.files.length ? ` (${escapeHtml(w.files.slice(0, 3).join(', '))})` : ''}</span>`
            )
            .join('')}</div>
        </section>`
      : '';

  const serverMonitorHtml =
    diffReport.serverMonitor &&
    (diffReport.serverMonitor.hasServerChanges || diffReport.serverMonitor.hasAnnouncementChanges)
      ? `<section class="card">
          <h2>📡 Server & In-Game Announcement Monitor</h2>
          <ul class="notes-list">
            ${(diffReport.serverMonitor.serverChanges || [])
              .map((sc) => `<li><strong>Server ${escapeHtml(sc.type.toUpperCase())}:</strong> <code>${escapeHtml(sc.server)}</code></li>`)
              .join('')}
            ${(diffReport.serverMonitor.domainChanges || [])
              .map((dc) => `<li><strong>World Migration (${escapeHtml(dc.type)}):</strong> <code>${escapeHtml(dc.from)}</code> → <code>${escapeHtml(dc.to)}</code></li>`)
              .join('')}
            ${(diffReport.serverMonitor.announcementFiles || [])
              .map(
                (af) =>
                  `<li><strong>Banner/Event Module:</strong> <code>${escapeHtml(af.label)}</code> (<span class="stat-add">+${af.addedLines}</span> / <span class="stat-del">-${af.removedLines}</span>)</li>`
              )
              .join('')}
          </ul>
        </section>`
      : '';

  const dm = diffReport.datamine;
  const datamineHtml =
    dm && dm.totalFindings > 0
      ? `<section class="card">
          <h2>🕵️ Datamine & Spoiler Radar (${dm.totalFindings} รายการ)</h2>
          ${
            dm.numericTweaks.length > 0
              ? `<h3>⚖️ ตัวเลขสมดุล/ค่าพลังที่เปลี่ยนแปลง (${dm.numericTweaks.length})</h3>
                 <div class="diff-wrap"><table class="tweak-table">
                   <thead><tr><th>ไฟล์</th><th>ค่าพลัง / ตัวแปร</th><th>เดิม</th><th>ใหม่</th><th>Δ%</th></tr></thead>
                   <tbody>${dm.numericTweaks
                     .map((t) => {
                       const cls = t.newVal > t.oldVal ? 'stat-add' : 'stat-del';
                       const pct = t.deltaPct !== null ? `${t.deltaPct > 0 ? '+' : ''}${t.deltaPct}%` : '-';
                       return `<tr><td><code>${escapeHtml(t.file)}</code></td><td><code>${escapeHtml(t.key)}</code></td><td>${escapeHtml(t.oldVal)}</td><td class="${cls}">${escapeHtml(t.newVal)}</td><td class="${cls}">${escapeHtml(pct)}</td></tr>`;
                     })
                     .join('')}</tbody>
                 </table></div>`
              : ''
          }
          ${
            dm.devComments && dm.devComments.length > 0
              ? `<h3>💬 บันทึก/Comment ของผู้พัฒนาที่แกะได้จากโค้ด (${dm.devComments.length})</h3>
                 <ul class="dev-comments">${dm.devComments
                   .slice(0, 24)
                   .map(
                     (c) =>
                       `<li><span class="meta-chip">${escapeHtml(c.file)}</span> <span class="meta-chip">${escapeHtml(c.action)}</span> ${escapeHtml(c.text)}</li>`
                   )
                   .join('')}</ul>`
              : ''
          }
          ${
            dm.newImages.length > 0
              ? `<h3>🖼️ รูปภาพ / สไปรต์ใหม่และอัปเดต (${dm.newImages.length})</h3>
                 <div class="asset-grid">${dm.newImages
                   .map((img) => {
                     const safeUrl = safeHttpUrl(img.url);
                     const statusTag = img.status === 'updated' ? '<span class="meta-chip">UPDATED</span>' : '';
                     return `<a class="asset-tile" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">
                       <div class="asset-thumb"><img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(img.path)}" loading="lazy" onerror="this.style.display='none'"></div>
                       <div class="asset-name">${escapeHtml(img.path)}</div>
                       <div class="asset-src">${escapeHtml(img.file)} ${statusTag}</div>
                     </a>`;
                   })
                   .join('')}</div>`
              : ''
          }
          ${
            dm.newEntities.length > 0
              ? `<h3>✨ ID / ชื่อระบบใหม่ที่แอบโผล่ (${dm.newEntities.length})</h3>
                 <div class="chip-row">${dm.newEntities
                   .map((e) => `<span class="tag">${escapeHtml(e.value)} · ${escapeHtml(e.file)}</span>`)
                   .join('')}</div>`
              : ''
          }
        </section>`
      : '';

  const notesHtml =
    diffReport.to.notes && diffReport.to.notes.length > 0
      ? `<section class="card">
          <h2>📋 Patch Notes ทางการ (${diffReport.to.notes.length})</h2>
          <ul class="notes-list">${diffReport.to.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>
        </section>`
      : '';

  let openedCount = 0;
  const modifiedCards = diffReport.modifiedFiles
    .map((f) => {
      const tagsHtml = f.signals
        .map((t) => `<span class="tag${f.isGeneratedManifest ? ' tag-manifest' : ''}">${escapeHtml(t)}</span>`)
        .join('');
      const searchBlob = escapeHtml(
        [f.label, f.moduleName, f.headerSummary, f.comment, ...f.signals].filter(Boolean).join(' ').toLowerCase()
      );

      let bodyHtml = '<div class="empty-note">ไม่มีแคชโค้ดต้นฉบับในเครื่องสำหรับเทียบระดับบรรทัด</div>';
      if (f.codeAvailable) {
        const rows = [];
        for (const hunk of f.hunks) {
          rows.push(
            `<tr class="hunk-row"><td class="ln">...</td><td class="ln">...</td><td class="code">@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@</td></tr>`
          );
          for (const l of hunk.lines) {
            const cls = l.type === 'add' ? 'add' : l.type === 'del' ? 'del' : 'ctx';
            const sign = l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' ';
            const textStr = String(l.text || '');
            const safeLine = textStr.length > 1200 ? `${textStr.slice(0, 1200)} ...[line truncated]` : textStr;
            rows.push(
              `<tr class="line-${cls}"><td class="ln">${l.oldNo ?? ''}</td><td class="ln">${l.newNo ?? ''}</td><td class="code"><span class="sign">${sign}</span>${escapeHtml(safeLine)}</td></tr>`
            );
          }
        }
        bodyHtml = `<div class="diff-wrap"><table class="diff-table"><tbody>${rows.join('')}</tbody></table></div>`;
      }

      const shouldOpen = !f.isGeneratedManifest && openedCount < 6;
      if (shouldOpen) openedCount++;

      return `<details class="file-card" data-kind="${f.isGeneratedManifest ? 'manifest' : 'modified'}" data-search="${searchBlob}" ${shouldOpen ? 'open' : ''}>
        <summary>
          <span class="file-left">
            <span class="status-dot dot-mod">M</span>
            <span class="file-name">${escapeHtml(f.label)}</span>
            ${tagsHtml}
          </span>
          <span class="file-right">
            <span class="meta-chip">${escapeHtml(f.isGeneratedManifest ? f.manifestDiff?.kind || 'manifest' : f.matchMethod)}</span>
            <span class="stat-add">+${f.addedLines}</span>
            <span class="stat-del">-${f.removedLines}</span>
          </span>
        </summary>
        ${f.headerSummary ? `<div class="file-desc">${escapeHtml(f.headerSummary)}</div>` : ''}
        <div class="hash-bar">/cas/${escapeHtml(f.oldHash)}.js → /cas/${escapeHtml(f.newHash)}.js</div>
        ${bodyHtml}
      </details>`;
    })
    .join('\n');

  const addedCards = diffReport.addedFiles
    .map((f) => {
      const searchBlob = escapeHtml(
        [f.label, f.moduleName, f.headerSummary, f.comment].filter(Boolean).join(' ').toLowerCase()
      );
      const previewRows = (f.previewLines || [])
        .map(
          (line, i) =>
            `<tr class="line-add"><td class="ln"></td><td class="ln">${i + 1}</td><td class="code"><span class="sign">+</span>${escapeHtml(line)}</td></tr>`
        )
        .join('');
      return `<details class="file-card" data-kind="added" data-search="${searchBlob}" open>
        <summary>
          <span class="file-left">
            <span class="status-dot dot-add">A</span>
            <span class="file-name">${escapeHtml(f.label)}</span>
          </span>
          <span class="file-right">
            <span class="stat-add">+${f.lineCount} lines</span>
          </span>
        </summary>
        ${f.headerSummary ? `<div class="file-desc">${escapeHtml(f.headerSummary)}</div>` : ''}
        <div class="hash-bar">/cas/${escapeHtml(f.hash)}.js (${formatBytes(f.byteLength)})</div>
        ${previewRows ? `<div class="diff-wrap"><table class="diff-table"><tbody>${previewRows}</tbody></table></div>` : ''}
      </details>`;
    })
    .join('\n');

  const removedCards = diffReport.removedFiles
    .map((f) => {
      const searchBlob = escapeHtml(
        [f.label, f.moduleName, f.headerSummary, f.comment].filter(Boolean).join(' ').toLowerCase()
      );
      return `<details class="file-card" data-kind="removed" data-search="${searchBlob}">
        <summary>
          <span class="file-left">
            <span class="status-dot dot-rem">D</span>
            <span class="file-name">${escapeHtml(f.label)}</span>
          </span>
          <span class="file-right">
            <span class="stat-del">-${f.lineCount} lines</span>
          </span>
        </summary>
        <div class="hash-bar">Removed /cas/${escapeHtml(f.hash)}.js</div>
      </details>`;
    })
    .join('\n');

  const cssItems = [
    ...diffReport.cssDiff.modified.map(
      (c) => `<li><span class="status-dot dot-mod">M</span> <code>${escapeHtml(c.href)}</code> (${formatBytes(c.oldBytes)} → ${formatBytes(c.newBytes)})</li>`
    ),
    ...diffReport.cssDiff.added.map(
      (c) => `<li><span class="status-dot dot-add">A</span> <code>${escapeHtml(c.href)}</code></li>`
    ),
    ...diffReport.cssDiff.removed.map(
      (c) => `<li><span class="status-dot dot-rem">D</span> <code>${escapeHtml(c.href)}</code></li>`
    )
  ];

  const cssSection =
    cssItems.length > 0
      ? `<section class="card"><h2>🎨 CSS Stylesheets ที่เปลี่ยนแปลง (${cssItems.length})</h2><ul class="css-list">${cssItems.join('')}</ul></section>`
      : '';

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Night Camp Patch Diff — v${escapeHtml(diffReport.from.version)} → v${escapeHtml(diffReport.to.version)}</title>
<style>
  :root {
    --bg: #0b0e17; --surface: #131826; --surface2: #1a2134; --border: #28324a;
    --text: #e6ecf8; --muted: #8f9bb8; --accent: #7c9cff;
    --add-bg: rgba(34, 197, 94, 0.14); --add-fg: #6ee7b7;
    --del-bg: rgba(239, 68, 68, 0.16); --del-fg: #fca5a5;
    --mod: #fbbf24;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.65 system-ui, 'Segoe UI', 'Noto Sans Thai', sans-serif; }
  .wrap { max-width: 1320px; margin: 0 auto; padding: 20px 20px 64px; }
  .top-nav { margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  .back-link { color: #93c5fd; text-decoration: none; font-weight: 600; font-size: 13.5px; background: var(--surface); border: 1px solid var(--border); padding: 6px 12px; border-radius: 999px; }
  .back-link:hover { border-color: var(--accent); }
  header.hero { background: linear-gradient(135deg, #151c31, #1e1635); border: 1px solid var(--border); border-radius: 16px; padding: 22px 24px; margin-bottom: 18px; }
  .hero-top { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
  h1 { margin: 8px 0 6px; font-size: 24px; letter-spacing: -0.02em; }
  h2 { margin: 0 0 12px; font-size: 16px; }
  h3 { margin: 14px 0 8px; font-size: 14px; color: #cbd5e1; }
  .meta-line { color: var(--muted); font-size: 13px; display: flex; flex-wrap: wrap; gap: 16px; }
  .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; }
  .badge-official { background: rgba(239,68,68,.2); color: #fca5a5; border: 1px solid rgba(239,68,68,.4); }
  .badge-silent { background: rgba(251,191,36,.18); color: #fde68a; border: 1px solid rgba(251,191,36,.4); }
  .badge-neutral { background: rgba(148,163,184,.18); color: #cbd5e1; border: 1px solid rgba(148,163,184,.3); }
  .badge-force { background: rgba(244,63,94,.22); color: #fda4af; }
  .badge-soft { background: rgba(34,197,94,.16); color: #86efac; }
  .news-btn { display: inline-block; background: var(--accent); color: #091020; text-decoration: none; font-weight: 700; padding: 8px 14px; border-radius: 10px; font-size: 13px; }
  .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 18px; }
  .stat-box { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
  .stat-val { font-size: 22px; font-weight: 800; }
  .stat-lbl { color: var(--muted); font-size: 12px; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 18px 20px; margin-bottom: 18px; }
  .notes-list, .css-list, .dev-comments { margin: 0; padding-left: 20px; }
  .notes-list li, .css-list li, .dev-comments li { margin-bottom: 6px; }
  .dev-comments { list-style: none; padding-left: 0; display: grid; gap: 8px; }
  .dev-comments li { background: rgba(15,23,42,.55); border: 1px solid var(--border); border-radius: 10px; padding: 8px 12px; font-size: 13px; color: #dbeafe; }
  .ai-card { background: linear-gradient(135deg, rgba(30,27,75,.55), rgba(15,23,42,.85)); border-color: rgba(139,92,246,.45); }
  .ai-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; }
  .ai-headline { font-size: 18px; font-weight: 800; color: #f8fafc; margin: 0 0 6px; }
  .ai-tldr { font-size: 13.5px; color: #c4b5fd; margin: 0 0 14px; }
  .badge-ai { background: rgba(168,85,247,.25); color: #e9d5ff; border: 1px solid rgba(168,85,247,.5); }
  .cat-grid { display: grid; gap: 12px; margin-top: 10px; }
  .cat-card { background: rgba(15,23,42,.75); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; border-left: 4px solid var(--accent); }
  .cat-card.cat-new { border-left-color: #a855f7; }
  .cat-card.cat-balance { border-left-color: #f59e0b; }
  .cat-card.cat-qol { border-left-color: #38bdf8; }
  .cat-card.cat-bugfix { border-left-color: #22c55e; }
  .cat-card.cat-silent { border-left-color: #f43f5e; background: rgba(136,19,55,.16); }
  .cat-card.cat-server { border-left-color: #64748b; }
  .cat-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
  .cat-pill { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 700; }
  .cat-pill.cat-new { background: rgba(168,85,247,.2); color: #e9d5ff; border: 1px solid rgba(168,85,247,.4); }
  .cat-pill.cat-balance { background: rgba(245,158,11,.2); color: #fde68a; border: 1px solid rgba(245,158,11,.4); }
  .cat-pill.cat-qol { background: rgba(56,189,248,.18); color: #bae6fd; border: 1px solid rgba(56,189,248,.38); }
  .cat-pill.cat-bugfix { background: rgba(34,197,94,.18); color: #bbf7d0; border: 1px solid rgba(34,197,94,.38); }
  .cat-pill.cat-silent { background: rgba(244,63,94,.22); color: #fecdd3; border: 1px solid rgba(244,63,94,.45); }
  .cat-pill.cat-server { background: rgba(148,163,184,.18); color: #e2e8f0; border: 1px solid rgba(148,163,184,.35); }
  .cat-files { display: flex; flex-wrap: wrap; gap: 5px; }
  .cat-files code { font-size: 11px; background: rgba(255,255,255,.06); padding: 1px 6px; border-radius: 5px; color: #94a3b8; }
  .cat-title { margin: 4px 0 8px; font-size: 15.5px; color: #f8fafc; font-weight: 700; }
  .cat-bullets { margin: 0; padding-left: 20px; color: #dbe4f4; }
  .cat-bullets li { margin-bottom: 5px; }
  .hidden-box { margin-top: 14px; padding: 12px 16px; border-radius: 10px; background: rgba(251,191,36,.12); border: 1px solid rgba(251,191,36,.38); color: #fef3c7; }
  .hidden-box ul { margin: 6px 0 0; padding-left: 18px; }
  .watch-card { border-color: rgba(251,191,36,.45); background: rgba(251,191,36,.06); }
  .chip-row { display: flex; flex-wrap: wrap; gap: 8px; }
  .watch-chip { background: rgba(251,191,36,.18); color: #fde68a; border: 1px solid rgba(251,191,36,.4); padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }
  .toolbar { position: sticky; top: 0; z-index: 20; background: rgba(11,14,23,.92); backdrop-filter: blur(8px); padding: 12px 0; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; border-bottom: 1px solid var(--border); margin-bottom: 16px; }
  .toolbar input { flex: 1; min-width: 240px; background: var(--surface); border: 1px solid var(--border); color: var(--text); padding: 9px 14px; border-radius: 10px; font-size: 14px; }
  .btn { background: var(--surface2); border: 1px solid var(--border); color: var(--text); padding: 8px 13px; border-radius: 9px; cursor: pointer; font-size: 13px; }
  .btn.active { border-color: var(--accent); background: rgba(124,156,255,.18); color: #dbe7ff; }
  .file-card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; margin-bottom: 12px; overflow: hidden; }
  .file-card > summary { list-style: none; cursor: pointer; padding: 12px 16px; display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; align-items: center; background: var(--surface2); }
  .file-card > summary::-webkit-details-marker { display: none; }
  .file-left, .file-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .file-name { font-family: ui-monospace, Consolas, monospace; font-weight: 700; font-size: 14px; }
  .status-dot { display: inline-flex; width: 20px; height: 20px; border-radius: 6px; align-items: center; justify-content: center; font-size: 11px; font-weight: 800; }
  .dot-mod { background: rgba(251,191,36,.22); color: #fcd34d; }
  .dot-add { background: rgba(34,197,94,.22); color: #86efac; }
  .dot-rem { background: rgba(239,68,68,.22); color: #fca5a5; }
  .tag { background: rgba(168,85,247,.2); color: #d8b4fe; border: 1px solid rgba(168,85,247,.35); padding: 2px 8px; border-radius: 999px; font-size: 11px; }
  .tag-manifest { background: rgba(148,163,184,.16); color: #94a3b8; border-color: rgba(148,163,184,.3); }
  .meta-chip { background: rgba(148,163,184,.12); color: var(--muted); padding: 2px 7px; border-radius: 6px; font-size: 11px; font-family: ui-monospace, Consolas, monospace; }
  .stat-add { color: var(--add-fg); font-weight: 700; font-family: ui-monospace, Consolas, monospace; }
  .stat-del { color: var(--del-fg); font-weight: 700; font-family: ui-monospace, Consolas, monospace; }
  .file-desc { padding: 8px 16px 2px; color: #cbd5e1; font-size: 13px; }
  .hash-bar { padding: 4px 16px 8px; color: var(--muted); font-size: 12px; font-family: ui-monospace, Consolas, monospace; border-bottom: 1px solid var(--border); }
  .diff-wrap { overflow-x: auto; }
  table.diff-table { width: 100%; border-collapse: collapse; font: 12.5px/1.5 ui-monospace, Consolas, 'Cascadia Code', monospace; }
  td.ln { width: 48px; min-width: 48px; text-align: right; padding: 1px 8px; color: #64748b; user-select: none; border-right: 1px solid #1e2638; vertical-align: top; }
  td.code { padding: 1px 12px; white-space: pre-wrap; word-break: break-word; }
  .sign { display: inline-block; width: 14px; user-select: none; opacity: 0.85; }
  tr.hunk-row { background: rgba(124,156,255,.11); color: #a5b4fc; }
  tr.line-add { background: var(--add-bg); color: var(--add-fg); }
  tr.line-del { background: var(--del-bg); color: var(--del-fg); }
  tr.line-ctx { color: #94a3b8; }
  .empty-note { padding: 14px 16px; color: var(--muted); font-style: italic; }
  .hidden { display: none !important; }
  .asset-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; margin-bottom: 12px; }
  .asset-tile { display: flex; flex-direction: column; gap: 6px; background: var(--surface2); border: 1px solid var(--border); border-radius: 10px; padding: 10px; text-decoration: none; color: var(--text); }
  .asset-tile:hover { border-color: var(--accent); }
  .asset-thumb { height: 76px; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.35); border-radius: 8px; overflow: hidden; }
  .asset-thumb img { max-width: 100%; max-height: 70px; object-fit: contain; image-rendering: pixelated; }
  .asset-name { font: 11.5px/1.3 ui-monospace, Consolas, monospace; word-break: break-all; color: #dbeafe; }
  .asset-src { font-size: 11px; color: var(--muted); }
  table.tweak-table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 10px; }
  table.tweak-table th, table.tweak-table td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--border); }
  table.tweak-table th { color: var(--muted); font-size: 12px; background: var(--surface2); }
</style>
</head>
<body>
<div class="wrap">
  <nav class="top-nav">
    <a class="back-link" href="./index.html">← กลับหน้า Timeline รวมอัปเดต</a>
    <span class="meta-chip">Night Camp Patch Detector v3.0</span>
  </nav>

  <header class="hero">
    <div class="hero-top">
      <div>${kindBadge} ${forceBadge}</div>
      ${newsLinkHtml}
    </div>
    <h1>🏕️ Night Camp Patch Diff: v${escapeHtml(diffReport.from.version)} → v${escapeHtml(diffReport.to.version)}</h1>
    <div class="meta-line">
      <span>Build: <strong>${escapeHtml(diffReport.from.build)}</strong> → <strong>${escapeHtml(diffReport.to.build)}</strong></span>
      <span>วันที่อัปเดต: <strong>${escapeHtml(formatThaiTime(diffReport.to.date))}</strong></span>
      ${diffReport.to.onlineServer ? `<span>Server: <code>${escapeHtml(diffReport.to.onlineServer)}</code></span>` : ''}
    </div>
  </header>

  <div class="stats-grid">
    <div class="stat-box"><div class="stat-val" style="color:var(--mod)">${s.modifiedScripts}</div><div class="stat-lbl">ไฟล์ JS ที่แก้ไข</div></div>
    <div class="stat-box"><div class="stat-val" style="color:var(--add-fg)">+${s.addedScripts}</div><div class="stat-lbl">ไฟล์ JS เพิ่มใหม่</div></div>
    <div class="stat-box"><div class="stat-val" style="color:var(--del-fg)">-${s.removedScripts}</div><div class="stat-lbl">ไฟล์ JS ลบออก</div></div>
    <div class="stat-box"><div class="stat-val"><span class="stat-add">+${s.totalAddedLines}</span> / <span class="stat-del">-${s.totalRemovedLines}</span></div><div class="stat-lbl">บรรทัดโค้ดที่เปลี่ยน</div></div>
    <div class="stat-box"><div class="stat-val" style="color:#c084fc">${dm ? dm.totalFindings : 0}</div><div class="stat-lbl">Datamine Findings</div></div>
  </div>

  ${aiSectionHtml}
  ${watchlistHtml}
  ${serverMonitorHtml}
  ${datamineHtml}
  ${notesHtml}
  ${cssSection}

  <div class="toolbar">
    <input id="q" type="search" placeholder="ค้นหาชื่อไฟล์, ระบบ (เช่น skill, boss, drop, pet, market)..." autocomplete="off">
    <button class="btn active" data-filter="all">ทั้งหมด (${s.modifiedScripts + s.addedScripts + s.removedScripts})</button>
    <button class="btn" data-filter="modified">แก้ไขโค้ด</button>
    <button class="btn" data-filter="added">เพิ่มใหม่ (${s.addedScripts})</button>
    <button class="btn" data-filter="removed">ลบออก (${s.removedScripts})</button>
    <button class="btn" data-filter="manifest">Asset Manifest</button>
    <button class="btn" id="btnExpand">ขยายทั้งหมด</button>
    <button class="btn" id="btnCollapse">พับทั้งหมด</button>
  </div>

  <main id="files">
    ${addedCards}
    ${modifiedCards}
    ${removedCards}
    ${s.modifiedScripts + s.addedScripts + s.removedScripts === 0 ? '<div class="card empty-note">ไม่มีความเปลี่ยนแปลงในไฟล์ /cas/*.js ระหว่าง 2 Build นี้</div>' : ''}
  </main>
</div>
<script>
(() => {
  const input = document.getElementById('q');
  const cards = Array.from(document.querySelectorAll('.file-card'));
  const filterBtns = Array.from(document.querySelectorAll('.btn[data-filter]'));
  let activeKind = 'all';

  function applyFilter() {
    const q = (input.value || '').trim().toLowerCase();
    for (const card of cards) {
      const kindOk = activeKind === 'all' || card.dataset.kind === activeKind;
      const textOk = !q || (card.dataset.search || '').includes(q) || card.textContent.toLowerCase().includes(q);
      card.classList.toggle('hidden', !(kindOk && textOk));
    }
  }

  input.addEventListener('input', applyFilter);
  for (const btn of filterBtns) {
    btn.addEventListener('click', () => {
      activeKind = btn.dataset.filter;
      filterBtns.forEach((b) => b.classList.toggle('active', b === btn));
      applyFilter();
    });
  }
  document.getElementById('btnExpand').addEventListener('click', () => cards.forEach((c) => (c.open = true)));
  document.getElementById('btnCollapse').addEventListener('click', () => cards.forEach((c) => (c.open = false)));
})();
</script>
</body>
</html>
`;
}

function isValidDiscordWebhook(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:') return false;
    const allowedHosts = ['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com'];
    if (!allowedHosts.includes(u.hostname.toLowerCase())) return false;
    return /^\/api\/webhooks\/\d+\/[a-zA-Z0-9_-]+$/.test(u.pathname);
  } catch {
    return false;
  }
}

function sanitizeDiscordPing(rawPing) {
  const s = String(rawPing || '').trim();
  if (!s) return '';
  const tokens = s.match(/(@everyone|@here|<@&\d{15,22}>|<@!?\d{15,22}>)/g);
  return tokens ? tokens.join(' ') : '';
}

function buildDiscordPatchPayload(diffReport, options = {}) {
  const s = diffReport.summary;
  const isOfficial = diffReport.patchKind === 'official';
  const hasWatchlist = Array.isArray(diffReport.watchlistMatches) && diffReport.watchlistMatches.length > 0;
  const title = isOfficial
    ? `🚨 Night Camp Patch v${diffReport.to.version} (${diffReport.to.build})`
    : `🔎 Night Camp Silent Hotfix (${diffReport.to.build})`;

  const rawPing =
    isOfficial || diffReport.to.force
      ? options.pingOfficial ?? process.env.DISCORD_PING_OFFICIAL ?? ''
      : options.pingSilent ?? process.env.DISCORD_PING_SILENT ?? '';
  const pingPrefix = sanitizeDiscordPing(rawPing);
  const contentParts = [];
  if (pingPrefix) contentParts.push(pingPrefix);
  if (hasWatchlist) {
    contentParts.push(
      `⭐ **Watchlist Match:** ${diffReport.watchlistMatches.map((w) => `\`${w.keyword}\``).join(', ')}`
    );
  }

  const ai = diffReport.aiSummary && diffReport.aiSummary.ok ? diffReport.aiSummary : null;
  const descParts = [];

  if (ai) {
    descParts.push(`**${ai.headline}**`);
    if (ai.tldr) descParts.push(`_${ai.tldr}_`);
    if (!ai.categories || ai.categories.length === 0) {
      if (ai.gamerSummary && ai.gamerSummary.length > 0) {
        descParts.push('');
        descParts.push(ai.gamerSummary.slice(0, 6).map((x) => `• ${x}`).join('\n'));
      }
    }
  } else if (diffReport.to.notes && diffReport.to.notes.length > 0) {
    descParts.push(diffReport.to.notes.slice(0, 8).map((n) => `• ${n}`).join('\n'));
  }

  const linkLines = [];
  if (options.htmlReportUrl && safeHttpUrl(options.htmlReportUrl)) {
    linkLines.push(`🌐 [เปิด Visual Diff](${options.htmlReportUrl})`);
    const indexUrl = options.htmlReportUrl.replace(/\/[^/]+$/, '/');
    if (safeHttpUrl(indexUrl)) {
      linkLines.push(`📅 [Timeline รวม](${indexUrl})`);
    }
  }
  if (diffReport.to.newsUrl && safeHttpUrl(diffReport.to.newsUrl)) {
    linkLines.push(`📰 [ข่าวทางการ](${diffReport.to.newsUrl})`);
  }
  if (options.reportUrl && safeHttpUrl(options.reportUrl)) {
    linkLines.push(`📄 [Markdown](${options.reportUrl})`);
  }
  if (linkLines.length > 0) {
    descParts.push(`\n${linkLines.join('  •  ')}`);
  }

  const primaryFields = [];

  // Put categorized AI sections cleanly into Discord fields (up to 6 main categories)
  const overflowFields = [];
  if (ai && Array.isArray(ai.categories) && ai.categories.length > 0) {
    for (const cat of ai.categories.slice(0, 9)) {
      const meta = getCategoryMeta(cat.type);
      const val = (cat.bullets || [])
        .slice(0, 5)
        .map((b) => `• ${b}`)
        .join('\n')
        .slice(0, 980);
      const field = {
        name: `${cat.title} (${meta.short})`.slice(0, 240),
        value: val || '-',
        inline: false
      };
      if (primaryFields.length < 5) primaryFields.push(field);
      else overflowFields.push(field);
    }
  }

  if (ai && ai.hiddenChanges && ai.hiddenChanges.length > 0) {
    const hiddenField = {
      name: '🕵️ แอบแก้ลับในโค้ด (ไม่ได้เขียนในประกาศ)',
      value: ai.hiddenChanges
        .slice(0, 6)
        .map((h) => `• ${h}`)
        .join('\n')
        .slice(0, 980),
      inline: false
    };
    if (primaryFields.length < 6) primaryFields.push(hiddenField);
    else overflowFields.push(hiddenField);
  }

  // Datamine & Numeric Tweaks field
  const dm = diffReport.datamine;
  if (dm && dm.totalFindings > 0) {
    const dmLines = [];
    if (dm.numericTweaks.length > 0) {
      dm.numericTweaks.slice(0, 6).forEach((t) => {
        const pct = t.deltaPct !== null ? ` (${t.deltaPct > 0 ? '+' : ''}${t.deltaPct}%)` : '';
        dmLines.push(`⚖️ \`${t.file}\` · \`${t.key}\`: ${t.oldVal} → **${t.newVal}**${pct}`);
      });
    }
    if (dm.newImages.length > 0) {
      dmLines.push(
        `🖼️ รูปภาพ/สไปรต์ใหม่: **${dm.newImages.length}** ไฟล์ (${dm.newImages
          .slice(0, 3)
          .map((x) => `\`${x.path}\``)
          .join(', ')})`
      );
    }
    if (dm.newEntities.length > 0) {
      dmLines.push(
        `✨ ID/ชื่อใหม่: ${dm.newEntities
          .slice(0, 4)
          .map((e) => `\`${e.value}\``)
          .join(', ')}`
      );
    }
    if (dmLines.length > 0) {
      overflowFields.push({
        name: '🕵️ Datamine & ตัวเลขที่แกะได้จากโค้ด',
        value: dmLines.join('\n').slice(0, 980),
        inline: false
      });
    }
  }

  const sm = diffReport.serverMonitor;
  if (sm && (sm.hasServerChanges || sm.hasAnnouncementChanges)) {
    const smLines = [];
    (sm.serverChanges || []).slice(0, 3).forEach((sc) => smLines.push(`• Server ${sc.type}: \`${sc.server}\``));
    (sm.domainChanges || []).slice(0, 3).forEach((dc) => smLines.push(`• World Move: \`${dc.from}\` → \`${dc.to}\``));
    (sm.announcementFiles || []).slice(0, 4).forEach((af) => smLines.push(`• Banner/Event: \`${af.label}\` (+${af.addedLines}/-${af.removedLines})`));
    if (smLines.length > 0) {
      overflowFields.push({
        name: '📡 Server & In-Game Announcements',
        value: smLines.join('\n').slice(0, 980),
        inline: false
      });
    }
  }

  const gameplayModified = (diffReport.modifiedFiles || []).filter((f) => !f.isGeneratedManifest);
  const changedPreview = [
    ...(diffReport.addedFiles || []).slice(0, 4).map((f) => `• 🆕 \`${f.label}\` (+${f.lineCount})`),
    ...gameplayModified.slice(0, 8).map((f) => `• ✎ \`${f.label}\` (+${f.addedLines}/-${f.removedLines})`)
  ].join('\n');

  const metaFields = [
    {
      name: 'Build & Code Diff',
      value: `\`${diffReport.from.build}\` → \`${diffReport.to.build}\` · Force: **${diffReport.to.force ? 'Yes ⚠️' : 'No'}**\nแก้ไข ${s.modifiedScripts} | เพิ่ม +${s.addedScripts} | ลบ -${s.removedScripts} (+${s.totalAddedLines}/-${s.totalRemovedLines} บรรทัด)`,
      inline: false
    }
  ];
  if (changedPreview) {
    metaFields.push({
      name: 'ไฟล์โค้ดหลักที่เปลี่ยน',
      value: changedPreview.slice(0, 950),
      inline: false
    });
  }

  const embedColor = hasWatchlist ? 0xa855f7 : isOfficial ? 0xef4444 : 0xf59e0b;
  const embeds = [];

  const mainEmbed = {
    title: title.slice(0, 250),
    description: descParts.join('\n').slice(0, 3600) || 'ตรวจพบการเปลี่ยนแปลงไฟล์เกมบน play.nightcamp.app',
    color: embedColor,
    fields: primaryFields.length > 0 ? primaryFields : metaFields,
    timestamp: diffReport.to.date || new Date().toISOString(),
    footer: {
      text: `Night Camp Patch Detector v3.0 · ${ai ? `AI: ${ai.model} (${ai.impactLevel.toUpperCase()})` : 'Deep Diff + Datamine'}`
    }
  };

  if (dm && dm.newImages && dm.newImages.length > 0 && safeHttpUrl(dm.newImages[0].url)) {
    mainEmbed.thumbnail = { url: dm.newImages[0].url };
  }
  embeds.push(mainEmbed);

  // Add compact second embed for extra categories / datamine / technical metadata if primary had categories
  if (primaryFields.length > 0) {
    const secondFields = [...overflowFields, ...metaFields].slice(0, 6);
    if (secondFields.length > 0) {
      embeds.push({
        color: 0x3b82f6,
        fields: secondFields,
        footer: { text: `Night Camp Deep Diff Details · ${diffReport.to.build}` }
      });
    }
  }

  const payload = { embeds };
  if (contentParts.length > 0) {
    payload.content = contentParts.join(' · ').slice(0, 1800);
  }
  return payload;
}

async function sendDiscordWebhook(webhookUrl, diffReport, options = {}) {
  if (!isValidDiscordWebhook(webhookUrl)) {
    throw new Error('Invalid Discord Webhook URL');
  }
  const payload = buildDiscordPatchPayload(diffReport, options);
  await postDiscordPayload(webhookUrl, payload);
}

async function sendDiscordNewsWebhook(webhookUrl, newsArticles, state = {}) {
  if (!isValidDiscordWebhook(webhookUrl)) {
    throw new Error('Invalid Discord Webhook URL');
  }
  const lines = (newsArticles || [])
    .slice(0, 6)
    .map((a) => `• [${a.slug || a.url}](${a.url}) (${formatThaiTime(a.lastmod)})`);

  const embed = {
    title: '📰 Night Camp ประกาศข่าวแพตช์ใหม่!',
    description: lines.join('\n').slice(0, 3500) || 'มีบทความใหม่บน nightcamp.app/news',
    color: 0x38bdf8,
    fields: [
      {
        name: 'Current Live Build',
        value: `\`v${state.latestVersion || '?'}\` (\`${state.latestBuild || '?'}\`)`,
        inline: true
      }
    ],
    timestamp: new Date().toISOString(),
    footer: { text: 'Night Camp Patch Detector v3.0' }
  };

  await postDiscordPayload(webhookUrl, { embeds: [embed] });
}

async function sendDiscordTestWebhook(webhookUrl, state = {}) {
  if (!isValidDiscordWebhook(webhookUrl)) {
    throw new Error('Invalid Discord Webhook URL');
  }
  const aiStatus = process.env.GEMINI_API_KEY ? 'เปิดใช้งาน ✅ (v3 Deep Categorized)' : 'ยังไม่ตั้งค่า (ใส่ GEMINI_API_KEY ใน .env ได้)';
  const kwStatus = process.env.DISCORD_WATCH_KEYWORDS ? `\`${process.env.DISCORD_WATCH_KEYWORDS}\`` : 'ไม่ได้ตั้งค่า';
  const pagesStatus = process.env.REPORT_BASE_URL ? `[เปิดใช้งาน ✅](${process.env.REPORT_BASE_URL})` : 'ยังไม่เปิด (ตั้ง REPORT_BASE_URL ได้)';

  const embed = {
    title: '✅ Night Camp Patch Detector v3.0 เชื่อมต่อสำเร็จ!',
    description:
      'ระบบเฝ้าแพตช์ 4 ชั้น + Patience Deep Diff + NC.CAS Asset Diff + Dev Comment & Numeric Dataminer + Daily Timeline พร้อมทำงานแล้วครับ',
    color: 0x22c55e,
    fields: [
      {
        name: 'เวอร์ชันปัจจุบันที่ติดตามอยู่',
        value: `\`v${state.latestVersion || 'ยังไม่เก็บต้นฉบับ'}\` (\`${state.latestBuild || '-'}\`)`,
        inline: false
      },
      { name: '🤖 Gemini AI Analyst', value: aiStatus, inline: true },
      { name: '⭐ Watchlist Keywords', value: kwStatus, inline: true },
      { name: '🌐 Daily Timeline & HTML Diff', value: pagesStatus, inline: false }
    ],
    timestamp: new Date().toISOString(),
    footer: { text: 'Night Camp Patch Detector v3.0 — Test Notification' }
  };
  await postDiscordPayload(webhookUrl, { embeds: [embed] });
}

async function postDiscordPayload(webhookUrl, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Discord webhook HTTP ${res.status}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

function generateReportsIndexHtml(reports = [], state = {}, timeline = []) {
  const htmlFiles = reports.filter((r) => r.name.endsWith('.html') && r.name !== 'index.html');
  const existingSet = new Set(htmlFiles.map((r) => r.name));
  const timelineItems = (Array.isArray(timeline) ? timeline : []).filter((t) => t && t.reportFile);
  const coveredFiles = new Set(timelineItems.map((t) => t.reportFile));

  // Group timeline entries by Bangkok calendar date (newest day first)
  const dayGroups = new Map();
  for (const item of timelineItems) {
    const key = getBangkokDateKey(item.date || item.generatedAt);
    if (!dayGroups.has(key)) {
      dayGroups.set(key, {
        key,
        label: formatThaiDateOnly(item.date || item.generatedAt),
        items: []
      });
    }
    dayGroups.get(key).items.push(item);
  }

  const sortedDays = Array.from(dayGroups.values()).sort((a, b) => b.key.localeCompare(a.key));
  let isFirstGlobal = true;

  const daysHtml = sortedDays
    .map((day, dayIdx) => {
      const cardsHtml = day.items
        .map((item) => {
          const isLatest = isFirstGlobal;
          isFirstGlobal = false;
          const timePill = formatThaiClockOnly(item.date || item.generatedAt);
          const isOfficial = item.patchKind === 'official';
          const kindBadge = isOfficial
            ? '<span class="pill-badge pill-official">OFFICIAL PATCH</span>'
            : '<span class="pill-badge pill-silent">SILENT HOTFIX</span>';
          const latestBadge = isLatest ? '<span class="pill-badge pill-latest">ล่าสุด</span>' : '';
          const forceBadge = item.force ? '<span class="pill-badge pill-force">FORCE</span>' : '';
          const watchBadges = (item.watchlist || [])
            .slice(0, 5)
            .map((kw) => `<span class="pill-badge pill-watch">⭐ ${escapeHtml(kw)}</span>`)
            .join('');

          const ai = item.ai;
          const headline = ai?.headline || `อัปเดต v${item.fromVersion} → v${item.toVersion} (${item.toBuild})`;
          const tldr = ai?.tldr || '';

          let bodyContent = '';
          const catTypes = new Set();
          if (ai && Array.isArray(ai.categories) && ai.categories.length > 0) {
            ai.categories.forEach((c) => catTypes.add(c.type || 'qol'));
            bodyContent = renderCategoryCardsHtml(ai.categories);
          } else if (ai && Array.isArray(ai.gamerSummary) && ai.gamerSummary.length > 0) {
            bodyContent = `<ul class="cat-bullets">${ai.gamerSummary.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`;
          } else if (item.notes && item.notes.length > 0) {
            bodyContent = `<ul class="cat-bullets">${item.notes.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`;
          }

          if (ai?.hiddenChanges && ai.hiddenChanges.length > 0) {
            catTypes.add('silent');
          }
          if (item.watchlist && item.watchlist.length > 0) {
            catTypes.add('watchlist');
          }

          const hiddenHtml =
            ai?.hiddenChanges && ai.hiddenChanges.length > 0
              ? `<div class="hidden-mini"><strong>🕵️ แอบแก้ลับในโค้ด:</strong><ul>${ai.hiddenChanges
                  .slice(0, 4)
                  .map((h) => `<li>${escapeHtml(h)}</li>`)
                  .join('')}</ul></div>`
              : '';

          const tweaksHtml =
            item.numericTweaks && item.numericTweaks.length > 0
              ? `<div class="tweak-strip">${item.numericTweaks
                  .slice(0, 6)
                  .map((t) => {
                    const pct = t.deltaPct !== null ? ` (${t.deltaPct > 0 ? '+' : ''}${t.deltaPct}%)` : '';
                    return `<span class="tweak-chip">⚖️ <code>${escapeHtml(t.key)}</code>: ${escapeHtml(t.oldVal)} → <strong>${escapeHtml(t.newVal)}</strong>${escapeHtml(pct)}</span>`;
                  })
                  .join('')}</div>`
              : '';

          const safeNews = safeHttpUrl(item.newsUrl);
          const s = item.summary || {};
          const searchText = escapeHtml(
            [
              headline,
              tldr,
              item.toVersion,
              item.toBuild,
              ...(item.watchlist || []),
              ...(item.notes || []),
              ...(ai?.categories || []).flatMap((c) => [c.title, ...(c.bullets || []), ...(c.files || [])]),
              ...(ai?.hiddenChanges || [])
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase()
          );

          return `<article class="update-card" data-cats="${escapeHtml(Array.from(catTypes).join(' '))}" data-search="${searchText}">
            <div class="update-top">
              <div class="update-pills">
                <span class="time-pill">${escapeHtml(timePill)}</span>
                <span class="ver-pill">v${escapeHtml(item.fromVersion)} → v${escapeHtml(item.toVersion)}</span>
                ${kindBadge}
                ${forceBadge}
                ${latestBadge}
                ${watchBadges}
              </div>
              <span class="build-code">${escapeHtml(item.toBuild)}</span>
            </div>
            <h3 class="update-headline">${escapeHtml(headline)}</h3>
            ${tldr ? `<p class="update-tldr">${escapeHtml(tldr)}</p>` : ''}
            ${bodyContent}
            ${hiddenHtml}
            ${tweaksHtml}
            <div class="update-footer">
              <div class="update-stats">
                JS แก้ไข <strong>${s.modifiedScripts || 0}</strong> · เพิ่ม <strong>+${s.addedScripts || 0}</strong> · โค้ด <span class="stat-add">+${s.totalAddedLines || 0}</span>/<span class="stat-del">-${s.totalRemovedLines || 0}</span>
              </div>
              <div class="update-actions">
                ${existingSet.has(item.reportFile) ? `<a class="act-btn act-primary" href="./${escapeHtml(item.reportFile)}">🔍 เปิด Visual Code Diff</a>` : ''}
                ${item.mdFile ? `<a class="act-btn" href="./${escapeHtml(item.mdFile)}">📄 Markdown</a>` : ''}
                ${safeNews ? `<a class="act-btn" href="${escapeHtml(safeNews)}" target="_blank" rel="noopener noreferrer">📰 ข่าวทางการ ↗</a>` : ''}
              </div>
            </div>
          </article>`;
        })
        .join('\n');

      return `<section class="day-group" data-day="${escapeHtml(day.key)}">
        <div class="day-header">
          <span class="day-date-pill">${escapeHtml(day.label)}</span>
          <span class="day-count">${day.items.length} อัปเดต</span>
        </div>
        <details class="day-details" ${dayIdx < 4 ? 'open' : ''}>
          <summary class="day-toggle">ดูรายละเอียดทั้ง ${day.items.length} อัปเดตของวันที่ ${escapeHtml(day.label)}</summary>
          <div class="day-cards">${cardsHtml}</div>
        </details>
      </section>`;
    })
    .join('\n');

  const uncoveredHtmlFiles = htmlFiles.filter((r) => !coveredFiles.has(r.name));
  const legacyListHtml =
    uncoveredHtmlFiles.length > 0
      ? `<section class="legacy-section">
          <h2>📁 รายงาน Diff เพิ่มเติมในคลัง (${uncoveredHtmlFiles.length})</h2>
          <ul class="legacy-list">${uncoveredHtmlFiles
            .map((r) => {
              const label = r.name.replace(/^diff_/, '').replace(/\.html$/, '').replace(/_to_/g, ' → ');
              const mdName = r.name.replace(/\.html$/, '.md');
              return `<li class="legacy-row">
                <a class="main-link" href="./${escapeHtml(r.name)}">🔍 ${escapeHtml(label)}</a>
                <span class="meta">${escapeHtml(formatBytes(r.size))} · <a href="./${escapeHtml(mdName)}">Markdown</a></span>
              </li>`;
            })
            .join('\n')}</ul>
        </section>`
      : '';

  const emptyStateHtml =
    sortedDays.length === 0 && uncoveredHtmlFiles.length === 0
      ? '<div class="empty-box">ยังไม่มีรายงาน Patch Diff — รายงานจะปรากฏที่นี่อัตโนมัติทันทีเมื่อเกมออกแพตช์ใหม่หรือ Silent Hotfix</div>'
      : '';

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Night Camp Patch Timeline & Deep Diff Archive</title>
<style>
  :root {
    --bg: #0b0e17; --surface: #131826; --surface2: #1a2134; --border: #28324a;
    --text: #e6ecf8; --muted: #8f9bb8; --accent: #7c9cff;
    --add-fg: #6ee7b7; --del-fg: #fca5a5;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 14.5px/1.65 system-ui, 'Segoe UI', 'Noto Sans Thai', sans-serif; }
  .wrap { max-width: 1020px; margin: 0 auto; padding: 28px 18px 64px; }
  .hero { background: linear-gradient(135deg, #151c31, #22163b); border: 1px solid var(--border); border-radius: 18px; padding: 24px 26px; margin-bottom: 18px; }
  h1 { margin: 0 0 6px; font-size: 25px; letter-spacing: -0.02em; }
  .sub { color: #94a3b8; font-size: 13.5px; margin-bottom: 14px; }
  .quick-links { display: flex; flex-wrap: wrap; gap: 10px; }
  .pill { display: inline-block; background: #1e293b; border: 1px solid #334155; color: #dbeafe; text-decoration: none; padding: 6px 13px; border-radius: 999px; font-size: 12.5px; font-weight: 600; }
  .pill:hover { border-color: var(--accent); }
  .filter-bar { position: sticky; top: 0; z-index: 20; background: rgba(11,14,23,.93); backdrop-filter: blur(8px); padding: 12px 0; border-bottom: 1px solid var(--border); margin-bottom: 20px; display: flex; flex-direction: column; gap: 10px; }
  .filter-bar input { width: 100%; background: var(--surface); border: 1px solid var(--border); color: var(--text); padding: 10px 14px; border-radius: 11px; font-size: 14px; }
  .filter-chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .fbtn { background: var(--surface2); border: 1px solid var(--border); color: #cbd5e1; padding: 5px 12px; border-radius: 999px; cursor: pointer; font-size: 12.5px; font-weight: 600; }
  .fbtn.active { border-color: var(--accent); background: rgba(124,156,255,.2); color: #fff; }
  .day-group { margin-bottom: 26px; }
  .day-header { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; padding-bottom: 8px; border-bottom: 1px dashed #334155; }
  .day-date-pill { display: inline-block; padding: 4px 14px; border-radius: 999px; border: 1px dashed rgba(251,191,36,.55); background: rgba(251,191,36,.1); color: #fde68a; font-weight: 700; font-size: 13.5px; }
  .day-count { color: var(--muted); font-size: 13px; font-weight: 600; }
  .day-toggle { cursor: pointer; color: #cbd5e1; font-weight: 600; font-size: 14px; margin-bottom: 12px; user-select: none; }
  .day-cards { display: grid; gap: 16px; }
  .update-card { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 18px 20px; box-shadow: 0 8px 24px rgba(0,0,0,.22); }
  .update-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; }
  .update-pills { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
  .time-pill { padding: 3px 10px; border-radius: 999px; border: 1px dashed #475569; background: rgba(255,255,255,.04); color: #e2e8f0; font-size: 12px; font-weight: 700; font-family: ui-monospace, Consolas, monospace; }
  .ver-pill { padding: 3px 10px; border-radius: 999px; background: rgba(59,130,246,.16); border: 1px solid rgba(59,130,246,.38); color: #bfdbfe; font-size: 12px; font-weight: 700; font-family: ui-monospace, Consolas, monospace; }
  .pill-badge { padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .pill-official { background: rgba(239,68,68,.18); color: #fca5a5; border: 1px solid rgba(239,68,68,.38); }
  .pill-silent { background: rgba(251,191,36,.18); color: #fde68a; border: 1px solid rgba(251,191,36,.38); }
  .pill-latest { background: #1d4ed8; color: #fff; }
  .pill-force { background: rgba(244,63,94,.22); color: #fda4af; }
  .pill-watch { background: rgba(168,85,247,.22); color: #e9d5ff; border: 1px solid rgba(168,85,247,.42); }
  .build-code { font: 12px ui-monospace, Consolas, monospace; color: var(--muted); }
  .update-headline { margin: 0 0 6px; font-size: 18px; color: #f8fafc; font-weight: 800; }
  .update-tldr { margin: 0 0 12px; font-size: 13.5px; color: #c4b5fd; }
  .cat-grid { display: grid; gap: 10px; margin-top: 8px; }
  .cat-card { background: rgba(15,23,42,.72); border: 1px solid var(--border); border-radius: 12px; padding: 12px 15px; border-left: 4px solid var(--accent); }
  .cat-card.cat-new { border-left-color: #a855f7; }
  .cat-card.cat-balance { border-left-color: #f59e0b; }
  .cat-card.cat-qol { border-left-color: #38bdf8; }
  .cat-card.cat-bugfix { border-left-color: #22c55e; }
  .cat-card.cat-silent { border-left-color: #f43f5e; background: rgba(136,19,55,.15); }
  .cat-card.cat-server { border-left-color: #64748b; }
  .cat-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 5px; }
  .cat-pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; }
  .cat-pill.cat-new { background: rgba(168,85,247,.2); color: #e9d5ff; border: 1px solid rgba(168,85,247,.4); }
  .cat-pill.cat-balance { background: rgba(245,158,11,.2); color: #fde68a; border: 1px solid rgba(245,158,11,.4); }
  .cat-pill.cat-qol { background: rgba(56,189,248,.18); color: #bae6fd; border: 1px solid rgba(56,189,248,.38); }
  .cat-pill.cat-bugfix { background: rgba(34,197,94,.18); color: #bbf7d0; border: 1px solid rgba(34,197,94,.38); }
  .cat-pill.cat-silent { background: rgba(244,63,94,.22); color: #fecdd3; border: 1px solid rgba(244,63,94,.45); }
  .cat-pill.cat-server { background: rgba(148,163,184,.18); color: #e2e8f0; border: 1px solid rgba(148,163,184,.35); }
  .cat-files { display: flex; flex-wrap: wrap; gap: 5px; }
  .cat-files code { font-size: 11px; background: rgba(255,255,255,.06); padding: 1px 6px; border-radius: 5px; color: #94a3b8; }
  .cat-title { margin: 3px 0 6px; font-size: 15px; color: #f8fafc; font-weight: 700; }
  .cat-bullets { margin: 0; padding-left: 19px; color: #dbe4f4; font-size: 13.8px; }
  .cat-bullets li { margin-bottom: 4px; }
  .hidden-mini { margin-top: 10px; padding: 10px 14px; border-radius: 10px; background: rgba(251,191,36,.1); border: 1px solid rgba(251,191,36,.35); color: #fef3c7; font-size: 13px; }
  .hidden-mini ul { margin: 4px 0 0; padding-left: 18px; }
  .tweak-strip { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px; }
  .tweak-chip { background: rgba(245,158,11,.12); border: 1px solid rgba(245,158,11,.3); color: #fde68a; padding: 3px 9px; border-radius: 8px; font-size: 12px; }
  .tweak-chip code { color: #fef9c3; }
  .update-footer { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; }
  .update-stats { color: var(--muted); font-size: 12.5px; }
  .stat-add { color: var(--add-fg); font-weight: 700; }
  .stat-del { color: var(--del-fg); font-weight: 700; }
  .update-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .act-btn { display: inline-block; padding: 6px 12px; border-radius: 8px; font-size: 12.5px; font-weight: 600; text-decoration: none; background: var(--surface2); border: 1px solid var(--border); color: #e2e8f0; }
  .act-btn:hover { border-color: var(--accent); }
  .act-primary { background: rgba(124,156,255,.18); border-color: rgba(124,156,255,.5); color: #dbeafe; }
  .legacy-section { margin-top: 32px; }
  .legacy-section h2 { font-size: 16px; color: var(--muted); margin-bottom: 10px; }
  .legacy-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
  .legacy-row { background: var(--surface); border: 1px solid var(--border); border-radius: 11px; padding: 12px 16px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; }
  .main-link { color: #93c5fd; text-decoration: none; font-weight: 700; font-family: ui-monospace, Consolas, monospace; }
  .meta { color: var(--muted); font-size: 12.5px; }
  .meta a { color: #cbd5e1; }
  .empty-box { background: var(--surface); border: 1px dashed var(--border); border-radius: 14px; padding: 32px; color: var(--muted); text-align: center; }
  .hidden { display: none !important; }
</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <h1>🏕️ Night Camp — บันทึกอัปเดตและแกะแพตช์เจาะลึก (v3.0)</h1>
    <div class="sub">เวอร์ชันล่าสุด: <strong>v${escapeHtml(state.latestVersion || '-')}</strong> (<code>${escapeHtml(state.latestBuild || '-')}</code>) · ตรวจล่าสุด ${escapeHtml(formatThaiTime(state.lastCheckedAt))} · รวม ${timelineItems.length} อัปเดตใน Timeline</div>
    <div class="quick-links">
      <a class="pill" href="https://play.nightcamp.app/" target="_blank" rel="noopener noreferrer">🎮 เข้าเกม Night Camp</a>
      <a class="pill" href="https://nightcamp.app/news" target="_blank" rel="noopener noreferrer">📰 ข่าวแพตช์ทางการ</a>
    </div>
  </header>

  <div class="filter-bar">
    <input id="q" type="search" placeholder="ค้นหาอัปเดต เช่น บอส, นินจา, แอส, AUTO, ตลาดกลาง, รูน, สัตว์เลี้ยง..." autocomplete="off">
    <div class="filter-chips">
      <button class="fbtn active" data-cat="all">ทั้งหมด</button>
      <button class="fbtn" data-cat="new">✨ ระบบใหม่</button>
      <button class="fbtn" data-cat="balance">⚖️ ปรับสมดุล</button>
      <button class="fbtn" data-cat="qol">🛠️ QoL</button>
      <button class="fbtn" data-cat="bugfix">🐛 แก้บั๊ก</button>
      <button class="fbtn" data-cat="silent">🕵️ แอบแก้ลับ</button>
      <button class="fbtn" data-cat="watchlist">⭐ Watchlist</button>
    </div>
  </div>

  <main id="timeline">
    ${daysHtml}
    ${emptyStateHtml}
  </main>

  ${legacyListHtml}
</div>
<script>
(() => {
  const input = document.getElementById('q');
  const btns = Array.from(document.querySelectorAll('.fbtn'));
  const cards = Array.from(document.querySelectorAll('.update-card'));
  const days = Array.from(document.querySelectorAll('.day-group'));
  let activeCat = 'all';

  function applyFilter() {
    const q = (input.value || '').trim().toLowerCase();
    for (const card of cards) {
      const cats = (card.dataset.cats || '').split(/\s+/).filter(Boolean);
      const catOk = activeCat === 'all' || cats.includes(activeCat);
      const textOk = !q || (card.dataset.search || '').includes(q);
      card.classList.toggle('hidden', !(catOk && textOk));
    }
    for (const day of days) {
      const visible = day.querySelectorAll('.update-card:not(.hidden)').length;
      day.classList.toggle('hidden', visible === 0);
    }
  }

  input.addEventListener('input', applyFilter);
  for (const btn of btns) {
    btn.addEventListener('click', () => {
      activeCat = btn.dataset.cat;
      btns.forEach((b) => b.classList.toggle('active', b === btn));
      applyFilter();
    });
  }
})();
</script>
</body>
</html>
`;
}

module.exports = {
  C,
  CATEGORY_META,
  getCategoryMeta,
  escapeHtml,
  safeHttpUrl,
  formatThaiTime,
  formatThaiDateOnly,
  formatThaiClockOnly,
  formatBytes,
  buildTimelineEntry,
  printDiffConsole,
  generateMarkdownReport,
  generateHtmlReport,
  generateReportsIndexHtml,
  isValidDiscordWebhook,
  sanitizeDiscordPing,
  buildDiscordPatchPayload,
  sendDiscordWebhook,
  sendDiscordNewsWebhook,
  sendDiscordTestWebhook
};
