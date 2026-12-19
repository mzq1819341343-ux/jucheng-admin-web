"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export default function StatusReload() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button className="btn btn-ghost" type="button" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 10a8 8 0 1 0-.8 6M20 4v6h-6"/>
      </svg>
      {pending ? "刷新中…" : "刷新状态"}
    </button>
  );
}
