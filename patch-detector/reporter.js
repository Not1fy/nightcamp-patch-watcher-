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
    <div class="stat-box"><div class="stat-val">${s.unchangedScripts}</div><div class="stat-lbl">ไฟล์ที่ไม่เปลี่ยน</div></div>
  </div>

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

async function sendDiscordWebhook(webhookUrl, diffReport, options = {}) {
  if (!isValidDiscordWebhook(webhookUrl)) {
    throw new Error('Invalid Discord Webhook URL');
  }

  const s = diffReport.summary;
  const isOfficial = diffReport.patchKind === 'official';
  const title = isOfficial
    ? `🚨 Night Camp Patch v${diffReport.to.version} (${diffReport.to.build})`
    : `🔎 Night Camp Silent Hotfix (${diffReport.to.build})`;

  const descParts = [];
  if (diffReport.to.notes && diffReport.to.notes.length > 0) {
    descParts.push(
      diffReport.to.notes
        .slice(0, 8)
        .map((n) => `• ${n}`)
        .join('\n')
    );
  }
  const linkLines = [];
  if (diffReport.to.newsUrl) {
    linkLines.push(`📰 [อ่านประกาศแพตช์ฉบับเต็ม](${diffReport.to.newsUrl})`);
  }
  if (options.reportUrl && safeHttpUrl(options.reportUrl)) {
    linkLines.push(`🔍 [ดู Deep Code Diff ฉบับเต็ม](${options.reportUrl})`);
  }
  if (options.htmlReportUrl && safeHttpUrl(options.htmlReportUrl)) {
    linkLines.push(`🌐 [เปิด Visual HTML Diff](${options.htmlReportUrl})`);
  }
  if (linkLines.length > 0) {
    descParts.push(`\n${linkLines.join('  •  ')}`);
  }

  const changedPreview = diffReport.modifiedFiles
    .slice(0, 12)
    .map((f) => `• \`${f.label}\` (+${f.addedLines}/-${f.removedLines})`)
    .join('\n');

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

  if (changedPreview) {
    fields.push({
      name: 'ไฟล์โค้ดที่มีการเปลี่ยนแปลง',
      value: changedPreview.slice(0, 1000),
      inline: false
    });
  }

  const embed = {
    title: title.slice(0, 250),
    description: descParts.join('\n').slice(0, 3500) || 'ตรวจพบการเปลี่ยนแปลงไฟล์เกมบน play.nightcamp.app',
    color: isOfficial ? 0xef4444 : 0xf59e0b,
    fields,
    timestamp: diffReport.to.date || new Date().toISOString(),
    footer: { text: 'Night Camp Patch Detector & Deep Diff' }
  };

  await postDiscordPayload(webhookUrl, { embeds: [embed] });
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
    footer: { text: 'Night Camp Patch Detector' }
  };

  await postDiscordPayload(webhookUrl, { embeds: [embed] });
}

async function sendDiscordTestWebhook(webhookUrl, state = {}) {
  if (!isValidDiscordWebhook(webhookUrl)) {
    throw new Error('Invalid Discord Webhook URL');
  }
  const embed = {
    title: '✅ Night Camp Patch Detector เชื่อมต่อสำเร็จ!',
    description:
      'ระบบเฝ้าแพตช์อัตโนมัติพร้อมทำงานแล้ว หากเกม `play.nightcamp.app` ออกแพตช์ใหม่, Silent Hotfix หรือประกาศข่าวใหม่ ระบบจะแจ้งเตือนเข้าห้องนี้ทันทีครับ',
    color: 0x22c55e,
    fields: [
      {
        name: 'เวอร์ชันปัจจุบันที่ติดตามอยู่',
        value: `\`v${state.latestVersion || 'ยังไม่เก็บต้นฉบับ'}\` (\`${state.latestBuild || '-'}\`)`,
        inline: false
      }
    ],
    timestamp: new Date().toISOString(),
    footer: { text: 'Night Camp Patch Detector — Test Notification' }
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
      : '<li class="empty">ยังไม่มีรายงาน Patch Diff — รายงานจะปรากฏที่นี่อัตโนมัติเมื่อเกมออกแพตช์ใหม่</li>';

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Night Camp Patch Diff Archive</title>
<style>
  body{margin:0;background:#0b0e17;color:#e6ecf8;font:15px/1.6 system-ui,'Segoe UI','Noto Sans Thai',sans-serif}
  .wrap{max-width:860px;margin:0 auto;padding:32px 20px}
  .hero{background:linear-gradient(135deg,#151c31,#1e1635);border:1px solid #28324a;border-radius:16px;padding:22px 24px;margin-bottom:20px}
  h1{margin:0 0 6px;font-size:24px}
  .sub{color:#8f9bb8;font-size:13px}
  ul{list-style:none;padding:0;margin:0;display:grid;gap:10px}
  .row{background:#131826;border:1px solid #28324a;border-radius:12px;padding:14px 18px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px}
  .main-link{color:#93c5fd;text-decoration:none;font-weight:700;font-family:ui-monospace,Consolas,monospace}
  .main-link:hover{text-decoration:underline}
  .meta{color:#8f9bb8;font-size:13px}
  .meta a{color:#cbd5e1}
  .empty{background:#131826;border:1px dashed #28324a;border-radius:12px;padding:24px;color:#8f9bb8;text-align:center}
</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <h1>🏕️ Night Camp Patch Diff Archive</h1>
    <div class="sub">เวอร์ชันล่าสุดที่ตรวจพบ: <strong>v${escapeHtml(state.latestVersion || '-')}</strong> (${escapeHtml(state.latestBuild || '-')}) · อัปเดตเมื่อ ${escapeHtml(formatThaiTime(state.lastCheckedAt))}</div>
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
  sendDiscordWebhook,
  sendDiscordNewsWebhook,
  sendDiscordTestWebhook
};
