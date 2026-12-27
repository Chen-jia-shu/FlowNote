import type {ProjectTask} from "./types";
import {cards,bodyOf,cardTitle,snippet,SUMMARY} from "./noteBoard";
import {stripHtml} from "./utils";
import {getLineMemoFullMarkdown} from "./lineMemoUtils";

export function sourceNotes(p:ProjectTask,full=false){
  return Object.values(cards(p)).filter(n=>!n.archived&&n.id!==SUMMARY).map(n=>{
    const raw=bodyOf(p,n);
    return full?"### "+cardTitle(p,n)+"\n\n"+raw:"- "+cardTitle(p,n)+" — "+excerpt(raw);
  }).join("\n\n");
}
function excerpt(s:string){
  const text=snippet(s);
  return text.slice(0,160)+(text.length>160||s.length>350?"…":"")||"暂无正文";
}
export function summaryText(p:ProjectTask,projects:ProjectTask[]){
 const out:string[]=[];
 const group=p.kind==="topic"?[p,...projects.filter(t=>t.topicId===p.id&&!t.archived&&t.kind!=="topic")]:[p];
 for(const task of group){
   const lines=task.lines.filter(l=>l.type!=="image"&&stripHtml(l.html).trim());
   const todos=lines.filter(l=>l.type==="todo");
   out.push("## "+task.title+" · 已勾选 "+todos.filter(l=>l.done).length+"/"+todos.length);
   for(const l of lines){
     const memo=getLineMemoFullMarkdown(l);
     const label=l.type!=="todo"?"":l.done?"已完成 · ":l.doing?"进行中 · ":"待办 · ";
     const pad="  ".repeat(Math.min(12,Math.max(l.indent||0,0)));
     out.push(pad+"- "+label+stripHtml(l.html)+(memo?"\n"+pad+"  随记 · "+excerpt(memo):""));
   }
   if(task.logs.length)out.push("\n### 进展手记",...task.logs.map(l=>"- "+l.ts+"　"+excerpt(l.text)));
   const notes=sourceNotes(task);
   if(notes)out.push("\n### 笔记摘要",notes);
 }
 return out.join("\n");
}
