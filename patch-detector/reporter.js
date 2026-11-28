'use strict';

const USE_COLOR = !process.env.NO_COLOR && process.stdout.isTTY !== false;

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
    console.log(`\n  ${C.bold}${C.magenta}🤖 AI สรุปภาษาเกมเมอร์ (${ai.model} | Impact: ${ai.impactLevel.toUpperCase()}):${C.reset}`);
    console.log(`     ${C.bold}${ai.headline}${C.reset}`);
    for (const item of ai.gamerSummary || []) {
      console.log(`     • ${item}`);
    }
    if (ai.hiddenChanges && ai.hiddenChanges.length > 0) {
      console.log(`     ${C.yellow}${C.bold}🕵️ แอบแก้ลับในโค้ด (ไม่พบใน Patch Notes):${C.reset}`);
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
      for (const t of dm.numericTweaks.slice(0, 8)) {
        const pct = t.deltaPct !== null ? ` (${t.deltaPct > 0 ? '+' : ''}${t.deltaPct}%)` : '';
        console.log(`        • [${t.file}] ${t.key}: ${t.oldVal} -> ${t.newVal}${pct}`);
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
    lines.push(`## 🤖 AI สรุปภาษาเกมเมอร์ (\`${ai.model}\` · Impact: \`${ai.impactLevel}\`)`);
    lines.push('');
    lines.push(`> **${ai.headline}**`);
    lines.push('');
    for (const item of ai.gamerSummary || []) {
      lines.push(`- ${item}`);
    }
    if (ai.hiddenChanges && ai.hiddenChanges.length > 0) {
      lines.push('');
      lines.push('### 🕵️ สิ่งที่แอบแก้ลับในโค้ด (Silent / Unannounced)');
      for (const h of ai.hiddenChanges) {
        lines.push(`- ${h}`);
      }
    }
    lines.push('');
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
      for (const t of dm.numericTweaks.slice(0, 25)) {
        const pct = t.deltaPct !== null ? `${t.deltaPct > 0 ? '+' : ''}${t.deltaPct}%` : '-';
        lines.push(`| \`${t.file}\` | \`${t.key}\` | ${t.oldVal} | ${t.newVal} | ${pct} |`);
      }
    }
    if (dm.newImages.length > 0) {
      lines.push('');
      lines.push(`### 🖼️ รูปภาพ/สไปรต์ใหม่ (${dm.newImages.length})`);
      for (const img of dm.newImages.slice(0, 24)) {
        lines.push(`- \`${img.path}\` *(จาก \`${img.file}\`)* — ${img.url}`);
      }
    }
    if (dm.newEntities.length > 0) {
      lines.push('');
      lines.push(`### ✨ ชื่อ/ID ใหม่ที่พบในโค้ด (${dm.newEntities.length})`);
      for (const e of dm.newEntities.slice(0, 20)) {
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
      let lineBudget = 400;
      for (const hunk of f.hunks) {
        if (lineBudget <= 0) break;
        lines.push(`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`);
        for (const l of hunk.lines) {
          if (lineBudget <= 0) break;
          const prefix = l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' ';
          lines.push(`${prefix}${l.text}`);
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
    ? `<a class="news-btn" href="${escapeHtml(safeNewsUrl)}" target="_blank" rel="noopener noreferrer">เปิดประกาศแพตช์ฉบับเต็ม ↗</a>`
    : '';

  const aiSectionHtml =
    diffReport.aiSummary && diffReport.aiSummary.ok
      ? `<section class="card ai-card">
          <div class="ai-head">
            <h2>🤖 AI สรุปภาษาเกมเมอร์</h2>
            <span class="badge badge-ai">IMPACT: ${escapeHtml(diffReport.aiSummary.impactLevel.toUpperCase())} · ${escapeHtml(diffReport.aiSummary.model)}</span>
          </div>
          <p class="ai-headline">${escapeHtml(diffReport.aiSummary.headline)}</p>
          <ul class="notes-list">${(diffReport.aiSummary.gamerSummary || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
          ${
            diffReport.aiSummary.hiddenChanges && diffReport.aiSummary.hiddenChanges.length > 0
              ? `<div class="hidden-box"><strong>🕵️ แอบแก้ลับในโค้ด (ไม่พบใน Patch Notes):</strong><ul>${diffReport.aiSummary.hiddenChanges.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul></div>`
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
            dm.newImages.length > 0
              ? `<h3>🖼️ รูปภาพ / สไปรต์ใหม่ที่พบในโค้ด (${dm.newImages.length})</h3>
                 <div class="asset-grid">${dm.newImages
                   .map((img) => {
                     const safeUrl = safeHttpUrl(img.url);
                     return `<a class="asset-tile" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">
                       <div class="asset-thumb"><img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(img.path)}" loading="lazy" onerror="this.style.display='none'"></div>
                       <div class="asset-name">${escapeHtml(img.path)}</div>
                       <div class="asset-src">${escapeHtml(img.file)}</div>
                     </a>`;
                   })
                   .join('')}</div>`
              : ''
          }
          ${
            dm.numericTweaks.length > 0
              ? `<h3>⚖️ ตัวเลขสมดุลที่เปลี่ยนแปลง (${dm.numericTweaks.length})</h3>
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
          <h2>📋 Patch Notes (${diffReport.to.notes.length})</h2>
          <ul class="notes-list">${diffReport.to.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>
        </section>`
      : '';

  const modifiedCards = diffReport.modifiedFiles
    .map((f, idx) => {
      const tagsHtml = f.signals
        .map((t) => `<span class="tag">${escapeHtml(t)}</span>`)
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
            rows.push(
              `<tr class="line-${cls}"><td class="ln">${l.oldNo ?? ''}</td><td class="ln">${l.newNo ?? ''}</td><td class="code"><span class="sign">${sign}</span>${escapeHtml(l.text)}</td></tr>`
            );
          }
        }
        bodyHtml = `<div class="diff-wrap"><table class="diff-table"><tbody>${rows.join('')}</tbody></table></div>`;
      }

      return `<details class="file-card" data-kind="modified" data-search="${searchBlob}" ${idx < 8 ? 'open' : ''}>
        <summary>
          <span class="file-left">
            <span class="status-dot dot-mod">M</span>
            <span class="file-name">${escapeHtml(f.label)}</span>
            ${tagsHtml}
          </span>
          <span class="file-right">
            <span class="meta-chip">${escapeHtml(f.matchMethod)}</span>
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
      return `<details class="file-card" data-kind="added" data-search="${searchBlob}">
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
  body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.6 system-ui, 'Segoe UI', 'Noto Sans Thai', sans-serif; }
  .wrap { max-width: 1320px; margin: 0 auto; padding: 24px 20px 64px; }
  header.hero { background: linear-gradient(135deg, #151c31, #1e1635); border: 1px solid var(--border); border-radius: 16px; padding: 22px 24px; margin-bottom: 18px; }
  .hero-top { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
  h1 { margin: 8px 0 6px; font-size: 24px; letter-spacing: -0.02em; }
  h2 { margin: 0 0 12px; font-size: 16px; }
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
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 16px 20px; margin-bottom: 18px; }
  .notes-list, .css-list { margin: 0; padding-left: 20px; }
  .notes-list li, .css-list li { margin-bottom: 6px; }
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
  h3 { margin: 14px 0 8px; font-size: 14px; color: #cbd5e1; }
  .ai-card { background: linear-gradient(135deg, rgba(88,28,135,.28), rgba(30,58,138,.26)); border-color: rgba(168,85,247,.45); }
  .ai-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; }
  .ai-headline { font-size: 16px; font-weight: 700; color: #f5f3ff; margin: 0 0 10px; }
  .badge-ai { background: rgba(168,85,247,.25); color: #e9d5ff; border: 1px solid rgba(168,85,247,.5); }
  .hidden-box { margin-top: 12px; padding: 10px 14px; border-radius: 10px; background: rgba(251,191,36,.12); border: 1px solid rgba(251,191,36,.35); color: #fef3c7; }
  .hidden-box ul { margin: 6px 0 0; padding-left: 18px; }
  .watch-card { border-color: rgba(251,191,36,.45); background: rgba(251,191,36,.06); }
  .chip-row { display: flex; flex-wrap: wrap; gap: 8px; }
  .watch-chip { background: rgba(251,191,36,.18); color: #fde68a; border: 1px solid rgba(251,191,36,.4); padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }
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
    <button class="btn" data-filter="modified">แก้ไข (${s.modifiedScripts})</button>
    <button class="btn" data-filter="added">เพิ่มใหม่ (${s.addedScripts})</button>
    <button class="btn" data-filter="removed">ลบออก (${s.removedScripts})</button>
    <button class="btn" id="btnExpand">ขยายทั้งหมด</button>
    <button class="btn" id="btnCollapse">พับทั้งหมด</button>
  </div>

  <main id="files">
    ${modifiedCards}
    ${addedCards}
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
  // Allow only valid Discord mention tokens (@everyone, @here, <@&roleId>, <@userId>)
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

  // Smart Role Ping: Official/Force pings DISCORD_PING_OFFICIAL, Silent stays quiet unless DISCORD_PING_SILENT set
  const rawPing = isOfficial || diffReport.to.force
    ? options.pingOfficial ?? process.env.DISCORD_PING_OFFICIAL ?? ''
    : options.pingSilent ?? process.env.DISCORD_PING_SILENT ?? '';
  const pingPrefix = sanitizeDiscordPing(rawPing);
  const contentParts = [];
  if (pingPrefix) contentParts.push(pingPrefix);
  if (hasWatchlist) {
    contentParts.push(`⭐ **Watchlist Match:** ${diffReport.watchlistMatches.map((w) => `\`${w.keyword}\``).join(', ')}`);
  }

  const descParts = [];
  if (diffReport.aiSummary && diffReport.aiSummary.ok) {
    const ai = diffReport.aiSummary;
    descParts.push(`**🤖 AI สรุป:** ${ai.headline}`);
    if (ai.gamerSummary && ai.gamerSummary.length > 0) {
      descParts.push(ai.gamerSummary.slice(0, 5).map((x) => `• ${x}`).join('\n'));
    }
    if (ai.hiddenChanges && ai.hiddenChanges.length > 0) {
      descParts.push(`\n**🕵️ แอบแก้ลับในโค้ด:**\n${ai.hiddenChanges.slice(0, 4).map((x) => `• ${x}`).join('\n')}`);
    }
  } else if (diffReport.to.notes && diffReport.to.notes.length > 0) {
    descParts.push(
      diffReport.to.notes
        .slice(0, 7)
        .map((n) => `• ${n}`)
        .join('\n')
    );
  }

  const linkLines = [];
  if (diffReport.to.newsUrl) {
    linkLines.push(`📰 [ประกาศแพตช์ฉบับเต็ม](${diffReport.to.newsUrl})`);
  }
  if (options.reportUrl && safeHttpUrl(options.reportUrl)) {
    linkLines.push(`🔍 [Deep Code Diff](${options.reportUrl})`);
  }
  if (options.htmlReportUrl && safeHttpUrl(options.htmlReportUrl)) {
    linkLines.push(`🌐 [เปิด Visual HTML Diff](${options.htmlReportUrl})`);
  }
  if (linkLines.length > 0) {
    descParts.push(`\n${linkLines.join('  •  ')}`);
  }

  const fields = [
    {
      name: 'Build Transition',
      value: `\`${diffReport.from.build}\` → \`${diffReport.to.build}\``,
      inline: true
    },
    {
      name: 'Force Reload',
      value: diffReport.to.force ? 'Yes ⚠️' : 'No',
      inline: true
    },
    {
      name: 'Deep Code Diff',
      value: `แก้ไข ${s.modifiedScripts} | เพิ่ม +${s.addedScripts} | ลบ -${s.removedScripts} (+${s.totalAddedLines}/-${s.totalRemovedLines} บรรทัด)`,
      inline: false
    }
  ];

  // Datamine Radar field (numeric tweaks + new sprites/entities)
  const dm = diffReport.datamine;
  if (dm && dm.totalFindings > 0) {
    const dmLines = [];
    if (dm.newImages.length > 0) {
      dmLines.push(`🖼️ รูปภาพ/สไปรต์ใหม่: **${dm.newImages.length}** ไฟล์ (${dm.newImages.slice(0, 3).map((x) => `\`${x.path}\``).join(', ')})`);
    }
    if (dm.numericTweaks.length > 0) {
      dm.numericTweaks.slice(0, 4).forEach((t) => {
        const pct = t.deltaPct !== null ? ` (${t.deltaPct > 0 ? '+' : ''}${t.deltaPct}%)` : '';
        dmLines.push(`⚖️ \`${t.key}\`: ${t.oldVal} → **${t.newVal}**${pct}`);
      });
    }
    if (dm.newEntities.length > 0) {
      dmLines.push(`✨ พบ ID/ชื่อใหม่: ${dm.newEntities.slice(0, 4).map((e) => `\`${e.value}\``).join(', ')}`);
    }
    if (dmLines.length > 0) {
      fields.push({
        name: '🕵️ Datamine & Spoiler Radar',
        value: dmLines.join('\n').slice(0, 950),
        inline: false
      });
    }
  }

  // Server & In-Game Announcement Monitor field
  const sm = diffReport.serverMonitor;
  if (sm && (sm.hasServerChanges || sm.hasAnnouncementChanges)) {
    const smLines = [];
    (sm.serverChanges || []).slice(0, 3).forEach((sc) => smLines.push(`• Server ${sc.type}: \`${sc.server}\``));
    (sm.domainChanges || []).slice(0, 3).forEach((dc) => smLines.push(`• World Move: \`${dc.from}\` → \`${dc.to}\``));
    (sm.announcementFiles || []).slice(0, 4).forEach((af) => smLines.push(`• Banner/Event: \`${af.label}\` (+${af.addedLines}/-${af.removedLines})`));
    if (smLines.length > 0) {
      fields.push({
        name: '📡 Server & In-Game Announcements',
        value: smLines.join('\n').slice(0, 950),
        inline: false
      });
    }
  }

  const changedPreview = diffReport.modifiedFiles
    .slice(0, 10)
    .map((f) => `• \`${f.label}\` (+${f.addedLines}/-${f.removedLines})`)
    .join('\n');

  if (changedPreview) {
    fields.push({
      name: 'ไฟล์โค้ดที่มีการเปลี่ยนแปลง',
      value: changedPreview.slice(0, 950),
      inline: false
    });
  }

  const embedColor = hasWatchlist ? 0xa855f7 : isOfficial ? 0xef4444 : 0xf59e0b;
  const embed = {
    title: title.slice(0, 250),
    description: descParts.join('\n').slice(0, 3200) || 'ตรวจพบการเปลี่ยนแปลงไฟล์เกมบน play.nightcamp.app',
    color: embedColor,
    fields: fields.slice(0, 8),
    timestamp: diffReport.to.date || new Date().toISOString(),
    footer: { text: 'Night Camp Patch Detector v2.0 · Deep Diff + AI + Datamine' }
  };

  // Attach first new image asset as thumbnail if available
  if (dm && dm.newImages && dm.newImages.length > 0 && safeHttpUrl(dm.newImages[0].url)) {
    embed.thumbnail = { url: dm.newImages[0].url };
  }

  const payload = { embeds: [embed] };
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
    footer: { text: 'Night Camp Patch Detector v2.0' }
  };

  await postDiscordPayload(webhookUrl, { embeds: [embed] });
}

async function sendDiscordTestWebhook(webhookUrl, state = {}) {
  if (!isValidDiscordWebhook(webhookUrl)) {
    throw new Error('Invalid Discord Webhook URL');
  }
  const aiStatus = process.env.GEMINI_API_KEY ? 'เปิดใช้งาน ✅' : 'ยังไม่ตั้งค่า (ใส่ GEMINI_API_KEY ใน Secrets ได้)';
  const kwStatus = process.env.DISCORD_WATCH_KEYWORDS ? `\`${process.env.DISCORD_WATCH_KEYWORDS}\`` : 'ไม่ได้ตั้งค่า';
  const pagesStatus = process.env.REPORT_BASE_URL ? `[เปิดใช้งาน ✅](${process.env.REPORT_BASE_URL})` : 'ยังไม่เปิด (ตั้ง REPORT_BASE_URL ได้)';

  const embed = {
    title: '✅ Night Camp Patch Detector v2.0 เชื่อมต่อสำเร็จ!',
    description:
      'ระบบเฝ้าแพตช์ 4 ชั้น + Deep Diff + Datamine Radar + Server Monitor พร้อมทำงานแล้วครับ',
    color: 0x22c55e,
    fields: [
      {
        name: 'เวอร์ชันปัจจุบันที่ติดตามอยู่',
        value: `\`v${state.latestVersion || 'ยังไม่เก็บต้นฉบับ'}\` (\`${state.latestBuild || '-'}\`)`,
        inline: false
      },
      { name: '🤖 Gemini AI Analyst', value: aiStatus, inline: true },
      { name: '⭐ Watchlist Keywords', value: kwStatus, inline: true },
      { name: '🌐 Visual HTML Pages', value: pagesStatus, inline: false }
    ],
    timestamp: new Date().toISOString(),
    footer: { text: 'Night Camp Patch Detector v2.0 — Test Notification' }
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

function generateReportsIndexHtml(reports = [], state = {}) {
  const htmlFiles = reports.filter((r) => r.name.endsWith('.html') && r.name !== 'index.html');
  const itemsHtml =
    htmlFiles.length > 0
      ? htmlFiles
          .map((r) => {
            const label = r.name.replace(/^diff_/, '').replace(/\.html$/, '').replace(/_to_/g, ' → ');
            const mdName = r.name.replace(/\.html$/, '.md');
            return `<li class="row">
              <a class="main-link" href="./${escapeHtml(r.name)}">🔍 ${escapeHtml(label)}</a>
              <span class="meta">${escapeHtml(formatBytes(r.size))} · <a href="./${escapeHtml(mdName)}">Markdown</a></span>
            </li>`;
          })
          .join('\n')
      : '<li class="empty">ยังไม่มีรายงาน Patch Diff — รายงานจะปรากฏที่นี่อัตโนมัติทันทีเมื่อเกมออกแพตช์ใหม่หรือ Silent Hotfix</li>';

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Night Camp Patch Diff Archive</title>
<style>
  body{margin:0;background:#0b0e17;color:#e6ecf8;font:15px/1.6 system-ui,'Segoe UI','Noto Sans Thai',sans-serif}
  .wrap{max-width:920px;margin:0 auto;padding:32px 20px}
  .hero{background:linear-gradient(135deg,#151c31,#1e1635);border:1px solid #28324a;border-radius:16px;padding:24px 26px;margin-bottom:20px}
  h1{margin:0 0 8px;font-size:25px}
  .sub{color:#94a3b8;font-size:13.5px;margin-bottom:14px}
  .quick-links{display:flex;flex-wrap:wrap;gap:10px}
  .pill{display:inline-block;background:#1e293b;border:1px solid #334155;color:#dbeafe;text-decoration:none;padding:6px 12px;border-radius:999px;font-size:12.5px;font-weight:600}
  .pill:hover{border-color:#7c9cff}
  ul{list-style:none;padding:0;margin:0;display:grid;gap:10px}
  .row{background:#131826;border:1px solid #28324a;border-radius:12px;padding:15px 18px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px}
  .row:hover{border-color:#475569}
  .main-link{color:#93c5fd;text-decoration:none;font-weight:700;font-family:ui-monospace,Consolas,monospace}
  .main-link:hover{text-decoration:underline}
  .meta{color:#8f9bb8;font-size:13px}
  .meta a{color:#cbd5e1}
  .empty{background:#131826;border:1px dashed #28324a;border-radius:12px;padding:28px;color:#8f9bb8;text-align:center}
</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <h1>🏕️ Night Camp Patch Diff Archive (v2.0)</h1>
    <div class="sub">เวอร์ชันล่าสุดที่ตรวจพบ: <strong>v${escapeHtml(state.latestVersion || '-')}</strong> (<code>${escapeHtml(state.latestBuild || '-')}</code>) · ตรวจล่าสุด ${escapeHtml(formatThaiTime(state.lastCheckedAt))}</div>
    <div class="quick-links">
      <a class="pill" href="https://play.nightcamp.app/" target="_blank" rel="noopener noreferrer">🎮 เข้าเกม Night Camp</a>
      <a class="pill" href="https://nightcamp.app/news" target="_blank" rel="noopener noreferrer">📰 ข่าวแพตช์ทางการ</a>
    </div>
  </header>
  <ul>${itemsHtml}</ul>
</div>
</body>
</html>
`;
}

module.exports = {
  C,
  escapeHtml,
  safeHttpUrl,
  formatThaiTime,
  formatBytes,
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
