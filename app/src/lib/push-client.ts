import { api } from "@/lib/api/client";

// Notificacoes no aparelho, lado do navegador (spec 0006). A inscricao fica neste aparelho e vale para a conta que a ativou:
// guardamos o id dela para nunca inscrever sozinho outra pessoa que entre no mesmo aparelho. Sair da conta desliga.

const OWNER_KEY = "nexo-push-user";
export const PUSH_EVENT = "nexo-push";

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function readOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

function writeOwner(value: string | null) {
  try {
    if (value) localStorage.setItem(OWNER_KEY, value);
    else localStorage.removeItem(OWNER_KEY);
  } catch {
    // Sem armazenamento: o aparelho continua inscrito; so nao ha a reinscricao automatica.
  }
}

async function worker(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

async function existing(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return registration ? registration.pushManager.getSubscription() : null;
}

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const raw = atob((base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function send(subscription: PushSubscription) {
  const json = subscription.toJSON();
  await api.subscribePush({ endpoint: subscription.endpoint, keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" } });
}

export async function isPushOn(userId: string): Promise<boolean> {
  return readOwner() === userId && (await existing()) !== null;
}

export async function enablePush(publicKey: string, userId: string): Promise<"on" | "denied"> {
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  const registration = await worker();
  const subscription = (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  try {
    await send(subscription);
  } catch (error) {
    await subscription.unsubscribe().catch(() => undefined);
    throw error;
  }
  writeOwner(userId);
  window.dispatchEvent(new Event(PUSH_EVENT));
  return "on";
}

export async function disablePush(): Promise<void> {
  const subscription = await existing();
  if (subscription) {
    await api.unsubscribePush(subscription.endpoint).catch(() => undefined);
    await subscription.unsubscribe();
  }
  writeOwner(null);
  window.dispatchEvent(new Event(PUSH_EVENT));
}

/** A sessao pode ter sido trocada (ex.: troca de senha): a mesma pessoa, no mesmo aparelho, volta a ficar inscrita. */
export async function resyncPush(userId: string): Promise<void> {
  if (!pushSupported() || Notification.permission !== "granted" || readOwner() !== userId) return;
  const subscription = await existing();
  if (subscription) await send(subscription);
}
