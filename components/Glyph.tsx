const paths = {
  grid:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  chart:"M3 3v18h18M8 16v-4m5 4V6m5 10V9",
  send:"m3 10 18-7-7 18-3-8-8-3zm8 3L21 3",
  pay:"M20 8V6H5a2 2 0 0 1 0-4h12v4M3 4v14a2 2 0 0 0 2 2h15v-5m1-5h-5a2.5 2.5 0 0 0 0 5h5z",
  team:"M15 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM16 3.5a4 4 0 0 1 0 7.5m1.5 3.5c3.5.5 4.5 3 4.5 5.5",
  bill:"M5 3h14v18l-4-2-3 2-3-2-4 2ZM9 7h6m-6 4h6m-6 4h3",
  activity:"M2 12h5l3-9 4 18 3-9h5",
  book:"M12 6C9 4 5 4 2 5v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-3-1-7-1-10 1v14",
  store:"M4 11v10h16V11M5 3h14l3 6a3.33 3.33 0 0 1-6.67 0 3.33 3.33 0 0 1-6.66 0A3.33 3.33 0 0 1 2 9zM9 21v-6h6v6",
  calendar:"M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M3 10h18M7 3v4m10-4v4",
  target:"M20.8 9A9 9 0 1 1 15 3.5M16 12a4 4 0 1 1-4-4m0 4 9-9m-4 0v4h4",
  parts:"M7 8V6a5 5 0 0 1 10 0v2M4 8h16l1 13H3ZM9 12v1m6-1v1",
  web:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3c5 4 5 14 0 18-5-4-5-14 0-18Z",
  up:"M3 17l6-6 4 4 8-9m-7 0h7v7",
  money:"m7 4 5 7 5-7M6 11h12M6 15h12m-6-4v9",
  next:"m9 6 6 6-6 6", prev:"m15 6-6 6 6 6", down:"m6 9 6 6 6-6",
  alert:"M12 8v5m0 4h.01M10 4a2.35 2.35 0 0 1 4 0l8 14q1 3-2 3H4q-3 0-2-3z",
  search:"M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5",
  close:"M5 5l14 14M19 5 5 19",menu:"M3 6h18M3 12h18M3 18h18",
  compare:"M3 7h18l-4-4M21 17H3l4 4",
  pie:"M10 3a9 9 0 1 0 11 11H10ZM14 2v8h8a9 9 0 0 0-8-8Z",
};
export type GlyphName = keyof typeof paths;
export default function Glyph({name,size=18}:{name:GlyphName;size?:number}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
export function Emblem(){
  return <svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <rect width="36" height="36" rx="10" fill="#116c58"/>
    <path d="M7 20L18 9h11L18 20Z" fill="#88edbf"/><path d="M7 27l6-6h6l10-10v8l-8 8Z" fill="white"/>
  </svg>;
}
