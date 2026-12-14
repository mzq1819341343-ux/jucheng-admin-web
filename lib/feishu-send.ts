/**
 * 飞书发送。默认不发。只有同时满足下面几项才真正发：
 * 发送开关打开、确认口令是 send、并且群编号和地址都已明确指定且一致。
 * 缺任何一项就返回没发送的原因，不发起网络请求。
 */

export const NOT_SENT_REASON = "没有发送。发送保持关闭，还没有指定要发到的群。";

const FEISHU_TOKEN_URL = "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal";

export type SendPermission =
  | { allowed: false; reason: string }
  | { allowed: true; chatId: string; webhook: string };

export function sendPermission(env: NodeJS.ProcessEnv = process.env): SendPermission {
  if (env.FEISHU_SEND_ENABLED !== "1") return { allowed: false, reason: NOT_SENT_REASON };
  const chatId = (env.FEISHU_ALLOWED_CHAT_ID ?? "").trim();
  const webhook = (env.FEISHU_WEBHOOK_URL ?? "").trim();
  if (!chatId || !webhook) return { allowed: false, reason: "没有发送。还没有指定可以发到的群。" };
  if (env.FEISHU_SEND_CONFIRM !== "send") return { allowed: false, reason: "没有发送。发送确认没有打开。" };
  return { allowed: true, chatId, webhook };
}

export function bindAvailability(env: NodeJS.ProcessEnv = process.env): { ready: false; reason: string } | { ready: true } {
  const id = (env.FEISHU_APP_ID ?? "").trim();
  const secret = (env.FEISHU_APP_SECRET ?? "").trim();
  if (!id || !secret) {
    return { ready: false, reason: "还没有飞书应用配置，绑定没有开始。扫码也不会进群。" };
  }
  return { ready: true };
}

export async function sendFeishuText(
  text: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ sent: false; reason: string } | { sent: true; chatId: string }> {
  const permission = sendPermission(env);
  if (!permission.allowed) return { sent: false, reason: permission.reason };
  const response = await fetch(permission.webhook, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      msg_type: "text",
      content: { text: text.slice(0, 4000) },
    }),
  });
  if (!response.ok) return { sent: false, reason: `没有发送。飞书没有收下，状态 ${response.status}。` };
  return { sent: true, chatId: permission.chatId };
}

export async function probeFeishuApp(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ ok: false; reason: string } | { ok: true; detail: string }> {
  const gate = bindAvailability(env);
  if (!gate.ready) return { ok: false, reason: gate.reason };
  try {
    const response = await fetch(FEISHU_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        app_id: env.FEISHU_APP_ID,
        app_secret: env.FEISHU_APP_SECRET,
      }),
    });
    const body = await response.json().catch(() => null) as { code?: number; msg?: string } | null;
    if (!response.ok || body?.code !== 0) {
      return { ok: false, reason: "飞书应用没有连通，绑定没有完成，群也没有绑上。" };
    }
    return { ok: true, detail: "飞书应用已连通。还没有指定群，所以还不能算绑上，也不会发消息。" };
  } catch {
    return { ok: false, reason: "飞书应用没有连通，绑定没有完成。" };
  }
}
