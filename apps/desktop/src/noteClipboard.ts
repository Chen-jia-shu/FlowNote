// Keep source as portable Markdown. Do not infer TeX from ordinary prose or code.
export function inFence(text: string) {
  let fence = "";
  for (const line of text.split("\n")) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (!marker) continue;
    if (!fence) fence = marker;
    else if (marker.startsWith(fence) && line.trim() === marker) fence = "";
  }
  return Boolean(fence);
}

export function normalizeCopiedMath(input: string): string {
  const raw = input.replace(/\r\n?/g, "\n");
  const tex = raw.trim();
  if (/^(?:[A-Za-z0-9_{}^()+ -]+\s*=\s*)?\\(?:frac|dfrac|sqrt|sum|int|prod|partial|hat|vec|begin|mathrm|mathbf|mathcal|left|nabla|psi|Psi|Delta|omega)\b/.test(tex)
      && !/[$`]|[\u4e00-\u9fff]|(?:^|\n)\s*\n/.test(tex)) return "$$\n" + tex + "\n$$";
  return raw.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))|`+[^`\n]+`+|\\\[([\s\S]*?)\\\]|\\\(([^\n]*?)\\\)/gm,
    (all, _fence, display, inline) => {
      if (display !== undefined && display.trim()) return "\n$$\n" + display.trim() + "\n$$\n";
      if (inline !== undefined && inline.trim()) return "$" + inline.trim() + "$";
      return all;
    });
}

export function readNotePaste(data: DataTransfer, prefix = ""): string | null {
  const plain = data.getData("text/plain");
  const line = prefix.slice(prefix.lastIndexOf("\n") + 1);
  if (inFence(prefix) || (line.match(/`/g) || []).length % 2 === 1) return null;
  const html = data.getData("text/html");
  if (/application\/x-tex|data-(?:latex|math)|<math\b/i.test(html)) {
    // Inert template: never import clipboard HTML or fetch remote images.
    const t = document.createElement("template");
    t.innerHTML = html;
    const output = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent || "";
      if (!(node instanceof Element)) return "";
      if (node.matches("script,style,noscript")) return "";
      if (node.matches("pre")) return "\n```\n" + node.textContent + "\n```\n";
      if (node.matches("code")) return "`" + node.textContent + "`";
      if (node.matches(".katex-display,.katex,math,[data-latex],[data-math]")) {
        const expr = (node.getAttribute("data-latex") || node.getAttribute("data-math") ||
          node.querySelector('annotation[encoding="application/x-tex"]')?.textContent || "").trim();
        if (expr) return node.matches('.katex-display,[display="block"],[data-display="true"]')
          ? "\n$$\n" + expr + "\n$$\n" : "$" + expr + "$";
      }
      const body = Array.from(node.childNodes, output).join("");
      if (node.matches("br")) return "\n";
      if (node.matches("b,strong")) return "**" + body + "**";
      if (node.matches("i,em")) return "*" + body + "*";
      if (node.matches("a") && /^https?:/i.test(node.getAttribute("href") || "")) return "[" + body + "](" + node.getAttribute("href") + ")";
      if (node.matches("li")) return "- " + body.trim() + "\n";
      if (node.matches("h1,h2,h3,h4,h5,h6")) return "#".repeat(Number(node.tagName[1])) + " " + body + "\n\n";
      if (node.matches("p,div,section,article,ul,ol")) return body + "\n\n";
      return body;
    };
    if (t.content.querySelector('annotation[encoding="application/x-tex"],[data-latex],[data-math]')) {
      const converted = Array.from(t.content.childNodes, output).join("").trim();
      if (converted.includes("$")) return converted;
    }
  }
  const normalized = normalizeCopiedMath(plain);
  return normalized !== plain || plain.includes("$$") || /\$[^$\n]+\$/.test(plain) ? normalized : null;
}
