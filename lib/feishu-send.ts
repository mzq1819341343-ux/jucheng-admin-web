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

export function missingFeishuPieces(env: NodeJS.ProcessEnv = process.env): string[] {
  const missing: string[] = [];
  if (!(env.FEISHU_APP_ID ?? "").trim()) missing.push("飞书应用编号");
  if (!(env.FEISHU_APP_SECRET ?? "").trim()) missing.push("飞书应用密钥");
  return missing;
}

export function bindAvailability(env: NodeJS.ProcessEnv = process.env): { ready: false; reason: string } | { ready: true } {
  const missing = missingFeishuPieces(env);
  if (missing.length > 0) {
    return { ready: false, reason: `还不能扫码绑定。缺${missing.join("、")}。没有这些就出不了码，也等不到扫码结果，群不会绑上。` };
  }
  return { ready: true };
}

export interface FeishuChat {
  id: string;
  name: string;
}

export async function listBotChats(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ ok: false; reason: string } | { ok: true; chats: FeishuChat[]; appId: string }> {
  const gate = bindAvailability(env);
  if (!gate.ready) return { ok: false, reason: gate.reason };
  const token = await tenantToken(env);
  if (!token) return { ok: false, reason: "飞书应用没有连通，出不了码，群也没绑上。" };
  try {
    const response = await fetch("https://open.feishu.cn/open-apis/im/v1/chats?page_size=20", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await response.json().catch(() => null) as { code?: number; data?: { items?: { chat_id?: string; name?: string }[] } } | null;
    if (!response.ok || body?.code !== 0) return { ok: false, reason: "飞书群列表没有读到，绑定还没完成，也不会发消息。" };
    const chats = (body.data?.items ?? []).flatMap((item) => {
      const id = item.chat_id?.trim() ?? "";
      const name = item.name?.trim() ?? "";
      return id && name ? [{ id, name }] : [];
    });
    return { ok: true, chats, appId: (env.FEISHU_APP_ID ?? "").trim() };
  } catch {
    return { ok: false, reason: "飞书群列表没有读到，绑定还没完成。" };
  }
}

async function tenantToken(env: NodeJS.ProcessEnv): Promise<string | null> {
  try {
    const response = await fetch(FEISHU_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ app_id: env.FEISHU_APP_ID, app_secret: env.FEISHU_APP_SECRET }),
    });
    const body = await response.json().catch(() => null) as { code?: number; tenant_access_token?: string } | null;
    if (!response.ok || body?.code !== 0 || !body.tenant_access_token) return null;
    return body.tenant_access_token;
  } catch {
    return null;
  }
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

export async function describeBind(env: NodeJS.ProcessEnv = process.env): Promise<{
  configured: boolean;
  bound: boolean;
  bindReason: string;
  qr: string | null;
  groupName: string;
}> {
  const gate = bindAvailability(env);
  if (!gate.ready) return { configured: false, bound: false, bindReason: gate.reason, qr: null, groupName: "" };
  const listed = await listBotChats(env);
  if (!listed.ok) return { configured: true, bound: false, bindReason: listed.reason, qr: null, groupName: "" };
  const chat = listed.chats[0];
  if (chat) {
    return {
      configured: true,
      bound: true,
      bindReason: `已记下群「${chat.name}」。还不会往群里发消息。`,
      qr: null,
      groupName: chat.name,
    };
  }
  let qr: string | null = null;
  try {
    const { qrSvg } = await import("./qr-matrix");
    qr = qrSvg(`https://applink.feishu.cn/client/bot/open?appId=${listed.appId}`);
  } catch {
    qr = null;
  }
  return {
    configured: true,
    bound: false,
    bindReason: qr
      ? "用飞书扫这个码，把机器人加进要收通报的群。加完后这里会记下群名。现在还不会发消息。"
      : "飞书加群地址太长，这里画不下码。把机器人加进群之后，这里会记下群名。现在还不会发消息。",
    qr,
    groupName: "",
  };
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
