export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderInlineMarkdown(
  text: string,
  refLinks: Map<string, string>
): string {
  const tokens: string[] = [];
  const pushToken = (html: string): string => {
    const key = `@@MDTOK_${tokens.length}@@`;
    tokens.push(html);
    return key;
  };

  let s = String(text).replace(
    /``([^`\n]+(?:`[^`\n]+)*)``|`([^`\n]+)`/g,
    (_, dbl?: string, sgl?: string) => {
      const code = dbl ?? sgl ?? '';
      return pushToken(`<code class="md-inline-code">${escapeHtml(code)}</code>`);
    }
  );

  s = s.replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, (_, ch: string) =>
    pushToken(escapeHtml(ch))
  );

  s = escapeHtml(s);

  s = s.replace(
    /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g,
    (_, alt: string, url: string) => {
      const safeUrl = url.replace(/"/g, '&quot;');
      const label = alt || 'View image';
      return pushToken(
        `<a class="md-link" href="${safeUrl}" target="_blank" rel="noopener noreferrer">🖼 ${label}</a>`
      );
    }
  );

  s = s.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    (_, label: string, url: string) => {
      const safeUrl = url.replace(/"/g, '&quot;');
      return pushToken(
        `<a class="md-link" href="${safeUrl}" target="_blank" rel="noopener noreferrer">${label}</a>`
      );
    }
  );

  s = s.replace(/\[([^\]]+)\]\[([^\]]*)\]/g, (full, label: string, rawId: string) => {
    const key = (rawId || label).trim().toLowerCase();
    const url = refLinks.get(key);
    if (!url) return full;
    const safeUrl = url.replace(/"/g, '&quot;');
    return pushToken(
      `<a class="md-link" href="${safeUrl}" target="_blank" rel="noopener noreferrer">${label}</a>`
    );
  });

  s = s.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__(.+?)__/g, '<strong>$1</strong>');
  s = s.replace(/\*([^\s*][^*]*?[^\s*]|[^\s*])\*/g, '<em>$1</em>');
  s = s.replace(
    /(^|[\s(>])_([^\s_][^_\n]*?[^\s_]|[^\s_])_(?=$|[\s).,!?;:<])/g,
    '$1<em>$2</em>'
  );
  s = s.replace(/~~(.+?)~~/g, '<del>$1</del>');

  for (let i = 0; i < tokens.length; i++) {
    s = s.replace(`@@MDTOK_${i}@@`, tokens[i]);
  }
  return s;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) {
    trimmed = trimmed.slice(1);
  }
  if (trimmed.endsWith('|')) {
    trimmed = trimmed.slice(0, -1);
  }
  const cells: string[] = [];
  let current = '';
  let inCode = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
    } else if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i++;
    } else if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(
  line: string
): Array<'left' | 'center' | 'right'> | null {
  if (!line.includes('|')) return null;
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;

  const aligns: Array<'left' | 'center' | 'right'> = [];
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell)) {
      return null;
    }
    if (cell.startsWith(':') && cell.endsWith(':')) {
      aligns.push('center');
    } else if (cell.endsWith(':')) {
      aligns.push('right');
    } else {
      aligns.push('left');
    }
  }
  return aligns;
}

function extractReferenceLinks(raw: string): {
  cleaned: string;
  refLinks: Map<string, string>;
} {
  const refLinks = new Map<string, string>();
  const keptLines: string[] = [];

  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(
      /^\s*\[([^\]]+)\]:\s*<?(https?:\/\/[^\s>]+)>?(?:\s+["'(].*["')])?\s*$/
    );
    if (m) {
      refLinks.set(m[1].trim().toLowerCase(), m[2]);
    } else {
      keptLines.push(line);
    }
  }
  return { cleaned: keptLines.join('\n'), refLinks };
}

function renderTextBlocks(
  text: string,
  refLinks: Map<string, string>
): string {
  const lines = String(text).split(/\r?\n/);
  let html = '';
  const listStack: Array<{ type: 'ul' | 'ol'; indent: number }> = [];
  let paraLines: string[] = [];
  let quoteLines: string[] = [];

  const flushPara = () => {
    if (paraLines.length > 0) {
      html += `<p class="md-p">${paraLines
        .map((l) => renderInlineMarkdown(l, refLinks))
        .join('<br/>')}</p>`;
      paraLines = [];
    }
  };

  const flushQuote = () => {
    if (quoteLines.length > 0) {
      html += `<blockquote class="md-quote">${quoteLines
        .map((l) => renderInlineMarkdown(l, refLinks))
        .join('<br/>')}</blockquote>`;
      quoteLines = [];
    }
  };

  const closeListsTo = (targetIndent = -1, sameLevelType?: 'ul' | 'ol') => {
    while (listStack.length > 0) {
      const top = listStack[listStack.length - 1];
      if (
        top.indent > targetIndent ||
        (top.indent === targetIndent && sameLevelType && top.type !== sameLevelType)
      ) {
        html += `</${top.type}>`;
        listStack.pop();
      } else {
        break;
      }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushPara();
      flushQuote();
      closeListsTo(-1);
      continue;
    }

    const quoteMatch = line.match(/^\s*>\s?(.*)$/);
    if (quoteMatch) {
      flushPara();
      closeListsTo(-1);
      quoteLines.push(quoteMatch[1]);
      continue;
    } else {
      flushQuote();
    }

    if (line.includes('|') && i + 1 < lines.length) {
      const aligns = parseTableAlignments(lines[i + 1]);
      if (aligns) {
        flushPara();
        closeListsTo(-1);

        const headers = splitTableRow(line);
        const colCount = Math.max(headers.length, aligns.length);

        html += '<div class="md-table-wrap"><table class="md-table"><thead><tr>';
        for (let c = 0; c < colCount; c++) {
          const align = aligns[c] || 'left';
          html += `<th style="text-align:${align}">${renderInlineMarkdown(
            headers[c] || '',
            refLinks
          )}</th>`;
        }
        html += '</tr></thead><tbody>';

        i += 2;
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          const rowCells = splitTableRow(lines[i]);
          html += '<tr>';
          for (let c = 0; c < colCount; c++) {
            const align = aligns[c] || 'left';
            html += `<td style="text-align:${align}">${renderInlineMarkdown(
              rowCells[c] || '',
              refLinks
            )}</td>`;
          }
          html += '</tr>';
          i++;
        }
        i--;
        html += '</tbody></table></div>';
        continue;
      }
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushPara();
      closeListsTo(-1);
      html += '<hr class="md-hr" />';
      continue;
    }

    const headingMatch = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      flushPara();
      closeListsTo(-1);
      const level = headingMatch[1].length;
      html += `<h${level} class="md-h">${renderInlineMarkdown(
        headingMatch[2],
        refLinks
      )}</h${level}>`;
      continue;
    }

    const listMatch = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      flushPara();
      const indent = listMatch[1].replace(/\t/g, '  ').length;
      const type: 'ul' | 'ol' = /^\d+\./.test(listMatch[2]) ? 'ol' : 'ul';
      const rawBody = listMatch[3];

      closeListsTo(indent, type);
      if (
        listStack.length === 0 ||
        listStack[listStack.length - 1].indent < indent
      ) {
        listStack.push({ type, indent });
        html += `<${type} class="md-list">`;
      }

      const taskMatch = rawBody.match(/^\[( |x|X)\]\s+(.*)$/);
      if (taskMatch && type === 'ul') {
        const checked = taskMatch[1].toLowerCase() === 'x';
        html += `<li class="md-task-item"><input type="checkbox" disabled ${
          checked ? 'checked' : ''
        } /><span>${renderInlineMarkdown(taskMatch[2], refLinks)}</span></li>`;
      } else {
        html += `<li>${renderInlineMarkdown(rawBody, refLinks)}</li>`;
      }
      continue;
    }

    closeListsTo(-1);
    paraLines.push(line);
  }

  flushPara();
  flushQuote();
  closeListsTo(-1);
  return html;
}

type Segment =
  | { type: 'text'; content: string }
  | { type: 'code'; lang: string; code: string; closed: boolean };

function splitCodeFences(raw: string): Segment[] {
  const lines = String(raw).split(/\r?\n/);
  const segments: Segment[] = [];
  let textBuffer: string[] = [];
  let codeBuffer: string[] = [];
  let fenceChar: string | null = null;
  let fenceLen = 0;
  let currentLang = 'code';

  const flushText = () => {
    if (textBuffer.length > 0) {
      segments.push({ type: 'text', content: textBuffer.join('\n') });
      textBuffer = [];
    }
  };

  for (const line of lines) {
    if (!fenceChar) {
      const openMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
      if (openMatch) {
        flushText();
        fenceChar = openMatch[1][0];
        fenceLen = openMatch[1].length;
        const langRaw = openMatch[2].trim().split(/\s+/)[0];
        currentLang = langRaw || 'code';
        codeBuffer = [];
      } else {
        textBuffer.push(line);
      }
    } else {
      const closeRe = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(line)) {
        segments.push({
          type: 'code',
          lang: currentLang,
          code: codeBuffer.join('\n'),
          closed: true
        });
        fenceChar = null;
        fenceLen = 0;
        currentLang = 'code';
        codeBuffer = [];
      } else {
        codeBuffer.push(line);
      }
    }
  }

  if (fenceChar) {
    segments.push({
      type: 'code',
      lang: currentLang,
      code: codeBuffer.join('\n'),
      closed: false
    });
  } else {
    flushText();
  }

  return segments;
}

const ICON_INSERT_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M2 15h10"/><path d="m9 18 3-3-3-3"/></svg>';
const ICON_REPLACE_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';
const ICON_COPY_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';

export function renderMarkdownHtml(
  raw: string,
  t?: (key: string, ...args: Array<string | number>) => string
): string {
  const tr = t || ((k: string) => k);
  const { cleaned, refLinks } = extractReferenceLinks(String(raw));
  const segments = splitCodeFences(cleaned);

  return segments
    .map((seg) => {
      if (seg.type === 'code') {
        const encoded = encodeURIComponent(seg.code);
        const lineCount = seg.code ? seg.code.split('\n').length : 0;
        const langLabel = seg.lang === 'code' ? tr('md.codeFallback') : seg.lang;
        const lineWord = lineCount === 1 ? tr('md.line') : tr('md.lines');
        const metaText = seg.closed
          ? `${lineCount} ${lineWord}`
          : tr('md.writing');

        const insertLabel = escapeHtml(tr('md.insertTip'));
        const replaceLabel = escapeHtml(tr('md.replaceTip'));
        const copyLabel = escapeHtml(tr('md.copyTip'));

        const actions = seg.closed
          ? `<span class="code-actions">` +
            `<button type="button" data-act="insert" data-code="${encoded}" data-tip="${insertLabel}" aria-label="${insertLabel}">${ICON_INSERT_SVG}</button>` +
            `<button type="button" data-act="replace" data-code="${encoded}" data-tip="${replaceLabel}" aria-label="${replaceLabel}">${ICON_REPLACE_SVG}</button>` +
            `<button type="button" data-act="copy" data-code="${encoded}" data-tip="${copyLabel}" aria-label="${copyLabel}">${ICON_COPY_SVG}</button>` +
            `</span>`
          : '';

        return (
          `<details class="code-card" open>` +
          `<summary class="code-card-header">` +
          `<span class="code-card-left">` +
          `<span class="code-chevron">▾</span>` +
          `<span class="code-lang">${escapeHtml(langLabel)}</span>` +
          `<span class="code-lines">${escapeHtml(metaText)}</span>` +
          `</span>` +
          actions +
          `</summary>` +
          `<pre class="code-block"><code>${escapeHtml(seg.code)}</code></pre>` +
          `</details>`
        );
      }
      return renderTextBlocks(seg.content, refLinks);
    })
    .join('');
}

export function formatRelativeTime(
  ts?: number,
  t?: (key: string, ...args: Array<string | number>) => string
): string {
  const tr = t || ((k: string) => k);
  if (!ts) return tr('time.now');
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return tr('time.now');
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return tr('time.minAgo', mins);
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return tr('time.hrAgo', hrs);
  const days = Math.floor(hrs / 24);
  return tr('time.dayAgo', days);
}

export function formatCompact(n: number): string {
  const v = Number(n || 0);
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return String(Math.round(v));
}

export function getPlatformColor(platform: string, idx: number): string {
  const p = String(platform || '').toLowerCase();
  if (p.includes('google') || p.includes('gemini')) return '#3b82f6';
  if (p.includes('groq')) return '#ef4444';
  if (p.includes('cloudflare') || p === 'cf') return '#f97316';
  if (p.includes('iteracompute') || p.includes('cerebras')) return '#f59e0b';
  if (p.includes('mistral') || p.includes('zhipu') || p.includes('glm')) return '#06b6d4';
  if (p.includes('openrouter') || p.includes('cohere') || p.includes('hugging')) return '#a855f7';
  if (p.includes('nvidia') || p.includes('together') || p.includes('deepseek')) return '#10b981';
  const palette = [
    '#3b82f6',
    '#f97316',
    '#ef4444',
    '#06b6d4',
    '#f59e0b',
    '#a855f7',
    '#10b981',
    '#ec4899'
  ];
  return palette[idx % palette.length];
}