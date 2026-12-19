"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useId, useEffect, type ReactNode } from "react";
import { int, money2 } from "@/lib/format";
import { readSalaryPreview } from "./SalaryPreview";
import Glyph, { type GlyphName } from "./Glyph";

export function Period({month,years,store,stores,previous,next}:{
  month:string;years:string[];store:string;stores:{id:string;name:string}[];previous:string;next:string
}){
  const router=useRouter();
  function choose(ym:string,id=store){
    const query=new URLSearchParams({month:ym});
    if(id!=="all") query.set("store",id);
    router.push("/?"+query,{scroll:false});
  }
  return <div className="jc-filters">
    <label><Glyph name="store" size={16}/><select aria-label="门店" value={store} onChange={e=>choose(month,e.target.value)}>
      <option value="all">全部门店</option>
      {stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select><Glyph name="down" size={14}/></label>
    <div><Link aria-label="上一月" href={previous} scroll={false}><Glyph name="prev" size={16}/></Link>
      <Glyph name="calendar" size={16}/>
      <select aria-label="年份" value={month.slice(0,4)} onChange={e=>choose(e.target.value+month.slice(4))}>
        {years.map(y=><option key={y} value={y}>{y}年</option>)}
      </select>
      <select aria-label="月份" value={month.slice(5)} onChange={e=>choose(month.slice(0,5)+e.target.value)}>
        {Array.from({length:12},(_,i)=><option key={i} value={String(i+1).padStart(2,"0")}>{i+1}月</option>)}
      </select>
      <Link aria-label="下一月" href={next} scroll={false}><Glyph name="next" size={16}/></Link>
    </div>
  </div>
}

export function Detail({title,label,icon,scope,value,children}:{title:string;label:string;icon:GlyphName;scope:string;value:string;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" className="jc-detail" onClick={()=>ref.current?.showModal()} aria-haspopup="dialog">
      <i><Glyph name={icon}/></i><span>{label}<strong>{value}</strong></span><Glyph name="next" size={16}/>
    </button>
    <dialog ref={ref} aria-label={title} className="jc-drawer" onClick={e=>{if(e.target===ref.current)ref.current.close()}}>
      <div><header><h2>{title}</h2><button type="button" aria-label="关闭详情" onClick={()=>ref.current?.close()}><Glyph name="close"/></button></header>
      <p>{scope}</p>{children}</div>
    </dialog>
  </>;
}

type Point={month:string;profit:number|null;orders:number|null;avg_profit:number|null};
type Metric=Exclude<keyof Point,"month">;
const modes={profit:"分润",orders:"单量",avg_profit:"单均分润"};
export function Trend({months}:{months:Point[]}){
  const [mode,setMode]=useState<Metric>("profit");
  const [hover,setHover]=useState<number|null>(null);
  const fill=useId();
  const amounts=months.map(m=>m[mode]);
  const valid=amounts.filter((x):x is number=>x!=null);
  const max=Math.max(0,...valid), min=Math.min(0,...valid);
  const tick=Math.max(1,Math.pow(10,Math.floor(Math.log10((max-min||1)/4))));
  const step=Math.ceil((max-min||1)/4/tick)*tick;
  const base=Math.floor(min/step)*step;
  const count=Math.max(1,Math.ceil((max-base)/step));
  const unit=mode==="orders"?"单":"元";
  const format=mode==="orders"?int:money2;
  const x=(i:number)=>months.length===1?50:i*100/(months.length-1);
  const y=(n:number)=>100-100*(n-base)/(step*count);
  const active=hover??amounts.length-1;
  const groups:{x:number;y:number}[][]=[];
  amounts.forEach((a,i)=>{
    if(a==null)return;
    if(i===0||amounts[i-1]===null)groups.push([]);
    groups[groups.length-1].push({x:x(i),y:y(a)});
  });
  return <section className="jc-panel jc-chart">
    <header><h2>经营趋势</h2><div className="jc-tabs">{(Object.keys(modes) as Metric[]).map(k=>
      <button type="button" key={k} aria-pressed={mode===k} onClick={()=>setMode(k)}>{modes[k]}</button>)}</div>
    </header>
    {valid.length?<><div className="jc-chart-key"><i/>{months[active].month} · {modes[mode]} <b>{amounts[active]===null?"暂无记录":format(amounts[active])+" "+unit}</b></div>
    <div className="jc-plot" onMouseLeave={()=>setHover(null)}>
      {Array.from({length:count+1},(_,i)=><div className="jc-gridline" key={i} style={{bottom:i/count*100+"%"}}><span>{int(base+i*step)}</span></div>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#18ae83" stopOpacity=".24"/><stop offset="100%" stopColor="#18ae83" stopOpacity=".01"/>
        </linearGradient></defs>
        {groups.map((group,i)=>{
          const points=group.map(p=>p.x+","+p.y).join(" ");
          return <g key={i}><polygon fill={"url(#"+fill+")"} points={group[0].x+",100 "+points+" "+group[group.length-1].x+",100"}/>
            <polyline points={points} vectorEffect="non-scaling-stroke" stroke="#13856b" strokeWidth="2.6" strokeLinejoin="round" fill="none"/></g>
        })}
      </svg>
      {months.map((p,i)=><button type="button" key={p.month} className="jc-tick" style={{left:x(i)+"%",width:100/months.length+"%"}} aria-label={p.month+" "+modes[mode]+" "+(p[mode]==null?"无记录":format(p[mode])+unit)}
        onMouseEnter={()=>setHover(i)} onClick={()=>setHover(i)} onFocus={()=>setHover(i)} onBlur={()=>setHover(null)} aria-pressed={active===i}>
        {p[mode]!=null?<i style={{top:y(p[mode])+"%"}}/>:null}<span>{Number(p.month.slice(-2))}月</span>
      </button>)}
    </div></>:<p className="jc-empty">所选时间段暂无{modes[mode]}记录。</p>}
  </section>;
}

export function PayrollSummary({month, demo, href, gross, mistake}:{
  month:string;demo:boolean;href:string;gross:number|null;mistake:number|null
}){
  const [values,setValues] = useState({gross,mistake});
  useEffect(()=>{
    if (!demo) return;
    const {totals}=readSalaryPreview(month);
    setValues({gross:totals.gross,mistake:totals.mistake_total});
  },[demo,month]);
  const format=(n:number|null)=>n==null?(demo?"读取中…":"暂无"):money2(n)+" 元";
  return <>
    <Link href={href}>当月应发 <b>{format(demo ? values.gross : gross)}</b></Link>
    <Link href={href}>失误扣款 <b>{format(demo ? values.mistake : mistake)}</b></Link>
  </>;
}
