import { Marked } from "marked";
import katex from "katex";
import hljs from "highlight.js/lib/core";
import python from "highlight.js/lib/languages/python";
import bash from "highlight.js/lib/languages/bash";
import fortran from "highlight.js/lib/languages/fortran";
import cpp from "highlight.js/lib/languages/cpp";
import c from "highlight.js/lib/languages/c";
import rust from "highlight.js/lib/languages/rust";
import typescript from "highlight.js/lib/languages/typescript";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import yaml from "highlight.js/lib/languages/yaml";
import latex from "highlight.js/lib/languages/latex";
import markdown from "highlight.js/lib/languages/markdown";
import sql from "highlight.js/lib/languages/sql";
import xml from "highlight.js/lib/languages/xml";
import css from "highlight.js/lib/languages/css";
import { resolveAssetUrl } from "./storage";
import { escapeHtml } from "./utils";

hljs.registerLanguage("python", python);
hljs.registerLanguage("py", python);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("sh", bash);
hljs.registerLanguage("shell", bash);
hljs.registerLanguage("fortran", fortran);
hljs.registerLanguage("f90", fortran);
hljs.registerLanguage("cpp", cpp);
hljs.registerLanguage("c++", cpp);
hljs.registerLanguage("c", c);
hljs.registerLanguage("rust", rust);
hljs.registerLanguage("rs", rust);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("ts", typescript);
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("js", javascript);
hljs.registerLanguage("json", json);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("yml", yaml);
hljs.registerLanguage("latex", latex);
hljs.registerLanguage("tex", latex);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("md", markdown);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("html", xml);
hljs.registerLanguage("css", css);

/**
 * Render research-grade Markdown (GFM tables, syntax-highlighted code blocks with copy button,
 * offline KaTeX inline `$...$` & block `$$...$$` math, and local `assets/` images) into HTML.
 */
export function renderResearchMarkdown(source: string, flowNoteDir?: string): string {
  if (!source || !source.trim()) return "";

  // 1. Protect fenced code blocks & inline code spans before extracting math
  const codePlaceholders: string[] = [];
  let working = source.replace(/\r\n/g, "\n");

  // Protect fenced code blocks (```...``` or ~~~...~~~)
  working = working.replace(/(^|\n)(```|~~~)([^\n]*)\n([\s\S]*?)\n\2(?=\n|$)/g, (m) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(m);
    return `@@FLOWCODE_${idx}@@`;
  });

  // Protect inline code spans (`...`)
  working = working.replace(/`[^`\n]+`/g, (m) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(m);
    return `@@FLOWCODE_${idx}@@`;
  });

  // 2. Extract and render display math $$...$$ and inline math $...$
  const mathHtmlList: string[] = [];
  const stashMath = (expr: string, displayMode: boolean): string => {
    const idx = mathHtmlList.length;
    let rendered: string;
    try {
      rendered = katex.renderToString(expr.trim(), {
        displayMode,
        throwOnError: false,
        strict: false
      });
    } catch {
      rendered = `<code>${escapeHtml(expr)}</code>`;
    }
    mathHtmlList.push(
      displayMode ? `<div class="fn-math-block">${rendered}</div>` : `<span class="fn-math-inline">${rendered}</span>`
    );
    return `@@FLOWMATH_${idx}@@`;
  };

  // Block display math: $$ ... $$
  working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => stashMath(expr, true));

  // Inline math: $ ... $ (avoid matching currency like "$100" followed by space or empty $$)
  working = working.replace(/(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s|\\)\$/g, (_m, expr: string) =>
    stashMath(expr, false)
  );

  // Restore code placeholders before handing to marked
  working = working.replace(/@@FLOWCODE_(\d+)@@/g, (_m, idxStr: string) => codePlaceholders[Number(idxStr)] || "");

  // 3. Parse Markdown via marked with custom code & image renderers
  const marked = new Marked({ gfm: true, breaks: true });
  marked.use({
    renderer: {
      code({ text, lang }: { text: string; lang?: string }) {
        const cleanLang = (lang || "").trim().split(/\s+/)[0].toLowerCase();
        let highlighted: string;
        if (cleanLang && hljs.getLanguage(cleanLang)) {
          highlighted = hljs.highlight(text, { language: cleanLang, ignoreIllegals: true }).value;
        } else {
          highlighted = escapeHtml(text);
        }
        const encodedRaw = encodeURIComponent(text);
        const langBadge = cleanLang ? `<span class="fn-code-lang">${escapeHtml(cleanLang)}</span>` : `<span class="fn-code-lang">code</span>`;
        return `<div class="fn-code-wrap"><div class="fn-code-head">${langBadge}<button type="button" class="fn-code-copy" data-copy-code="${encodedRaw}">复制</button></div><pre><code class="hljs">${highlighted}</code></pre></div>`;
      },
      image({ href, title, text }: { href: string; title?: string | null; text: string }) {
        const resolved = resolveAssetUrl(href, flowNoteDir);
        const alt = escapeHtml(text || "笔记图片");
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
        return `<img src="${escapeHtml(resolved)}" alt="${alt}"${titleAttr} class="fn-md-img" />`;
      },
      link({ href, title, text }: { href: string; title?: string | null; text: string }) {
        const safeHref = /^(https?:|mailto:|file:)/i.test(href || "") ? href : "#";
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
        return `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noreferrer"${titleAttr}>${text}</a>`;
      }
    }
  });

  let html = String(marked.parse(working));

  // Basic script tag safety strip
  html = html.replace(/<script[\s\S]*?<\/script>/gi, "");

  // 4. Restore KaTeX HTML placeholders
  html = html.replace(/@@FLOWMATH_(\d+)@@/g, (_m, idxStr: string) => mathHtmlList[Number(idxStr)] || "");

  return html;
}
