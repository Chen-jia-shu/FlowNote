import { useCallback, useEffect, useRef, useState } from "react";
import { resolveLineTaskStatus } from "../taskStatusUtils";
import type { NoteLine } from "../types";
import type { RadialStatusAnchor } from "./RadialStatusPicker";

export function useDayStatusWheel(page: string) {
  const [anchor,setAnchor] = useState<(RadialStatusAnchor & {ymd:string}) | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const clear = useCallback(() => window.clearTimeout(timer.current), []);
  const close = useCallback(() => { clear(); setAnchor(null); }, [clear]);
  useEffect(() => { close(); return clear; }, [page, close, clear]);
  const open = (ymd:string,line:NoteLine,el:HTMLElement,keyboard=false) => {
    clear();
    if (!el.isConnected || line.type !== "todo") return;
    const r=el.getBoundingClientRect();
    setAnchor({ymd,lineId:line.id,cx:r.left+r.width/2,cy:r.top+r.height/2,width:r.width,currentStatus:resolveLineTaskStatus(line),daily:true,keyboard});
  };
  return {anchor, open, close, keepOpen:clear,
    scheduleOpen:(ymd:string,line:NoteLine,el:HTMLElement)=>{clear(); timer.current=window.setTimeout(()=>open(ymd,line,el),220);},
    scheduleClose:()=>{clear(); timer.current=window.setTimeout(close,320);}
  };
}
