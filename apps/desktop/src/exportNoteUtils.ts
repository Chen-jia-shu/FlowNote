import { renderResearchMarkdown } from "./markdownRender";
import { escapeHtml } from "./utils";

function sanitizeFilename(name: string): string {
  const cleaned = (name || "FlowNote_导出")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || "FlowNote_导出").slice(0, 80);
}

/**
 * Trigger a clean browser/WebView2 download of a Markdown file.
 */
export function exportMarkdownFile(title: string, markdown: string): void {
  const safeName = sanitizeFilename(title);
  const filename = safeName.toLowerCase().endsWith(".md") ? safeName : `${safeName}.md`;
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Export formatted Markdown (with KaTeX math, syntax-highlighted code blocks, tables, callouts,
 * and resolved local images) via native Windows WebView2 Print / Save-as-PDF dialog.
 * Uses a dedicated `#fn-print-sheet` root isolated by `@media print` CSS so zero app chrome prints.
 */
export function exportNoteAsPdf(params: {
  title: string;
  subtitle?: string;
  markdown: string;
  flowNoteDir?: string;
}): void {
  const { title, subtitle, markdown, flowNoteDir } = params;
  const renderedHtml = renderResearchMarkdown(markdown, flowNoteDir);

  let sheet = document.getElementById("fn-print-sheet");
  if (!sheet) {
    sheet = document.createElement("div");
    sheet.id = "fn-print-sheet";
    document.body.appendChild(sheet);
  }

  const prevTitle = document.title;
  const safeDocTitle = sanitizeFilename(title);
  document.title = safeDocTitle;

  const headerHtml = `
    <div style="border-bottom:1.5px solid #d6d0c4;padding-bottom:10px;margin-bottom:16px;">
      <div style="font-size:20px;font-weight:700;color:#1b1917;">${escapeHtml(title || "FlowNote 笔记")}</div>
      ${
        subtitle
          ? `<div style="font-size:11.5px;color:#666056;margin-top:4px;">${escapeHtml(subtitle)}</div>`
          : ""
      }
    </div>
  `;

  sheet.innerHTML = `${headerHtml}<article class="fn-md-preview">${renderedHtml}</article>`;

  const cleanup = () => {
    document.title = prevTitle;
    if (sheet) sheet.innerHTML = "";
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);

  // Allow images inside #fn-print-sheet a short frame to decode before opening Print / Save as PDF
  const imgs = Array.from(sheet.querySelectorAll("img"));
  const waitImgs = Promise.all(
    imgs.map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((res) => {
            const done = () => res();
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
            window.setTimeout(done, 1200);
          })
    )
  );

  waitImgs.then(() => {
    window.requestAnimationFrame(() => {
      window.print();
      // Fallback cleanup in case WebView2 doesn't fire afterprint on cancel
      window.setTimeout(cleanup, 3000);
    });
  });
}
