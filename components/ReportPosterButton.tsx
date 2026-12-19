"use client";

import { useState } from "react";
import type { PosterLine } from "@/lib/briefing";

const FONT = '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

export default function ReportPosterButton({ month, lines }: { month: string; lines: PosterLine[] }) {
  const [url, setUrl] = useState<string | null>(null);

  function draw() {
    const width = 750;
    const pad = 36;
    const rowH = 44;
    const head = 88;
    const height = head + lines.length * rowH + 28;
    const canvas = document.createElement("canvas");
    const scale = 2;
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#0f2c59";
    ctx.fillRect(0, 0, width, head);
    ctx.fillStyle = "#e8f0fa";
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText("爱回收报表", pad, 40);
    ctx.font = `400 14px ${FONT}`;
    ctx.fillText(month, pad, 68);
    lines.forEach((line, index) => {
      const y = head + index * rowH;
      ctx.fillStyle = index % 2 === 0 ? "#f4f7fb" : "#ffffff";
      ctx.fillRect(0, y, width, rowH);
      ctx.fillStyle = "#5a6b82";
      ctx.font = `400 14px ${FONT}`;
      ctx.textAlign = "left";
      ctx.fillText(line.label, pad, y + 28);
      ctx.fillStyle = line.value === "暂无" ? "#6a7b94" : "#142033";
      ctx.font = `600 16px ${FONT}`;
      ctx.textAlign = "right";
      ctx.fillText(line.value, width - pad, y + 28);
    });
    setUrl(canvas.toDataURL("image/png"));
  }

  return (
    <div className="report-poster">
      <button type="button" className="btn" onClick={draw}>生成长图</button>
      {url ? (
        <>
          <a className="btn btn-ghost" href={url} download={`爱回收报表-${month}.png`}>保存图片</a>
          <img src={url} alt={`${month} 报表长图`} />
        </>
      ) : null}
    </div>
  );
}
