import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SourceHandle } from "./MarkdownSource";
import { buildOutline, outlineRows, sectionAt } from "../noteOutline";
import { renderResearchMarkdown } from "../markdownRender";
import "./noteOutline.css";

type Props = {
  value: string;
  dir?: string;
  accent: string;
  light: boolean;
  mode: string;
  searchToken?: number | string;
  source: React.RefObject<SourceHandle | null>;
  preview: React.RefObject<HTMLDivElement | null>;
  pauseSync: React.MutableRefObject<number>;
  children: React.ReactNode;
};

export function NoteOutline({value, dir, accent, light, mode, source, preview, searchToken, pauseSync, children}: Props) {
  const {entries, headings} = useMemo(() => buildOutline(value), [value]);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState(0);
  const [width, setWidth] = useState(238);
  const [pin, setPin] = useState<boolean | null>(null);
  const [opened, setOpened] = useState<boolean | null>(null);
  const [query, setQuery] = useState("");
  const [fold, setFold] = useState(new Set<number>());
  const [depth, setDepth] = useState(6);
  const [active, setActive] = useState(-1);
  const [solo, setSolo] = useState<number | null>(null);
  const [history, setHistory] = useState<{index:number; left:number; right:number; mode:string}[]>([]);
  const lock = useRef(0);
  const frame = useRef(0);
  const drag = useRef(0);
  const wide = space >= (mode === "split" ? 980 : 680);
  const long = entries.length > 1 && entries.length <= 1200 && (entries.length >= 6 || value.length >= 3000);
  const dock = wide && (pin ?? long);
  const show = opened ?? dock;
  const current = entries[active];
  const group = entries.some(n => n.parents.length > 0);
  const deep = entries.some(n => n.parents.length > 1);
  const unit = headings ? "节" : "段";
  const {visible, hits} = useMemo(() => outlineRows(entries, depth, fold, query), [entries, depth, fold, query]);
  const rows = useMemo(() => entries.flatMap((_, i) => visible.has(i) ? [i] : []), [entries, visible]);
  const selected = current && !visible.has(active) ? current.parents.slice().reverse().find(p => visible.has(p)) : active;
  const sectionHtml = useMemo(() => {
    const n = solo === null ? null : entries[solo];
    return n ? renderResearchMarkdown(value.split("\n").slice(n.line, n.end+1).join("\n"),dir) : "";
  }, [solo, value, entries, dir]);

  useLayoutEffect(() => {
    const el = root.current!;
    const ro = new ResizeObserver(() => setSpace(el.clientWidth));
    setSpace(el.clientWidth);
    ro.observe(el);
    return () => { ro.disconnect(); cancelAnimationFrame(frame.current); };
  }, []);

  // Line offsets belong to one document revision only.
  useLayoutEffect(() => {
    setSolo(null);
    setHistory(h => h.length ? [] : h);
    setActive(i => Math.min(i, entries.length-1));
  }, [value, searchToken]);
  const structure = useMemo(() => entries.map(n=>n.level+" "+n.title).join("\n"),[entries]);
  useEffect(() => { setFold(new Set()); setDepth(6); }, [structure]);

  useEffect(() => {
    if (!show || dock) return;
    const outside = (ev:PointerEvent) => {
      if (!(ev.target instanceof Element) || !root.current?.contains(ev.target.closest(".fn-outline-rail,.fn-outline-toggle"))) setOpened(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [show,dock]);
  useEffect(() => {
    if (!show || query.trim()) return;
    const box = list.current;
    const el = box?.querySelector<HTMLElement>("[aria-current=true]");
    if (!el || !box) return;
    const y = el.offsetTop - box.scrollTop;
    if (y < 0 || y + el.offsetHeight > box.clientHeight) box.scrollTop = el.offsetTop - box.clientHeight * .4;
  }, [selected,show,query,visible]);
  useEffect(() => {
    if (solo === null && (!show || dock)) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.isComposing) return;
      e.stopPropagation(); e.preventDefault();
      if (solo !== null) setSolo(null);
      else if (query) setQuery("");
      else setOpened(false);
    }
    document.addEventListener("keydown",onKey,true);
    return () => document.removeEventListener("keydown",onKey,true);
  },[show, dock, solo, query]);

  function row(i:number) {
    return preview.current?.querySelector<HTMLElement>('[data-start-line="' + entries[i].line + '"]');
  }
  function scroll(e:React.UIEvent<HTMLDivElement>) {
    const el = e.target;
    if (performance.now() < lock.current || (el !== preview.current && el !== source.current?.element)) return;
    const pv = preview.current;
    const ta = source.current;
    const top = pv?.getBoundingClientRect().top ?? 0;
    const next = sectionAt(entries.length, i => el === pv
      ? (row(i)?.getBoundingClientRect().top ?? Infinity) <= top+28
      : !!ta && ta.lineTop(entries[i].line) <= ta.scrollTop+28);
    setActive(next);
  }
  function jump(i:number, back=false) {
    const n = entries[i];
    if (!n && i !== -1) return;
    const ta = source.current, pv = preview.current;
    const last = history.at(-1);
    if (back) setHistory(history.slice(0,-1));
    else setHistory(h=>[...h.slice(-29),{index:active,left:ta?.scrollTop??0,right:pv?.scrollTop??0,mode}]);
    setActive(i);
    setSolo(null);
    if (!dock) setOpened(false);
    lock.current = pauseSync.current = performance.now()+240;
    cancelAnimationFrame(frame.current);
    const place = () => {
      if (performance.now() >= lock.current || source.current!==ta || preview.current!==pv) return;
      if (back && last?.mode===mode) {
        if (ta) ta.scrollTop=last.left;
        if (pv) pv.scrollTop=last.right;
        return;
      }
      if (ta) ta.scrollTop = n ? Math.max(0,ta.lineTop(n.line)-13) : 0;
      if (pv) {
        const target=n ? row(i) : null;
        if (target) pv.scrollTop+=target.getBoundingClientRect().top-pv.getBoundingClientRect().top-10;
        else if (!n) pv.scrollTop=0;
      }
    };
    if (ta && n && !back) ta.gotoLine(n.line);
    place();
    frame.current=requestAnimationFrame(()=>{
      place();
      if (n && !back) row(i)?.animate([{backgroundColor:accent+"30"},{backgroundColor:"transparent"}],{duration:850});
      frame.current=requestAnimationFrame(place);
    });
  }
  function locate() {
    setDepth(6);setQuery("");setFold(new Set());
    if (!show) setOpened(true);
  }
  const resetLock=()=>{if(lock.current>performance.now()){lock.current=0;pauseSync.current=0;}};
  return <div ref={root} className={'fn-outline '+(light?'light':'dark')} data-reading-region="note"
      style={{"--ol-accent":accent,"--ol-width":Math.min(width,Math.max(180,space*.36))+"px"} as React.CSSProperties}>
    <div className="fn-outline-bar">
      <button type="button" className="fn-outline-toggle" aria-expanded={show} onClick={()=>setOpened(!show)} title="打开或收起当前笔记的目录">
        <svg width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="1.5" y="2" width="15" height="14" rx="2"/><path d="M7 2v14M3 6h2m-2 3h2"/></svg>
        笔记大纲{!show&&entries.length>0?" "+entries.length:""}
      </button>
      {history.length>0&&<button type="button" className="ol-back" onClick={()=>jump(history[history.length-1].index,true)} title="回到跳转前的阅读位置">↶ 返回</button>}
      <button type="button" className="ol-place" onClick={locate} title="在大纲中显示当前位置">{current ? current.title : entries.length ? "开头" : ""}</button>
      {entries.length>0&&<div className="ol-move">
        <button type="button" title="上一处" disabled={active<0} onClick={()=>jump(active-1)}>‹</button>
        <span>{active+1}/{entries.length}</span>
        <button type="button" title="下一处" disabled={active>=entries.length-1} onClick={()=>jump(active+1)}>›</button>
      </div>}
      {current&&<button type="button" className="ol-only" onClick={()=>{setSolo(solo===null?active:null);if(!dock)setOpened(false)}}>{solo===null?"只看本"+unit:"返回全文"}</button>}
    </div>
    <div className="ol-frame">
      {show&&<aside className={"fn-outline-rail "+(dock?"dock":"float")} aria-label="笔记章节导航">
        <div className="ol-head"><b>笔记大纲</b><span>{entries.length} {unit}</span>
          {wide&&<button type="button" title={dock?"取消固定，改用悬浮大纲":"固定到左侧"} onClick={()=>{setPin(!dock);setOpened(true)}}>{dock?"浮动":"固定"}</button>}
          <button type="button" aria-label="收起笔记大纲" onClick={()=>setOpened(false)}>×</button>
        </div>
        {(entries.length>5||query)&&<input type="search" aria-label="查找笔记章节" placeholder={headings?"搜索标题…":"搜索段落首句…"} value={query}
          onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
            if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();const ix=entries.findIndex(n=>n.title.toLowerCase().includes(query.trim().toLowerCase()));if(ix>=0)jump(ix)}
            if(e.key==="Escape"){e.stopPropagation();setQuery("")}
          }}/>}
        <div className="ol-buttons">
          {query.trim()?<><span>找到 {hits} {unit}</span><button type="button" onClick={()=>setQuery("")}>清空</button></>:group?
            <>{(deep?[6,1,2]:[6,1]).map(d=><button type="button" key={d} aria-pressed={depth===d} onClick={()=>{setDepth(d);setFold(new Set())}}>{d===6?"全部":d===1?"一级":"至二级"}</button>)}
            <button type="button" onClick={()=>{setDepth(6);setFold(fold.size?new Set():new Set(entries.flatMap(n=>n.parents)))}}>{fold.size?"展开":"收起"}</button></>:
            !headings?<span>{entries.length?"按段落首句导航":"写下第一段即可导航"}</span>:null}
        </div>
        <div className="ol-list fine-scroll" ref={list}>
          {rows.map(i=>{
            const n=entries[i],hasChildren=entries[i+1]?.parents.includes(i)&&!query.trim()&&n.parents.length+1<depth;
            const suffix=n.total>1?n.order+"/"+n.total:"";
            return <div className="ol-row" aria-current={i===selected} key={n.line} style={{paddingLeft:Math.min(5,n.parents.length)*13+3}}>
              {hasChildren?<button type="button" className="ol-fold" aria-label={(fold.has(i)?"展开":"折叠")+n.title} aria-expanded={!fold.has(i)} onClick={()=>{const f=new Set(fold);if(!f.delete(i))f.add(i);setFold(f)}}>{fold.has(i)?"▸":"▾"}</button>:<span className="ol-dot">{headings?"·":i+1}</span>}
              <button type="button" className="ol-jump" data-line={n.line} title={n.title+" "+suffix+" · 第 "+(n.line+1)+" 行\n"+n.hint} onClick={()=>jump(i)}>
                <span>{n.title}{query.trim()&&suffix&&<small>{n.hint}</small>}</span>{suffix&&<small>{suffix}</small>}
              </button>
            </div>
          })}
          {!rows.length&&query&&<span>没有匹配项</span>}
        </div>
        {dock&&<div className="ol-grip" title="拖动调整大纲宽度" onPointerDown={e=>{drag.current=e.clientX-e.currentTarget.parentElement!.clientWidth;e.currentTarget.setPointerCapture(e.pointerId)}}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))setWidth(Math.max(180,Math.min(400,e.clientX-drag.current)))}}/>}
      </aside>}
      <div className="ol-panes" onScrollCapture={scroll} onWheelCapture={resetLock} onPointerDownCapture={resetLock}>
        <div className="ol-under" inert={solo!==null}>{children}</div>
        {solo!==null&&<div key={solo} className="ol-solo fine-scroll" data-reading-region="note">
          <div className="ol-readonly">只读 · 返回全文后可编辑</div>
          <div className={"flownote-md-prose "+(light?"fn-prose-light":"fn-prose-dark")} dangerouslySetInnerHTML={{__html:sectionHtml}} />
        </div>}
      </div>
    </div>
  </div>
}
