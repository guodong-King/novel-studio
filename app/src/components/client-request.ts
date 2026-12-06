export class RequestError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export async function requestJson(url: string, body?: object) {
  let response: Response;
  try {
    response = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body) } : { cache: "no-store" });
  } catch { throw new Error("连不上工作室，请确认启动窗口还开着，再试一次。"); }
  const data = await response.json().catch(() => { throw new Error("暂时读不到工作室的回应，请稍后重试。"); });
  if (!response.ok) throw new RequestError(data.message ?? "操作未完成，请重试。", response.status);
  if(data?.syncOffer)window.dispatchEvent(new CustomEvent("novel-reveal",{detail:data.syncOffer}));
  return data;
}
