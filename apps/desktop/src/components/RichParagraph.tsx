import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { readNotePaste } from "../noteClipboard";
import type { MarkdownBlock } from "../markdownBlocks";
import "./richParagraph.css";

// Only round-trip blocks whose complete syntax the inline editor understands.
// Mixed TeX, URLs, code, lists and complex HTML keep the lossless raw editor.
export function richEligible(block: MarkdownBlock) {
  if (!["paragraph", "heading", "blockquote"].includes(block.kind)) return false;
  if (block.kind === "heading" && !/^#{1,6} /.test(block.raw)) return false;
  if (block.kind === "blockquote" && !/^> [^>#]/.test(block.raw)) return false;
  const text = block.raw.replace(/^(?:#{1,6} |>\s?)/,"")
    .replace(/<\/?(?:strong|em|u|b|i|mark)>|<span style="(?:background-)?color:#[a-f0-9]{6}">|<\/span>/gi,"");
  return !!text.trim() && !/[\n\r`$\\<>\[\]~]|https?:|www\.|&(?:#\d+|\w+);|^\/|^[-*+] /i.test(text);
}
function color(raw: string) {
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(raw);
  if (rgb) return "#" + rgb.slice(1).map(c => (+c).toString(16).padStart(2,"0")).join("");
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw : "";
}
function serialize(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent || "").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inner = Array.from(node.childNodes)
    .filter(n => !(n.nodeType === Node.TEXT_NODE && /^\n+$/.test(n.textContent || "")))
    .map(serialize).join("");
  if (!(node instanceof HTMLElement)) return inner;
  if (node.tagName === "BR") return "\n";
  let body = inner;
  if (/^(B|STRONG)$/.test(node.tagName) || Number(node.style.fontWeight) >= 600 || node.style.fontWeight === "bold") body = "<strong>" + body + "</strong>";
  if (/^(I|EM)$/.test(node.tagName) || node.style.fontStyle === "italic") body = "<em>" + body + "</em>";
  if (node.tagName === "U" || node.style.textDecoration.includes("underline")) body = "<u>" + body + "</u>";
  if (node.tagName === "MARK") body = "<mark>" + body + "</mark>";
  const fg = color(node.style.color || node.getAttribute("color") || "");
  const bg = color(node.style.backgroundColor);
  if (fg) body = `<span style="color:${fg}">${body}</span>`;
  if (bg) body = `<span style="background-color:${bg}">${body}</span>`;
  return body;
}
interface Props {
  block: MarkdownBlock; html: string; light: boolean;
  onTyping: (active: boolean) => void;
  onRaw: (e: React.MouseEvent<HTMLDivElement>) => void;
  commit: (block: MarkdownBlock, raw: string) => void;
  split: (block: MarkdownBlock, draft: string, offset: number) => void;
  onSnippet?: (value: string) => void;
}
export function RichParagraph({block, html, light, onTyping, onRaw, commit, split, onSnippet}: Props) {
  const editor = useRef<HTMLDivElement>(null);
  const sent = useRef<string | null>(null);
  const [pos,setPos] = useState<{left:number;top:number} | null>(null);
  const prefix = block.raw.match(/^(?:#{1,6} |>\s?)/)?.[0] || "";
  useLayoutEffect(() => {
    if (editor.current && sent.current !== block.raw) {
      editor.current.innerHTML = html.trim().replace(/>\n+</g, "><");
      sent.current = block.raw;
    }
  }, [block.raw, html]);
  const range = () => {
    const selection = window.getSelection();
    if (!selection?.rangeCount) return;
    const r = selection.getRangeAt(0);
    return editor.current?.contains(r.commonAncestorContainer) ? r : undefined;
  };
  const show = () => {
    const r = range();
    if (!r || r.collapsed) { setPos(null); return; }
    const rect = r.getBoundingClientRect();
    setPos({left:Math.max(8, Math.min(innerWidth-354,rect.left + rect.width/2 - 170)),
            top:Math.max(6, Math.min(innerHeight - 56, rect.top > 64 ? rect.top-50 : rect.bottom+8))});
  };
  const save = () => {
    if (!editor.current) return;
    const value = prefix + serialize(editor.current).replace(/\n$/,"");
    const next = value || " ";
    if (sent.current !== next) {
      sent.current = next;
      commit(block,next);
    }
  };
  const sides = () => {
    const r = range();
    if (!r || !editor.current) return;
    const before = document.createRange(), after = document.createRange();
    before.selectNodeContents(editor.current); after.selectNodeContents(editor.current);
    before.setEnd(r.startContainer,r.startOffset); after.setStart(r.endContainer,r.endOffset);
    return [serialize(before.cloneContents()),serialize(after.cloneContents())];
  };
  useLayoutEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const check = () => { if (!range() || range()?.collapsed) close(); };
    window.addEventListener("scroll", close, true);
    document.addEventListener("selectionchange",check);
    return () => {
      window.removeEventListener("scroll", close, true);
      document.removeEventListener("selectionchange",check);
    };
  }, [pos]);
  const action = (cmd: string, value = "") => {
    if (!range()) return;
    if (cmd === "quote") {
      const raw = block.raw.replace(/^(?:#{1,6} |>\s?)/,"");
      commit(block, prefix.startsWith(">") ? raw : "> " + raw);
    } else if (cmd === "snippet") onSnippet?.(range()!.toString());
    else {
      document.execCommand("styleWithCSS",false,"true");
      document.execCommand(cmd,false,value);
      document.execCommand("styleWithCSS",false,"false");
      save();
    }
    setPos(null);
  };
  useLayoutEffect(() => {
    const el = editor.current!;
    const handler = (event: Event) => {
      const name = (event as CustomEvent<string>).detail;
      if (!range()) return;
      if (["bold","italic","underline","quote"].includes(name)) {
        event.preventDefault();
        action(name);
      }
    };
    el.addEventListener("fn-rich-format",handler);
    return () => el.removeEventListener("fn-rich-format",handler);
  });
  return <>
    <div className="fn-block-body fn-rich-text" ref={editor} contentEditable suppressContentEditableWarning
      role="textbox" aria-label="直接编辑段落" spellCheck={false}
      onClick={e => { if(e.altKey) onRaw(e); else e.stopPropagation(); }}
      onDoubleClick={e => { if(e.ctrlKey) onRaw(e); }}
      onMouseUp={show} onKeyUp={show} onFocus={() => onTyping(true)} onBlur={() => { setPos(null); onTyping(false); }}
      onInput={e => { if (!(e.nativeEvent as InputEvent).isComposing) save(); }}
      onCompositionEnd={save}
      onDrop={e => { e.preventDefault(); }}
      onPaste={e => {
        e.preventDefault();
        const parts = sides();
        const math = readNotePaste(e.clipboardData);
        if (!parts) return;
        const text = math ?? e.clipboardData.getData("text/plain");
        if (!text) return;
        if (math !== null || text.includes("\n")) {
          onTyping(false);
          commit(block, prefix + parts[0] + text + parts[1]);
        } else document.execCommand("insertText",false,text);
      }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Escape") { setPos(null); editor.current?.blur(); return; }
        if (e.key === "Enter") {
          e.preventDefault(); e.stopPropagation();
          const parts = sides();
          if (!parts) return;
          if (e.shiftKey) commit(block, prefix + parts[0] + "\n" + parts[1]);
          else split(block,prefix + parts.join(""),prefix.length + parts[0].length);
        }
      }}
    />
    {pos && createPortal(<div role="toolbar" aria-label="选区格式" className={"fn-rich-tools " + (light ? "" : "fn-tools-dark")}
      style={pos} onMouseDown={e => e.preventDefault()} onClick={e => e.stopPropagation()}>
      <button type="button" title="加粗" onClick={()=>action("bold")}><b>B</b></button>
      <button type="button" title="斜体" onClick={()=>action("italic")}><i>I</i></button>
      <button type="button" title="下划线" onClick={()=>action("underline")}><u>U</u></button>
      <span/>
      {["#cc4141","#cb711c","#19815e","#3375d0","#9857c2"].map((c,i) =>
        <button key={c} type="button" title={["红色","橙色","绿色","蓝色","紫色"][i]} style={{color:c,fontWeight:750}} onClick={()=>action("foreColor",c)}>A</button>)}
      <button type="button" title="高亮标注" onClick={()=>action("hiliteColor",light ? "#ffe38a" : "#88651f")}><mark>标</mark></button>
      <button type="button" title="引用段落" onClick={()=>action("quote")}>❝</button>
      <button type="button" title="清除格式" onClick={()=>action("removeFormat")}>Tx</button>
      {onSnippet && <button type="button" title="存为常用语" onClick={()=>action("snippet")}>＋</button>}
    </div>, document.body)}
  </>;
}
