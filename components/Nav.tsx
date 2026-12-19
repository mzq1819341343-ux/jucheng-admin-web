"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import LogoutButton from "./LogoutButton";
import NavShell from "./NavShell";
import Glyph, { Emblem, type GlyphName } from "./Glyph";
import { useConsoleNavChrome, type ConsoleNavChrome, type ConsoleRole } from "./ConsoleSession";
import type { DemoBiz } from "./DemoBizSwitcher";

const roles = {owner:"老板",partner:"合伙人",staff:"店员"};
type Entry = [string, string, GlyphName];
const report = "/business/aihuishou/reports";
function menus({role,grantedIds}:ConsoleNavChrome) {
  const allowed = grantedIds.includes("aihuishou");
  const business:Entry[] = [["/","经营概览","grid"]];
  if(allowed) {
    business.push([report,"经营报表","chart"]);
    if(role!=="staff") business.push(["/business/aihuishou/briefing","经营通报","send"]);
  }
  const people:Entry[] = [["/salary", role==="staff"?"我的薪酬":"工资管理","pay"],["/expenses","报销管理","bill"],["/members","成员与权限","team"]];
  const system:Entry[] = [["/status","数据状态","activity"],["/help","操作手册","book"]];
  return [{title:"业务经营",items:business},{title:"团队与财务",items:people},{title:"系统支持",items:system}];
}

function Sidebar({chrome}:{chrome:ConsoleNavChrome}) {
  const pathname = usePathname();
  const email=chrome.email?.replace(/^(.{0,2})[^@]*@/,"$1***@");
  return <>
    <Link href="/" className="jc-brand"><Emblem/>聚成<span>经营后台</span></Link>
    <nav className="menu" aria-label="主导航">
    {menus(chrome).map(group=><div key={group.title} className="jc-group">
      <p>{group.title}</p>
      {group.items.map(([href,title,icon])=>{
        const active = href===report ? pathname===report : pathname===href || pathname.startsWith(href+"/");
        return <Link key={href} href={href} aria-current={active?"page":undefined}>
          <Glyph name={icon} size={19}/>{title}
        </Link>;
      })}
    </div>)}
    </nav>
    <div className="jc-profile">
      <div className="jc-avatar">{roles[chrome.role][0]}</div>
      <div><strong>{roles[chrome.role]}</strong><small>{chrome.demo?"演示账号":email}</small></div>
      <LogoutButton/>
    </div>
  </>;
}

export function ConsoleDemoBar(){
  return <Suspense fallback={<div className="jc-top"/>}><TopBar/></Suspense>;
}

function TopBar(){
  const view=useSearchParams().get("view");
  const chrome=useConsoleNavChrome();
  const pathname=usePathname();
  const dialog=useRef<HTMLDialogElement>(null);
  const [query,setQuery]=useState("");
  useEffect(()=>{dialog.current?.close()},[pathname,view]);
  useEffect(()=>{
    function shortcut(e:KeyboardEvent){
      if((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==="k" && dialog.current){
        e.preventDefault();setQuery("");dialog.current.showModal();
      }
    }
    document.addEventListener("keydown",shortcut);
    return ()=>document.removeEventListener("keydown",shortcut);
  },[]);
  if(!chrome) return <div className="jc-top"/>;
  const links=menus(chrome).flatMap(g=>g.items);
  const extras:Entry[]=chrome.grantedIds.includes("aihuishou") ? (
    chrome.role!=="staff"
      ? [[report+"?view=compare","多店对比","compare"],[report+"?view=costs","门店成本","store"],[report+"?view=breakdown","净利构成","pie"]]
      : [[report+"?view=compare","多店对比","compare"]]
  ) : [];
  const pages=[...links,...extras];
  const current=pathname===report
    ? pages.find(([url])=>url===report+"?view="+view)?.[1] ?? links.find(([url])=>url===report)?.[1]
    : links.find(([url])=>url===pathname||pathname.startsWith(url+"/"))?.[1];
  const aliases: Record<string,string>={"/":"总览 首页 看板","/salary":"工资 薪资 薪酬 提成","/help":"帮助","/members":"成员 权限","/expenses":"费用"};
  const results=pages.filter(([url,title])=>(title+" "+(aliases[url]??"")).includes(query.trim()));
  return <div className="jc-top">
    <div className="jc-crumb"><Glyph name="store"/>聚成{chrome.grantedIds.includes("aihuishou")?" · 爱回收":""} <Glyph name="next" size={14}/> <b>{current??"工作台"}</b></div>
    <button type="button" className="jc-search" aria-label="搜索页面" onClick={()=>{setQuery("");dialog.current?.showModal()}}><Glyph name="search" size={17}/><span>搜索页面</span><kbd>⌘ K</kbd></button>
    {chrome.demo?<div className="jc-demo">
      <span>演示数据</span>
      <select aria-label="切换演示角色" value={chrome.role} onChange={e=>{
        document.cookie="demo_role="+e.target.value+"; path=/; max-age=86400; SameSite=Lax";
        window.location.reload();
      }}>{(Object.keys(roles) as ConsoleRole[]).map(role=><option key={role} value={role}>{roles[role]}</option>)}</select>
      <select aria-label="切换演示业务授权" value={chrome.demoBiz} onChange={e=>{
        const next = e.target.value as DemoBiz;
        document.cookie="demo_biz="+next+"; path=/; max-age=86400; SameSite=Lax";
        window.location.reload();
      }}>
        <option value="all">全部业务</option>
        <option value="aihuishou">仅爱回收</option>
        <option value="none">无授权</option>
      </select>
    </div>:null}
    <dialog className="jc-find" aria-label="搜索页面" ref={dialog} onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
      <div><div className="jc-input"><Glyph name="search"/><input placeholder="输入页面名称" aria-label="页面名称" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key!=="Enter" || e.nativeEvent.isComposing || !results.length) return;
        e.preventDefault();
        e.stopPropagation();
        dialog.current?.querySelector("a")?.click();}}/>
      <button type="button" aria-label="关闭搜索" onClick={()=>dialog.current?.close()}><Glyph name="close"/></button></div>
      {results.map(([url,title,icon])=><Link key={url} href={url} onClick={()=>dialog.current?.close()}><Glyph name={icon}/>{title}</Link>)}
      {!results.length?<p>没有匹配的页面，请换个关键词。</p>:null}</div>
    </dialog>
  </div>;
}
export default function Nav(){
  const chrome=useConsoleNavChrome();
  const fallback=<div className="jc-brand"><Emblem/>聚成</div>;
  return <NavShell><Suspense fallback={fallback}>{chrome?<Sidebar chrome={chrome}/>:fallback}</Suspense></NavShell>;
}
