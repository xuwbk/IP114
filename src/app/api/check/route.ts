import { isIP } from "node:net";
import { simplifyJson } from "@/lib/chinese";

const SOURCE_API = "https://www.ip114.eu.org/api/check";
const HOSTNAME_PATTERN =
  /^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?)(?:\.(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?))*\.?$/u;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("ip")?.trim();

  if (!query || query.length > 253 || (isIP(query) === 0 && !HOSTNAME_PATTERN.test(query))) {
    return Response.json({ error: "请输入有效的 IP 地址或域名。" }, { status: 400 });
  }

  try {
    const upstream = await fetch(`${SOURCE_API}?ip=${encodeURIComponent(query)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const payload: unknown = await upstream.json();
    if (!upstream.ok) {
      return Response.json(simplifyJson(payload), {
        status: upstream.status,
        headers: { "Cache-Control": "no-store" },
      });
    }

    if (
      typeof payload !== "object" ||
      payload === null ||
      !("ip" in payload) ||
      typeof payload.ip !== "string" ||
      !("score" in payload) ||
      typeof payload.score !== "number" ||
      !("reasons" in payload) ||
      !Array.isArray(payload.reasons)
    ) {
      console.error("IP114 check upstream returned an unexpected response shape");
      return Response.json({ error: "IP 查询服务返回了无法识别的数据。" }, { status: 502 });
    }

    return Response.json(simplifyJson(payload), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("IP114 check upstream request failed", error);
    return Response.json(
      { error: "IP 查询服务暂时不可用，请稍后重试。" },
      { status: 502 },
    );
  }
}
