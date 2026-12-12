import { Suspense } from "react";
import { cookies } from "next/headers";
import Nav, { ConsoleDemoBar } from "@/components/Nav";
import {
  ConsoleSessionProvider,
  PublishConsoleSession,
  PublishConsoleNavChrome,
} from "@/components/ConsoleSession";
import { getCurrentUser, getMyBusinesses } from "@/lib/data";
import type { DemoBiz } from "@/components/DemoBizSwitcher";

/**
 * 登录后的壳：左侧栏客户端常驻，内容在右侧；身份在 Suspense 里后台刷新。
 * 软导航不再因重取 getCurrentUser 把侧栏拆成骨架（壳 warm 目标 ≤150ms）。
 */
const NAV_DRAWER_SCRIPT = `(function(){function box(){return document.getElementById("nav-toggle");}function shut(){var input=box();if(!input||!input.checked)return;input.checked=false;input.dispatchEvent(new Event("change",{bubbles:true}));}document.addEventListener("keydown",function(event){if(event.key==="Escape")shut();});document.addEventListener("click",function(event){var target=event.target;if(!target||!target.closest)return;if(target.closest("#console-nav a"))shut();});})();`;

export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <ConsoleSessionProvider>
      <script dangerouslySetInnerHTML={{ __html: NAV_DRAWER_SCRIPT }} />
      <div className="app-shell">
        <Nav />
        <div className="app-main">
          <ConsoleDemoBar />
          <Suspense fallback={null}>
            <ConsoleNavPublisher />
          </Suspense>
          {children}
        </div>
      </div>
    </ConsoleSessionProvider>
  );
}

async function ConsoleNavPublisher() {
  const user = await getCurrentUser();
  let demoBiz: DemoBiz = "all";
  if (user.demo) {
    const v = (await cookies()).get("demo_biz")?.value;
    if (v === "aihuishou" || v === "none") demoBiz = v;
  }
  const { grantedIds } = await getMyBusinesses(user);
  return (
    <>
      <PublishConsoleSession session={{ role: user.role, demo: user.demo }} />
      <PublishConsoleNavChrome
        chrome={{
          role: user.role,
          demo: user.demo,
          email: user.email,
          grantedIds,
          demoBiz,
        }}
      />
    </>
  );
}
