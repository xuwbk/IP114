import { isIP } from "node:net";
import { simplifyJson } from "@/lib/chinese";

const SOURCE_API = "https://www.ip114.eu.org/api/ping";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ip = searchParams.get("ip");
  const id = searchParams.get("id");

  if ((!ip && !id) || (ip && id)) {
    return Response.json({ error: "请提供 IP 地址或测试任务编号。" }, { status: 400 });
  }
  if (ip && isIP(ip) === 0) {
    return Response.json({ error: "目标 IP 地址格式不正确。" }, { status: 400 });
  }
  if (id && !/^[\w-]{1,80}$/.test(id)) {
    return Response.json({ error: "测试任务编号格式不正确。" }, { status: 400 });
  }

  const upstreamUrl = ip
    ? `${SOURCE_API}?ip=${encodeURIComponent(ip)}`
    : `${SOURCE_API}?id=${encodeURIComponent(id || "")}`;

  try {
    const upstream = await fetch(upstreamUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const payload: unknown = await upstream.json();
    return Response.json(simplifyJson(payload), {
      status: upstream.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Regional Ping upstream request failed", error);
    return Response.json(
      { error: "大陆节点 Ping 服务暂时不可用，请稍后重试。" },
      { status: 502 },
    );
  }
}
