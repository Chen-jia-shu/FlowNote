import "./markdownSource.css";
import React, { useLayoutEffect, useRef } from "react";
import { EditorState, StateField, StateEffect, Text } from "@codemirror/state";
import { EditorView, Decoration, WidgetType, placeholder, keymap, type DecorationSet } from "@codemirror/view";
import { history, historyKeymap, defaultKeymap } from "@codemirror/commands";
import { resolveAssetUrl } from "../storage";
import { parseImageToken } from "../markdownBlocks";
import { readNotePaste } from "../noteClipboard";
import { renderResearchMarkdown } from "../markdownRender";

class InlineMedia extends WidgetType {
  constructor(readonly src: string, readonly label: string, readonly math = false) { super(); }
  eq(other: InlineMedia) { return this.src === other.src && this.label === other.label && this.math === other.math; }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = "fn-source-media";
    el.contentEditable = "false";
    if (this.math) {
      el.innerHTML = renderResearchMarkdown(this.src);
    } else {
      const img = document.createElement("img");
      img.alt = this.label;
      img.onload = img.onerror = () => view.requestMeasure();
      img.src = this.src;
      el.append(img);
    }
    return el;
  }
}
function media(doc: Text, dir?: string) {
  const widgets = [];
  let fence = "", formulaStart = -1;
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    const text = line.text.trim();
    const delimiter = text.match(/^(`{3,}|~{3,})/)?.[0];
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter.startsWith(fence) && text === delimiter) fence = "";
      continue;
    }
    if (fence) continue;
    let widget: InlineMedia | undefined;
    if (text === "$$") {
      if (formulaStart < 0) { formulaStart = line.from; continue; }
      widget = new InlineMedia(doc.sliceString(formulaStart, line.to), "", true);
      formulaStart = -1;
    } else if (formulaStart < 0) {
      const img = parseImageToken(text);
      if (img && /^(?:\.?\/?assets\/|data:image\/|blob:|asset:)/i.test(img.href)) {
        if (img.href.startsWith("data:image/") && img.href.length > 100) {
          const from = line.from + line.text.indexOf(img.href);
          widgets.push(Decoration.replace({}).range(from + 25, from + img.href.length));
        }
        widget = new InlineMedia(resolveAssetUrl(img.href, dir), img.alt);
      } else if (/^\${1,2}[^$]+\${1,2}$/.test(text) || /^\\\(.+\\\)$/.test(text)) widget = new InlineMedia(text, "", true);
    }
    if (widget) widgets.push(Decoration.widget({ widget, side: 1, block: true }).range(line.to));
  }
  return Decoration.set(widgets);
}

export interface SourceHandle {
  value: string;
  selectionStart: number;
  selectionEnd: number;
  focus(): void;
  setSelectionRange(from: number, to: number): void;
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly element: HTMLElement;
  readonly focused: boolean;
  lineTop(index: number): number;
  gotoLine(index: number): void;
  revealSearchRange(line: number, from: number, to: number): void;
  clearSearchRange(): void;
}
interface Props {
  value: string; className: string; placeholder: string; dir?: string;
  handle: React.RefObject<SourceHandle | null>;
  onChange: (source: SourceHandle) => void;
  onSelect: (source: SourceHandle) => void;
  onScroll: (source: SourceHandle) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onImage: (file: File) => void;
}
export function MarkdownSource(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  useLayoutEffect(() => {
    let disposed = false;
    const decorations = StateField.define<DecorationSet>({
      create: state => media(state.doc, props.dir),
      update: (previous, tr) => tr.docChanged ? media(tr.newDoc, props.dir) : previous,
      provide: field => EditorView.decorations.from(field)
    });
    const setSearchRange=StateEffect.define<{line:number;from:number;to:number}|null>();
    const searchDecorations=StateField.define<DecorationSet>({
      create:()=>Decoration.none,
      update(previous,tr){
        if(tr.docChanged)return Decoration.none;
        for(const e of tr.effects)if(e.is(setSearchRange)){
          if(!e.value)return Decoration.none;
          const l=tr.newDoc.line(Math.max(1,Math.min(tr.newDoc.lines,e.value.line+1)));
          const from=Math.min(l.to,l.from+e.value.from),to=Math.min(l.to,l.from+e.value.to);
          const ranges=[Decoration.line({attributes:{"data-search-highlight":"true"}}).range(l.from)];
          if(to>from)ranges.push(Decoration.mark({class:"fn-search-match"}).range(from,to));
          return Decoration.set(ranges,true);
        }
        return previous;
      },
      provide:f=>EditorView.decorations.from(f)
    });
    const view = new EditorView({
      parent: container.current!,
      state: EditorState.create({doc: props.value, extensions: [
        decorations, searchDecorations, EditorView.lineWrapping, history(), placeholder(props.placeholder),
        EditorView.contentAttributes.of({"data-notes-textarea":"true", "aria-label":"笔记 Markdown 源码", spellcheck:"false"}),
        EditorView.domEventHandlers({
          keydown(event) { latest.current.onKeyDown(event); return event.defaultPrevented; },
          scroll() { if (props.handle.current) latest.current.onScroll(props.handle.current); },
          paste(e, editor) {
            const data = e.clipboardData;
            if (!data) return false;
            const file = Array.from(data.files).find(f => f.type.startsWith("image/"));
            const text = readNotePaste(data, editor.state.sliceDoc(0, editor.state.selection.main.from));
            if (text === null && !file) return false;
            e.preventDefault();
            if (text !== null) editor.dispatch(editor.state.replaceSelection(text), {scrollIntoView:true, userEvent:"input.paste"});
            else if (file) latest.current.onImage(file);
            return true;
          }
        }),
        keymap.of([...historyKeymap, ...defaultKeymap]),
        EditorView.updateListener.of(update => {
          const source = props.handle.current;
          if (!source || disposed || (update.docChanged && update.state.doc.toString() === latest.current.value.replace(/\r\n?/g, "\n"))) return;
          if (update.docChanged) latest.current.onChange(source);
          else if (update.selectionSet || (update.focusChanged && view.hasFocus)) latest.current.onSelect(source);
        })
      ]})
    });
    viewRef.current = view;
    const onReadingScale=(e:Event)=>{if((e as CustomEvent).detail?.region==="note")view.requestMeasure();};
    document.addEventListener("flownote:reading-scale",onReadingScale);
    props.handle.current = {
      get value() { return view.state.doc.toString(); },
      get selectionStart() { return view.state.selection.main.from; },
      get selectionEnd() { return view.state.selection.main.to; },
      get focused() { return view.hasFocus; },
      focus() { view.focus(); },
      setSelectionRange(from, to) {
        const clamp = (n: number) => Math.max(0, Math.min(n, view.state.doc.length));
        view.dispatch({selection:{anchor:clamp(from),head:clamp(to)},scrollIntoView:true});
      },
      element: view.scrollDOM,
      get scrollTop() { return view.scrollDOM.scrollTop; },
      set scrollTop(v) { view.scrollDOM.scrollTop = v; },
      get scrollHeight() { return view.scrollDOM.scrollHeight; },
      get clientHeight() { return view.scrollDOM.clientHeight; },
      revealSearchRange(line, from, to) {
        const l=view.state.doc.line(Math.max(1,Math.min(view.state.doc.lines,line+1)));
        view.dispatch({effects:[setSearchRange.of({line,from,to}),EditorView.scrollIntoView(l.from,{y:"center"})]});
      },
      clearSearchRange() { if(!disposed)view.dispatch({effects:setSearchRange.of(null)}); },
      gotoLine(index) {
        if (disposed || index < 0 || index >= view.state.doc.lines) return;
        const pos = view.state.doc.line(index+1).from;
        view.dispatch({selection:{anchor:pos},effects:EditorView.scrollIntoView(pos,{y:"start",yMargin:12})});
      },
      lineTop(index) {
        if (index >= view.state.doc.lines) return view.contentHeight;
        return view.lineBlockAt(view.state.doc.line(Math.max(1,index + 1)).from).top + view.documentPadding.top;
      }
    };
    return () => { disposed = true; document.removeEventListener("flownote:reading-scale",onReadingScale); view.destroy(); props.handle.current = null; viewRef.current = null; };
  }, [props.dir, props.handle]);
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const old = view.state.doc.toString(), next = props.value.replace(/\r\n?/g,"\n");
    if (old === next) return;
    let start = 0, end = 0;
    while (start < Math.min(old.length, next.length) && old[start] === next[start]) start++;
    while (end < Math.min(old.length,next.length)-start && old[old.length-end-1] === next[next.length-end-1]) end++;
    view.dispatch({changes:{from:start,to:old.length-end,insert:next.slice(start,next.length-end)}});
  }, [props.value]);
  return <div ref={container} className={"fn-source " + props.className} />;
}
