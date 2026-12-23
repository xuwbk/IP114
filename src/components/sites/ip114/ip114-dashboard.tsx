"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";

type IpInfo = {
  ip: string;
  score: number;
  level: string;
  type: string;
  reasons: string[];
  company?: string;
  provider?: string;
  asn?: string;
  asn_name?: string;
  hostname?: string;
  ptr?: string;
  country?: string;
  country_code?: string;
  region?: string;
  city?: string;
  timezone?: string;
  dnsbl?: Array<{ name: string; listed: boolean }>;
  tor?: boolean;
  rdap?: { [key: string]: unknown } | null;
  native?: { verdict?: string; basis?: string } | null;
  flags?: {
    hosting?: boolean;
    proxy?: boolean;
    mobile?: boolean;
    bogon?: boolean;
    hosting_asn_list?: boolean;
    tor?: boolean;
    blacklisted?: number;
  };
};

type HistoryEntry = {
  query: string;
  ip: string;
  score: number;
  country: string;
  city: string;
};

type RegionalProbe = {
  city: string;
  lat: number;
  lon: number;
  network?: string;
  asn?: number;
  avg?: number | null;
  loss?: number | null;
  status?: string;
};

type RegionalPingResponse = {
  id?: string;
  target?: string;
  status?: string;
  probes?: RegionalProbe[];
  error?: string;
};

type SourceResult = {
  ip: string | null;
  location?: string;
  asn?: string;
  provider?: string;
  status: "loading" | "ready" | "failed";
};

type ToolKey = "webrtc" | "dual" | "dnsLeak" | "speed" | "connectivity" | "ping" | "dns" | "subnet";

const HISTORY_KEY = "ip114-history";
const THEME_KEY = "ip114-theme";
const pendingLookups = new Map<string, Promise<IpInfo>>();
const SOURCE_NAMES = [
  { name: "ident.me IPv4", type: "IPv4", url: "https://v4.ident.me/", format: "text" },
  { name: "ident.me IPv6", type: "IPv6", url: "https://v6.ident.me/", format: "text" },
  { name: "MyExternalIP IPv4", type: "IPv4", url: "https://myexternalip.com/raw", format: "text" },
  {
    name: "Cloudflare IPv6",
    type: "IPv6",
    url: "https://ipv6-check-perf.radar.cloudflare.com/api/info",
    format: "cloudflare",
  },
  { name: "icanhazip IPv4", type: "IPv4", url: "https://ipv4.icanhazip.com/", format: "text" },
  { name: "ipify IPv6/4", type: "IPv4/6", url: "https://api64.ipify.org?format=json", format: "json" },
] as const;

const TOOL_DESCRIPTIONS: Record<ToolKey, string> = {
  webrtc: "检测浏览器 WebRTC 暴露的 IP，挂代理时可看真实 IP 是否泄漏。",
  dual: "分别经 IPv4 / IPv6 端点检测您当前的出口地址，判断双栈支持情况。",
  dnsLeak: "触发唯一子域名解析，查看实际为您解析的 DNS 服务器。挂代理/VPN 时若出现本地运营商 DNS，即为泄漏。（使用 bash.ws 公共检测服务）",
  speed: "经 Cloudflare 测速节点测下载 / 上传速度与延迟，会消耗约 30MB 流量。",
  connectivity: "浏览器侧逐个请求常用网站并计时，反映您当前网络（或代理规则）的实际可达情况。",
  ping: "对目标域名连续请求 5 次计时（浏览器 HTTPS 延迟，非 ICMP Ping）。大陆探针 Ping 见上方地图。",
  dns: "经 Cloudflare DoH 查询域名的 A / AAAA / MX / TXT / NS 记录。",
  subnet: "计算 IPv4 或 IPv6 CIDR 的网络地址与可用范围。",
};

const SOURCE_LINKS = [
  "https://ident.me/",
  "https://ident.me/",
  "https://myexternalip.com/",
  "https://radar.cloudflare.com/",
  "https://icanhazip.com/",
  "https://www.ipify.org/",
];

const NETWORK_TARGETS = [
  { name: "Google", url: "https://www.google.com/generate_204" },
  { name: "Cloudflare", url: "https://www.cloudflare.com/cdn-cgi/trace" },
  { name: "Wikipedia", url: "https://www.wikipedia.org/favicon.ico" },
  { name: "百度", url: "https://www.baidu.com/favicon.ico" },
];

function providerType(info: IpInfo) {
  return info.type || "未知";
}

function scoreInfo(info: IpInfo) {
  return info.score;
}

function scoreLevel(info: IpInfo) {
  return info.level;
}

function probeColor(probe: RegionalProbe) {
  if (probe.avg == null || (probe.loss ?? 0) >= 100) return "#64748b";
  if (probe.avg < 80) return "#22c55e";
  if (probe.avg < 180) return "#f97316";
  return "#f43f5e";
}

function probePoint(probe: RegionalProbe, index: number, probes: RegionalProbe[]) {
  const sameCityIndex = probes.slice(0, index).filter((entry) => entry.city === probe.city).length;
  const sameCityCount = probes.filter((entry) => entry.city === probe.city).length;
  const offset = (sameCityIndex - (sameCityCount - 1) / 2) * 10;
  return {
    x: ((probe.lon - 72) / (136 - 72)) * 620 + offset,
    y: ((55 - probe.lat) / (55 - 17)) * 420 + offset,
  };
}

function infoProvider(info: IpInfo) {
  return info.provider || info.company || "未知";
}

async function fetchWithTimeout(url: string, init?: RequestInit, timeout = 10000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
  } finally {
    window.clearTimeout(timer);
  }
}

async function responseJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    if (typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string") {
      throw new Error(payload.error);
    }
    throw new Error(`服务回应错误（${response.status}）`);
  }
  return (await response.json()) as T;
}

function validIp(value: string) {
  const input = value.trim();
  const ipv4 = input.split(".");
  if (
    ipv4.length === 4 &&
    ipv4.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255)
  ) {
    return input;
  }
  if (input.includes(":") && /^[0-9a-f:]+$/i.test(input)) return input;
  return null;
}

async function resolveIp(input: string): Promise<IpInfo> {
  let query = input.trim();
  if (!query) {
    const response = await fetchWithTimeout("https://api.ipify.org?format=json");
    const data = await responseJson<{ ip: string }>(response);
    query = data.ip;
  }
  const pending = pendingLookups.get(query);
  if (pending) return pending;

  const request = (async () => {
    const response = await fetchWithTimeout(`/api/check?ip=${encodeURIComponent(query)}`);
    return responseJson<IpInfo>(response);
  })();
  pendingLookups.set(query, request);
  try {
    return await request;
  } finally {
    if (pendingLookups.get(query) === request) pendingLookups.delete(query);
  }
}

function toIpv4Number(value: string) {
  const parts = value.split(".");
  if (
    parts.length !== 4 ||
    parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)
  ) {
    throw new Error("IPv4 地址格式不正确。");
  }
  return parts.reduce((number, part) => (number << BigInt(8)) | BigInt(part), BigInt(0));
}

function fromIpv4Number(value: bigint) {
  return [24, 16, 8, 0].map((shift) => Number((value >> BigInt(shift)) & BigInt(255))).join(".");
}

function toIpv6Number(value: string) {
  let input = value.toLowerCase().split("%")[0];
  if (input.includes(".")) {
    const lastColon = input.lastIndexOf(":");
    const ipv4 = toIpv4Number(input.slice(lastColon + 1));
    input = `${input.slice(0, lastColon)}:${((ipv4 >> BigInt(16)) & BigInt(65535)).toString(16)}:${(ipv4 & BigInt(65535)).toString(16)}`;
  }
  const halves = input.split("::");
  if (halves.length > 2) throw new Error("IPv6 地址格式不正确。");
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) {
    throw new Error("IPv6 地址格式不正确。");
  }
  const groups = [...left, ...Array(missing).fill("0"), ...right];
  if (groups.length !== 8 || groups.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) {
    throw new Error("IPv6 地址格式不正确。");
  }
  return groups.reduce((number, part) => (number << BigInt(16)) | BigInt(`0x${part}`), BigInt(0));
}

function fromIpv6Number(value: bigint) {
  const groups = Array.from({ length: 8 }, (_, index) =>
    Number((value >> BigInt((7 - index) * 16)) & BigInt(65535)).toString(16),
  );
  let bestStart = -1;
  let bestLength = 1;
  for (let index = 0; index < groups.length; ) {
    if (groups[index] !== "0") {
      index += 1;
      continue;
    }
    let end = index;
    while (end < groups.length && groups[end] === "0") end += 1;
    if (end - index > bestLength) {
      bestStart = index;
      bestLength = end - index;
    }
    index = end;
  }
  if (bestStart < 0) return groups.join(":");
  const before = groups.slice(0, bestStart).join(":");
  const after = groups.slice(bestStart + bestLength).join(":");
  return `${before}::${after}`;
}

function calculateSubnet(value: string) {
  const [address, prefixText, ...extra] = value.trim().split("/");
  const prefix = Number(prefixText);
  if (extra.length || prefixText === undefined || prefixText === "" || !Number.isInteger(prefix)) {
    throw new Error("格式不正确，请输入例如 192.168.1.0/24 或 2001:db8::/32。");
  }
  if (address.includes(":")) {
    if (prefix < 0 || prefix > 128) throw new Error("IPv6 前缀长度需介于 0 至 128。");
    const hostBits = 128 - prefix;
    const total = BigInt(1) << BigInt(hostBits);
    const mask = prefix === 0 ? BigInt(0) : ((BigInt(1) << BigInt(128)) - BigInt(1)) ^ (total - BigInt(1));
    const network = toIpv6Number(address) & mask;
    const last = network + total - BigInt(1);
    return [
      `网络地址：${fromIpv6Number(network)}/${prefix}`,
      `最后地址：${fromIpv6Number(last)}`,
      `地址数量：${total.toString()}`,
      `前缀长度：/${prefix}`,
    ].join("\n");
  }
  if (prefix < 0 || prefix > 32) throw new Error("IPv4 前缀长度需介于 0 至 32。");
  const hostBits = 32 - prefix;
  const total = BigInt(1) << BigInt(hostBits);
  const mask = prefix === 0 ? BigInt(0) : ((BigInt(1) << BigInt(32)) - BigInt(1)) ^ (total - BigInt(1));
  const network = toIpv4Number(address) & mask;
  const broadcast = network + total - BigInt(1);
  const hosts = prefix >= 31 ? total : total - BigInt(2);
  const first = prefix >= 31 ? network : network + BigInt(1);
  const last = prefix >= 31 ? broadcast : broadcast - BigInt(1);
  return [
    `网络地址：${fromIpv4Number(network)}/${prefix}`,
    `子网掩码：${fromIpv4Number(mask)}`,
    `广播地址：${fromIpv4Number(broadcast)}`,
    `可用主机：${hosts.toString()}`,
    `主机范围：${fromIpv4Number(first)} – ${fromIpv4Number(last)}`,
  ].join("\n");
}

function normalizeHostname(value: string) {
  const host = value.trim().replace(/^https?:\/\//i, "").split(/[/?#]/)[0].replace(/:\d+$/, "");
  if (!host || !/^[\p{L}\p{N}.-]+$/u.test(host) || host.startsWith(".") || host.endsWith(".")) {
    throw new Error("请输入有效的域名，例如 example.com。");
  }
  return host;
}

function SectionCard({
  id,
  title,
  description,
  children,
  accent,
  className = "",
}: {
  id?: string;
  title: string;
  description?: string;
  children: React.ReactNode;
  accent?: string;
  className?: string;
}) {
  return (
    <section id={id} className={`card section-card ${className}`} style={{ "--accent": accent } as React.CSSProperties}>
      <h3>{title}</h3>
      {description && <p className="sub">{description}</p>}
      {children}
    </section>
  );
}

function ToolCard({
  id,
  title,
  toolKey,
  description,
  accent,
  loading,
  output,
  onRun,
  children,
  buttonLabel = "开始检测",
}: {
  id?: string;
  title: string;
  toolKey: ToolKey;
  description: string;
  accent: string;
  loading: boolean;
  output?: string;
  onRun: (key: ToolKey) => void;
  children?: React.ReactNode;
  buttonLabel?: string;
}) {
  return (
    <section id={id} className="card section-card tool-card" style={{ "--accent": accent } as React.CSSProperties}>
      <h3>{title}</h3>
      <p className="sub">{description}</p>
      {children}
      <button className="btn small" type="button" disabled={loading} onClick={() => onRun(toolKey)}>
        {loading ? "检测中…" : buttonLabel}
      </button>
      <div className="tool-output" role={output ? "status" : undefined}>{output}</div>
    </section>
  );
}

export function Ip114Dashboard() {
  const lookupRequestId = useRef(0);
  const [dark, setDark] = useState(true);
  const [query, setQuery] = useState("");
  const [lookup, setLookup] = useState<IpInfo | null>(null);
  const [localInfo, setLocalInfo] = useState<IpInfo | null>(null);
  const [lookupError, setLookupError] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [batchInput, setBatchInput] = useState("");
  const [batchResults, setBatchResults] = useState<Array<{ query: string; info?: IpInfo; error?: string }>>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchNotice, setBatchNotice] = useState("");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [browserTimezone, setBrowserTimezone] = useState("");
  const [browserLanguage, setBrowserLanguage] = useState("");
  const [sourceResults, setSourceResults] = useState<SourceResult[]>(
    SOURCE_NAMES.map(() => ({ ip: null, status: "loading" })),
  );
  const [toolBusy, setToolBusy] = useState<Partial<Record<ToolKey, boolean>>>({});
  const [toolOutput, setToolOutput] = useState<Partial<Record<ToolKey, string>>>({});
  const [cidr, setCidr] = useState("");
  const [pingHost, setPingHost] = useState("");
  const [dnsHost, setDnsHost] = useState("");
  const [copyFeedback, setCopyFeedback] = useState("");
  const [regionalPingBusy, setRegionalPingBusy] = useState(false);
  const [regionalPingStatus, setRegionalPingStatus] = useState("尚未检测");
  const [regionalProbes, setRegionalProbes] = useState<RegionalProbe[]>([]);

  const loadSource = useCallback(async (index: number) => {
    const source = SOURCE_NAMES[index];
    if (!source) return;
    setSourceResults((previous) =>
      previous.map((entry, currentIndex) =>
        currentIndex === index ? { ip: null, status: "loading" } : entry,
      ),
    );
    try {
      const response = await fetchWithTimeout(source.url);
      if (!response.ok) throw new Error(`来源回应 ${response.status}`);
      let ip: string | null = null;
      if (source.format === "json") {
        const data = (await response.json()) as { ip?: string };
        ip = data.ip ? validIp(data.ip) : null;
      } else if (source.format === "cloudflare") {
        const data = (await response.json()) as { ip_address?: string };
        ip = data.ip_address ? validIp(data.ip_address) : null;
      } else {
        ip = validIp(await response.text());
      }
      if (source.type === "IPv4" && ip?.includes(":")) ip = null;
      if (source.type === "IPv6" && ip && !ip.includes(":")) ip = null;
      let location: string | undefined;
      let asn: string | undefined;
      let provider: string | undefined;
      if (ip) {
        try {
          const info = await resolveIp(ip);
          location = [info.city, info.country_code].filter(Boolean).join(", ");
          asn = info.asn;
          provider = infoProvider(info);
        } catch {
          location = undefined;
        }
      }
      setSourceResults((previous) =>
        previous.map((entry, currentIndex) =>
          currentIndex === index
            ? { ip, location, asn, provider, status: ip ? "ready" : "failed" }
            : entry,
        ),
      );
    } catch {
      setSourceResults((previous) =>
        previous.map((entry, currentIndex) =>
          currentIndex === index ? { ip: null, status: "failed" } : entry,
        ),
      );
    }
  }, []);

  const loadSources = useCallback(
    async () => Promise.all(SOURCE_NAMES.map((_, index) => loadSource(index))),
    [loadSource],
  );

  const performLookup = useCallback(
    async (value: string) => {
      const requestId = ++lookupRequestId.current;
      const cleanQuery = value.trim();
      setLookupBusy(true);
      setLookupError("");
      setCopyFeedback("");
      try {
        const info = await resolveIp(cleanQuery);
        if (requestId !== lookupRequestId.current) return;
        setLookup(info);
        if (!cleanQuery) setLocalInfo(info);
        setQuery(info.ip);
        setRegionalProbes([]);
        setRegionalPingStatus("尚未检测");
        const entry = {
          query: cleanQuery || info.ip,
          ip: info.ip,
          score: scoreInfo(info),
          country: info.country || "未知",
          city: info.city || "",
        };
        setHistory((previous) => {
          const next = [entry, ...previous.filter((item) => item.ip !== entry.ip)].slice(0, 10);
          window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
          return next;
        });
      } catch (error) {
        if (requestId !== lookupRequestId.current) return;
        setLookupError(error instanceof Error ? error.message : "查询失败，请稍后重试。");
        setLookup(null);
      } finally {
        if (requestId === lookupRequestId.current) setLookupBusy(false);
      }
    },
    [],
  );

  useEffect(() => {
    const savedHistory = window.localStorage.getItem(HISTORY_KEY);
    if (savedHistory) {
      try {
        const parsed = JSON.parse(savedHistory) as HistoryEntry[];
        if (Array.isArray(parsed)) setHistory(parsed);
      } catch {
        window.localStorage.removeItem(HISTORY_KEY);
      }
    }
    setDark(window.localStorage.getItem(THEME_KEY) !== "light");
    setBrowserTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    setBrowserLanguage(navigator.language);
    void performLookup("");
    void loadSources();
  }, [loadSources, performLookup]);

  function runTool(key: ToolKey) {
    setToolBusy((previous) => ({ ...previous, [key]: true }));
    setToolOutput((previous) => ({ ...previous, [key]: "" }));
  }

  async function completeTool(key: ToolKey, action: () => Promise<string>) {
    runTool(key);
    try {
      const output = await action();
      setToolOutput((previous) => ({ ...previous, [key]: output }));
    } catch (error) {
      setToolOutput((previous) => ({
        ...previous,
        [key]: `检测失败：${error instanceof Error ? error.message : "请稍后重试。"}`,
      }));
    } finally {
      setToolBusy((previous) => ({ ...previous, [key]: false }));
    }
  }

  function handleLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void performLookup(query);
  }

  async function runBatch() {
    const allEntries = batchInput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const entries = allEntries.slice(0, 10);
    setBatchNotice(allEntries.length > 10 ? "最多查询 10 个项目；已只取前 10 个。" : "");
    if (entries.length === 0) {
      setBatchResults([{ query: "", error: "请输入至少一个 IP 地址或域名。" }]);
      return;
    }
    setBatchBusy(true);
    setBatchResults([]);
    try {
      const results = await Promise.all(
        entries.map(async (item) => {
          try {
            return { query: item, info: await resolveIp(item) };
          } catch (error) {
            return {
              query: item,
              error: error instanceof Error ? error.message : "查询失败。",
            };
          }
        }),
      );
      setBatchResults(results);
    } finally {
      setBatchBusy(false);
    }
  }

  function clearHistory() {
    setHistory([]);
    window.localStorage.removeItem(HISTORY_KEY);
  }

  async function copyReport() {
    if (!navigator.clipboard) {
      setCopyFeedback("此浏览器无法使用剪贴簿。");
      return;
    }
    try {
      await navigator.clipboard.writeText(
        [
          `IP：${lookup?.ip || ""}`,
          `评分：${score} · ${lookup ? scoreLevel(lookup) : ""}`,
          `类型：${lookup ? providerType(lookup) : ""}`,
          `主机商：${lookup ? infoProvider(lookup) : ""}`,
          `公司：${lookup?.company || "未知"}`,
          `ASN：${[lookup?.asn, lookup?.asn_name].filter(Boolean).join(" ") || "未知"}`,
          `位置：${[lookup?.country, lookup?.region, lookup?.city].filter(Boolean).join(" ")}`,
          `反向解析：${lookup?.ptr || lookup?.hostname || "未知"}`,
          `评分原因：${lookup?.reasons.join("；") || "无"}`,
          `DNS 黑名单：${lookup?.dnsbl?.map((item) => `${item.name} ${item.listed ? "已列入" : "未列入"}`).join("；") || "未提供"}`,
        ].join("\n"),
      );
      setCopyFeedback("已复制报告");
    } catch (error) {
      setCopyFeedback(error instanceof Error ? `复制失败：${error.message}` : "复制失败。");
    }
  }

  function toggleTheme() {
    setDark((previous) => {
      window.localStorage.setItem(THEME_KEY, previous ? "light" : "dark");
      return !previous;
    });
  }

  async function startWebRtc() {
    await completeTool("webrtc", async () => {
      if (!("RTCPeerConnection" in window)) throw new Error("浏览器不支持 WebRTC。");
      const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
      const addresses = new Set<string>();
      peer.createDataChannel("ip114");
      const candidates = new Promise<string[]>((resolve) => {
        const timeout = window.setTimeout(() => resolve([...addresses]), 5000);
        peer.onicecandidate = (event) => {
          if (!event.candidate) {
            window.clearTimeout(timeout);
            resolve([...addresses]);
            return;
          }
          const found = event.candidate.candidate.match(
            /(?:\d{1,3}\.){3}\d{1,3}|(?:[0-9a-f]{0,4}:){2,}[0-9a-f]{0,4}/i,
          );
          if (found) addresses.add(found[0]);
        };
      });
      try {
        await peer.setLocalDescription(await peer.createOffer());
        const result = await candidates;
        return result.length
          ? `发现候选 IP：${result.join("、")}`
          : "未检测到暴露 IP（浏览器已屏蔽或不支持）。";
      } finally {
        peer.close();
      }
    });
  }

  async function startDualStack() {
    await completeTool("dual", async () => {
      const getIp = async (url: string) => {
        const response = await fetchWithTimeout(url, undefined, 8000);
        const data = await responseJson<{ ip: string }>(response);
        return data.ip;
      };
      const [v4, v6] = await Promise.allSettled([
        getIp("https://api.ipify.org?format=json"),
        getIp("https://api6.ipify.org?format=json"),
      ]);
      const ipv4 = v4.status === "fulfilled" ? v4.value : null;
      const ipv6 = v6.status === "fulfilled" ? v6.value : null;
      const status = ipv4 && ipv6 ? "IPv4 + IPv6 双栈" : ipv6 ? "纯 IPv6" : ipv4 ? "仅 IPv4" : "未检测到网络出口";
      return [
        `IPv4 出口：${ipv4 || "无 IPv4 出口"}`,
        `IPv6 出口：${ipv6 || "未检测到 IPv6"}`,
        `双栈情况：${status}`,
        `网络类型：${(navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType || "浏览器未提供"}`,
      ].join("\n");
    });
  }

  async function startRegionalPing() {
    if (!lookup) {
      setRegionalPingStatus("请先查询一个 IP 地址。");
      return;
    }
    setRegionalPingBusy(true);
    setRegionalProbes([]);
    setRegionalPingStatus(`正在从大陆节点 Ping ${lookup.ip}，通常需要 10–20 秒…`);
    try {
      const createResponse = await fetchWithTimeout(
        `/api/regional-ping?ip=${encodeURIComponent(lookup.ip)}`,
        undefined,
        20000,
      );
      const created = await responseJson<RegionalPingResponse>(createResponse);
      if (!created.id) throw new Error(created.error || "无法创建测试任务。");

      for (let attempt = 0; attempt < 20; attempt += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 2500));
        setRegionalPingStatus(`正在收集测点结果…（${attempt + 1}/20）`);
        const response = await fetchWithTimeout(
          `/api/regional-ping?id=${encodeURIComponent(created.id)}`,
          undefined,
          20000,
        );
        const result = await responseJson<RegionalPingResponse>(response);
        if (!Array.isArray(result.probes)) throw new Error(result.error || "测点结果格式不正确。");
        setRegionalProbes(result.probes);

        if (result.status === "finished") {
          const reachable = result.probes.filter(
            (probe) => probe.avg != null && (probe.loss ?? 0) < 100,
          );
          const average = reachable.length
            ? Math.round(reachable.reduce((total, probe) => total + (probe.avg || 0), 0) / reachable.length)
            : null;
          const loss = result.probes.length
            ? Math.round(
                result.probes.reduce((total, probe) => total + (probe.loss || 0), 0) /
                  result.probes.length,
              )
            : 0;
          setRegionalPingStatus(
            `目标 ${result.target || lookup.ip} · 测点 ${result.probes.length} 个 · 可达 ${reachable.length} 个 · 平均延迟 ${average === null ? "—" : `${average} ms`} · 平均丢包 ${loss}%`,
          );
          return;
        }
      }
      setRegionalPingStatus("测点回应超时，请稍后重试。");
    } catch (error) {
      setRegionalPingStatus(
        `检测失败：${error instanceof Error ? error.message : "请稍后重试。"}`,
      );
    } finally {
      setRegionalPingBusy(false);
    }
  }

  async function startDnsLeak() {
    await completeTool("dnsLeak", async () => {
      const idResponse = await fetchWithTimeout("https://bash.ws/id");
      const id = (await idResponse.text()).trim();
      if (!idResponse.ok || !/^[\w-]+$/.test(id)) throw new Error("无法创建 DNS 测试工作阶段。");
      await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          new Promise<void>((resolve) => {
            let timer = 0;
            const finish = () => {
              window.clearTimeout(timer);
              resolve();
            };
            const image = new window.Image();
            image.onload = finish;
            image.onerror = finish;
            timer = window.setTimeout(finish, 4000);
            image.src = `https://${index + 1}.${id}.bash.ws/favicon.ico?${Date.now()}`;
          }),
        ),
      );
      await new Promise<void>((resolve) => window.setTimeout(resolve, 1500));
      const testResponse = await fetchWithTimeout(
        `https://bash.ws/dnsleak/test/${encodeURIComponent(id)}?json`,
        undefined,
        20000,
      );
      const payload = (await testResponse.json()) as Array<{
        type?: string;
        ip?: string;
        country_name?: string;
        asn?: string;
        provider?: string;
      }>;
      if (!testResponse.ok || !Array.isArray(payload)) throw new Error("DNS 测试服务回应格式不正确。");
      const servers = payload.filter((item) => item.type === "dns" && item.ip);
      if (servers.length === 0) return "暂未收到 DNS 解析器信息，请稍后重试。";
      const externalIp = payload.find((item) => item.type === "ip");
      return [
        externalIp
          ? `您的出口 IP：${externalIp.ip}${externalIp.country_name ? `（${externalIp.country_name}）` : ""}`
          : "",
        ...servers.map((server, index) =>
          [
            `解析器 ${index + 1}：${server.ip}`,
            [server.provider, server.asn && `AS${server.asn}`, server.country_name].filter(Boolean).join(" · "),
          ]
            .filter(Boolean)
            .join("\n"),
        ),
        "代理/VPN 环境下，若解析器属于本地运营商，可能存在 DNS 泄漏。",
      ]
        .filter(Boolean)
        .join("\n\n");
    });
  }

  async function startSpeedTest() {
    await completeTool("speed", async () => {
      const samples: number[] = [];
      for (let index = 0; index < 3; index += 1) {
        const start = performance.now();
        await fetchWithTimeout("https://speed.cloudflare.com/__down?bytes=0");
        samples.push(performance.now() - start);
      }
      samples.sort((left, right) => left - right);
      const latency = Math.round(samples[1]);
      const downloadBytes = 25_000_000;
      const downloadStarted = performance.now();
      const downloadResponse = await fetchWithTimeout(
        `https://speed.cloudflare.com/__down?bytes=${downloadBytes}`,
        undefined,
        60000,
      );
      if (!downloadResponse.ok) throw new Error(`下载测试回应 ${downloadResponse.status}`);
      const downloaded = await downloadResponse.arrayBuffer();
      const downloadSeconds = (performance.now() - downloadStarted) / 1000;
      const downloadMbps = ((downloaded.byteLength * 8) / downloadSeconds / 1_000_000).toFixed(1);
      const uploadBytes = 5_000_000;
      const uploadStarted = performance.now();
      const uploadResponse = await fetchWithTimeout(
        "https://speed.cloudflare.com/__up",
        { method: "POST", body: new Blob([new Uint8Array(uploadBytes)]) },
        60000,
      );
      if (!uploadResponse.ok) throw new Error(`上传测试回应 ${uploadResponse.status}`);
      const uploadSeconds = (performance.now() - uploadStarted) / 1000;
      const uploadMbps = ((uploadBytes * 8) / uploadSeconds / 1_000_000).toFixed(1);
      return `延迟：${latency} ms\n下载：${downloadMbps} Mbps\n上传：${uploadMbps} Mbps`;
    });
  }

  async function startConnectivity() {
    await completeTool("connectivity", async () => {
      const results = await Promise.all(
        NETWORK_TARGETS.map(async (target) => {
          const start = performance.now();
          try {
            await fetchWithTimeout(
              `${target.url}${target.url.includes("?") ? "&" : "?"}ip114=${Date.now()}`,
              { mode: "no-cors" },
              10000,
            );
            return `${target.name}：可连通 · ${Math.round(performance.now() - start)} ms`;
          } catch {
            return `${target.name}：无法连通`;
          }
        }),
      );
      return results.join("\n");
    });
  }

  async function startPing() {
    await completeTool("ping", async () => {
      const host = normalizeHostname(pingHost);
      const samples: Array<number | null> = [];
      for (let index = 0; index < 5; index += 1) {
        const started = performance.now();
        try {
          await fetchWithTimeout(`https://${host}/favicon.ico?ip114=${Date.now()}-${index}`, { mode: "no-cors" }, 5000);
          samples.push(Math.round(performance.now() - started));
        } catch {
          samples.push(null);
        }
      }
      const received = samples.filter((sample): sample is number => sample !== null);
      const lines = samples.map((sample, index) => `${index + 1}. ${sample === null ? "超时" : `${sample} ms`}`);
      if (received.length) {
        const average = Math.round(received.reduce((total, sample) => total + sample, 0) / received.length);
        lines.push(`平均：${average} ms（浏览器 HTTPS 请求）`);
      } else {
        lines.push("未收到响应；目标可能屏蔽浏览器请求。");
      }
      return lines.join("\n");
    });
  }

  async function startDnsLookup() {
    await completeTool("dns", async () => {
      const host = normalizeHostname(dnsHost);
      const types = [
        { name: "A", code: "A" },
        { name: "AAAA", code: "AAAA" },
        { name: "MX", code: "MX" },
        { name: "TXT", code: "TXT" },
        { name: "NS", code: "NS" },
      ];
      const results = await Promise.all(
        types.map(async ({ name, code }) => {
          const response = await fetchWithTimeout(
            `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${code}`,
            { headers: { accept: "application/dns-json" } },
          );
          const data = await responseJson<{ Answer?: Array<{ data: string }>; Status?: number }>(response);
          return `${name} 记录：${data.Answer?.map((answer) => answer.data).join(", ") || "无"}`;
        }),
      );
      return results.join("\n");
    });
  }

  const activeAddress = lookup?.ip;
  const score = lookup ? scoreInfo(lookup) : 0;
  const providerTypeLabel = lookup ? providerType(lookup) : "";

  return (
    <main className={`ip114-page${dark ? "" : " theme-light"}`}>
      <div className="wrap">
        <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label="切换深色或浅色模式">
          {dark ? "☀️" : "🌙"}
        </button>
        <header className="site-header">
          <Image className="logo" src="/sites/ip114/logo.png" alt="IP114" width={52} height={52} priority />
          <div>
            <h1>IP114查询</h1>
            <p>IP 纯净度查询 · 主机商识别</p>
            <p>从六个来源，看清您的 IP</p>
          </div>
        </header>

        <section className="hero">
          <h2>这个 IP，纯净吗？</h2>
          <p>输入 IP 地址或域名，查纯净度评分、所属主机商、ASN 与归属地</p>
          <form className="search" onSubmit={handleLookup}>
            <input
              aria-label="IP 地址或域名"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="例如 8.8.8.8 或 example.com"
            />
            <button type="submit" disabled={lookupBusy}>
              {lookupBusy ? "查询中…" : "查询"}
            </button>
          </form>
          <div className="quick">
            试试：
            <button type="button" onClick={() => void performLookup("")}>我的 IP</button>
            {["8.8.8.8", "1.1.1.1", "114.114.114.114"].map((ip) => (
              <button type="button" key={ip} onClick={() => void performLookup(ip)}>{ip}</button>
            ))}
          </div>
          {lookupError && <p className="error-banner" role="alert">{lookupError}</p>}
        </section>

        {lookup && (
          <section className="result-grid" aria-live="polite">
            <div className="card scorecard">
              <svg className="score-ring" viewBox="0 0 120 120" aria-label={`纯净度 ${score} 分`}>
                <defs>
                  <linearGradient id="score-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#5b8cff" />
                    <stop offset="100%" stopColor="#14b8a6" />
                  </linearGradient>
                </defs>
                <circle className="ring-track" cx="60" cy="60" r="52" />
                <circle
                  className="ring-progress"
                  cx="60"
                  cy="60"
                  r="52"
                  strokeDasharray={2 * Math.PI * 52}
                  strokeDashoffset={2 * Math.PI * 52 * (1 - score / 100)}
                />
              </svg>
              <div className="score-num">{score}</div>
              <div className="level">{scoreLevel(lookup)} · {providerTypeLabel}</div>
              <p className="ipaddr">{lookup.ip}（{lookup.hostname || lookup.ptr || "未提供反向域名"}）</p>
              <ul className="reasons">
                {lookup.reasons.map((reason) => <li key={reason}>{reason}</li>)}
              </ul>
            </div>
            <div className="card info-card">
              <h3>详细信息</h3>
              {[
                ["主机商", infoProvider(lookup)],
                ["公司 / ISP", lookup.company || "未知"],
                ["ASN", [lookup.asn, lookup.asn_name].filter(Boolean).join(" ") || "未知"],
                ["IP 类型", providerTypeLabel],
                ["国家 / 地区", lookup.country || "未知"],
                ["州 / 省", lookup.region || "—"],
                ["城市", lookup.city || "—"],
                ["时区", lookup.timezone || "—"],
                ["反向域名", lookup.hostname || lookup.ptr || "—"],
              ].map(([label, value]) => (
                <div className="row" key={label}><span className="k">{label}</span><span className="v">{value}</span></div>
              ))}
              <div className="tags">
                <span className={`tag ${lookup.flags?.hosting ? "on" : "good"}`}>
                  {lookup.flags?.hosting ? "⚠ 机房 IP" : "✓ 非机房 IP"}
                </span>
                <span className={`tag ${lookup.flags?.proxy || lookup.flags?.tor ? "on" : "good"}`}>
                  {lookup.flags?.proxy || lookup.flags?.tor ? "⚠ 代理/VPN/Tor" : "✓ 代理/VPN/Tor"}
                </span>
                <span className={`tag ${lookup.flags?.mobile ? "on" : "good"}`}>
                  {lookup.flags?.mobile ? "⚠ 移动网络" : "✓ 移动网络"}
                </span>
                <span className={`tag ${lookup.flags?.bogon ? "on" : "good"}`}>
                  {lookup.flags?.bogon ? "⚠ 保留地址段" : "✓ 保留地址段"}
                </span>
              </div>
              <div className="extra-details">
                <h4>黑名单 / 注册信息</h4>
                <div className="blacklist-list">
                  {(lookup.dnsbl || []).map((item) => (
                    <div className="blacklist-row" key={item.name}>
                      <span>{item.name}</span>
                      <b className={item.listed ? "listed" : "clear"}>
                        {item.listed ? "⚠ 已列入" : "✓ 未列入"}
                      </b>
                    </div>
                  ))}
                </div>
                <div className="row"><span className="k">PTR 反向解析</span><span className="v">{lookup.ptr || lookup.hostname || "—"}</span></div>
                <div className="row"><span className="k">Tor 出口</span><span className="v">{lookup.tor ? "是" : "否"}</span></div>
                <div className="row">
                  <span className="k">原生/广播判定</span>
                  <span className="v">
                    {lookup.native?.basis
                      ? `${lookup.native.verdict || "无法判定"}（${lookup.native.basis}）`
                      : lookup.native?.verdict || "无法判定"}
                  </span>
                </div>
              </div>
              <div className="external-links">
                <a href={`https://ping0.cc/ip/${encodeURIComponent(lookup.ip)}`} target="_blank" rel="noreferrer">ping0.cc 复核 ↗</a>
                <a href={`https://scamalytics.com/ip/${encodeURIComponent(lookup.ip)}`} target="_blank" rel="noreferrer">Scamalytics ↗</a>
                <a href={`https://ipinfo.io/${encodeURIComponent(lookup.ip)}`} target="_blank" rel="noreferrer">ipinfo.io ↗</a>
                <a href={`https://bgp.he.net/ip/${encodeURIComponent(lookup.ip)}`} target="_blank" rel="noreferrer">bgp.he.net ↗</a>
              </div>
              <div className="btnrow">
                <button className="btn ghost small" type="button" onClick={() => void copyReport()}>
                  复制报告
                </button>
              </div>
              {copyFeedback && <span className="copy-feedback" role="status">{copyFeedback}</span>}
            </div>
          </section>
        )}

        <section className="six-section" id="sixsrc">
          <h2>从六个来源，看清您的 IP</h2>
          <p className="sub">不同的连接路径可能显示不同地址，对比独立来源，了解当前网络连接。</p>
          <div className="six-grid">
            {SOURCE_NAMES.map((source, index) => {
              const result = sourceResults[index];
              const same = Boolean(result.ip && lookup?.ip && result.ip === lookup.ip);
              return (
                <article className="card sixcard" key={source.name}>
                  <div className="six-head"><strong>{source.name}</strong><span>{source.type}</span></div>
                  <div className="six-ip">{result.status === "loading" ? "检测中…" : result.ip || "无法连接"}</div>
                  <div className="six-meta"><span>{result.location || "—"}</span><span>{result.asn || "—"}</span></div>
                  <div className="six-footer">
                    <span className={`six-badge ${result.ip ? (same ? "same" : "diff") : ""}`}>
                      {result.status === "loading" ? "检测中" : result.ip ? (same ? "一致" : "不同") : "失败"}
                    </span>
                    <span className="six-provider">{result.provider || ""}</span>
                    <button type="button" onClick={() => void loadSource(index)} aria-label={`重新检测 ${source.name}`}>↻</button>
                    <a href={SOURCE_LINKS[index]} target="_blank" rel="noreferrer" aria-label={`打开 ${source.name} 来源网站`}>↗</a>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <SectionCard
          id="pingsec"
          title="🇨🇳 中国大陆节点 Ping 检测"
          description="由大陆 17 个城市探针（覆盖约 12 个省市，为探针网络的全部大陆节点）Ping 目标 IP，整省着色显示延迟。无探针的省份保持淡蓝色。境外 IP 可能高延迟或丢包，属正常。"
          accent="var(--blue)"
          className="regional-ping-card"
        >
          <div className="regional-ping-layout">
            <svg className="probe-map" viewBox="0 0 620 420" preserveAspectRatio="none" role="img" aria-label="中国大陆节点 Ping 延迟图">
              <path
                className="probe-map-land"
                d="M92 101 112 83 145 77 163 63 187 71 203 59 224 76 244 73 260 91 281 86 301 101 323 94 342 108 365 98 389 112 407 105 424 119 446 113 465 126 486 132 496 148 516 154 505 174 520 188 510 205 518 221 502 237 508 251 492 263 483 281 464 287 453 304 438 315 428 336 411 344 400 366 383 358 369 342 350 344 337 325 319 331 302 314 284 309 273 291 254 286 244 269 224 262 214 245 197 238 185 220 168 209 160 193 145 181 138 164 119 151 110 132 94 122Z"
              />
              {regionalProbes.map((probe, index) => {
                const point = probePoint(probe, index, regionalProbes);
                return (
                  <circle
                    className="probe-marker"
                    key={`${probe.city}-${probe.asn || "na"}-${index}`}
                    cx={point.x}
                    cy={point.y}
                    r="7"
                    fill={probeColor(probe)}
                  >
                    <title>
                      {`${probe.city} · ${probe.network || "测点"} · ${probe.avg == null ? "不通" : `${Math.round(probe.avg)} ms`} · 丢包 ${probe.loss ?? 0}%`}
                    </title>
                  </circle>
                );
              })}
            </svg>
            <div className="probe-legend">
              <strong>延迟</strong>
              <span><i className="legend-dot low" />绿色 · 延迟低<br />&lt;80ms，连通快</span>
              <span><i className="legend-dot mid" />橙色 · 延迟中等<br />80–180ms</span>
              <span><i className="legend-dot high" />红色 · 延迟高<br />≥180ms，连通慢</span>
              <span><i className="legend-dot lost" />灰色 · 丢包100%<br />不通</span>
            </div>
          </div>
          {regionalPingStatus && <p className="regional-ping-status" role="status">{regionalPingStatus}</p>}
          {regionalProbes.length > 0 && (
            <div className="probe-list">
              {regionalProbes.map((probe, index) => (
                <div className="probe-row" key={`${probe.city}-${probe.asn || "na"}-${index}`}>
                  <span><i className="legend-dot" style={{ backgroundColor: probeColor(probe) }} />{probe.city}</span>
                  <small>{probe.network || (probe.asn ? `AS${probe.asn}` : "测点")}</small>
                  <strong>{probe.avg == null ? "不通" : `${Math.round(probe.avg)} ms`}</strong>
                  <small>丢包 {probe.loss ?? 0}%</small>
                </div>
              ))}
            </div>
          )}
          <button
            className="btn"
            type="button"
            disabled={!lookup || regionalPingBusy}
            onClick={() => void startRegionalPing()}
          >
            {regionalPingBusy ? "检测中…" : "大陆节点 Ping 检测"}
          </button>
        </SectionCard>

        <SectionCard
          id="batch"
          title="批量查询"
          description="每行一个 IP（最多 10 个），逐个查询并对比。"
          accent="var(--amber)"
        >
          <textarea
            rows={4}
            value={batchInput}
            onChange={(event) => setBatchInput(event.target.value)}
            placeholder={"8.8.8.8\n1.1.1.1\n114.114.114.114"}
            aria-label="批量输入 IP 地址或域名"
          />
          <div className="btnrow">
            <button className="btn" type="button" disabled={batchBusy} onClick={() => void runBatch()}>
              {batchBusy ? "查询中…" : "批量查询"}
            </button>
          </div>
          {batchNotice && <p className="batch-notice" role="status">{batchNotice}</p>}
          {batchResults.length > 0 && (
            <div className="batch-results">
              <div className="batch-header"><span>查询对象</span><span>评分</span><span>类型 / 归属地</span></div>
              {batchResults.map((item, index) => (
                <div className="batch-row" key={`${index}-${item.query || item.error}`}>
                  <strong>{item.info?.ip || item.query || "输入错误"}</strong>
                  {item.info ? (
                    <>
                      <span className={`scorepill score-${Math.floor(scoreInfo(item.info) / 20)}`}>
                        {scoreInfo(item.info)} · {scoreLevel(item.info)}
                      </span>
                      <span>{providerType(item.info)} · {infoProvider(item.info)} · {item.info.country || "未知"} {item.info.city || ""}</span>
                    </>
                  ) : <span className="error-text">{item.error}</span>}
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard id="history" title="查询历史" accent="var(--purple)">
          {history.length ? (
            <div className="history-list">
              {history.map((item) => (
                <button className="history-item" type="button" key={`${item.ip}-${item.query}`} onClick={() => void performLookup(item.ip)}>
                  {item.ip}
                </button>
              ))}
            </div>
          ) : <p className="empty-history">暂无记录</p>}
          <div className="btnrow">
            <button className="btn ghost small" type="button" onClick={clearHistory}>清空历史</button>
          </div>
        </SectionCard>

        <div className="tools tools-two">
          <ToolCard
            id="tool-webrtc"
            title="WebRTC 泄漏检测"
            toolKey="webrtc"
            description={TOOL_DESCRIPTIONS.webrtc}
            accent="var(--amber)"
            loading={Boolean(toolBusy.webrtc)}
            output={toolOutput.webrtc}
            onRun={() => void startWebRtc()}
          />
          <SectionCard id="tool-subnet" title="子网计算器" description="输入 CIDR，计算网络地址、广播地址与可用主机数。" accent="var(--purple)" className="tool-card">
            <input value={cidr} onChange={(event) => setCidr(event.target.value)} placeholder="例如 192.168.1.0/24" aria-label="CIDR 网段" />
            <button className="btn small" type="button" onClick={() => {
              try {
                setToolOutput((previous) => ({ ...previous, subnet: calculateSubnet(cidr) }));
              } catch (error) {
                setToolOutput((previous) => ({
                  ...previous,
                  subnet: error instanceof Error ? error.message : "输入格式不正确。",
                }));
              }
            }}>
              计算
            </button>
            <div className="tool-output" role={toolOutput.subnet ? "status" : undefined}>{toolOutput.subnet}</div>
          </SectionCard>
        </div>

        <div className="tools tool-grid">
          <ToolCard
            id="tool-local"
            title="🖥️ 本机网络 / 双栈检测"
            toolKey="dual"
            description={TOOL_DESCRIPTIONS.dual}
            accent="var(--teal)"
            loading={Boolean(toolBusy.dual)}
            output={toolOutput.dual}
            onRun={() => void startDualStack()}
          />
          <ToolCard
            id="tool-dnsleak"
            title="🔍 DNS 泄漏检测"
            toolKey="dnsLeak"
            description={TOOL_DESCRIPTIONS.dnsLeak}
            accent="var(--pink)"
            loading={Boolean(toolBusy.dnsLeak)}
            output={toolOutput.dnsLeak}
            onRun={() => void startDnsLeak()}
          />
          <ToolCard
            id="tool-speed"
            title="🚀 网速测试"
            toolKey="speed"
            description={TOOL_DESCRIPTIONS.speed}
            accent="var(--orange)"
            loading={Boolean(toolBusy.speed)}
            output={toolOutput.speed}
            onRun={() => void startSpeedTest()}
            buttonLabel="开始测速"
          />
          <ToolCard
            id="tool-conn"
            title="🌐 网站连通性检测"
            toolKey="connectivity"
            description={TOOL_DESCRIPTIONS.connectivity}
            accent="var(--blue)"
            loading={Boolean(toolBusy.connectivity)}
            output={toolOutput.connectivity}
            onRun={() => void startConnectivity()}
          />
          <ToolCard
            id="tool-ping"
            title="📡 Ping 延迟检测"
            toolKey="ping"
            description={TOOL_DESCRIPTIONS.ping}
            accent="var(--purple)"
            loading={Boolean(toolBusy.ping)}
            output={toolOutput.ping}
            onRun={() => void startPing()}
            buttonLabel="检测"
          >
            <input value={pingHost} onChange={(event) => setPingHost(event.target.value)} placeholder="例如 example.com" aria-label="Ping 目标域名" />
          </ToolCard>
          <ToolCard
            id="tool-dns"
            title="🧭 DNS 记录查询"
            toolKey="dns"
            description={TOOL_DESCRIPTIONS.dns}
            accent="var(--teal)"
            loading={Boolean(toolBusy.dns)}
            output={toolOutput.dns}
            onRun={() => void startDnsLookup()}
            buttonLabel="查询"
          >
            <input value={dnsHost} onChange={(event) => setDnsHost(event.target.value)} placeholder="例如 example.com" aria-label="DNS 查询域名" />
          </ToolCard>
        </div>

        <footer className="site-footer">
          评分综合机房 ASN 列表与公开数据源，仅供参考<br />
          IP114查询 · 纯净度查询
        </footer>
        {activeAddress && <span className="sr-only">目前查询：{activeAddress}</span>}
      </div>
      <aside id="sidebar" aria-label="本机资讯与评分说明">
        <section className="card sidebar-card" style={{ "--accent": "var(--teal)" } as React.CSSProperties}>
          <h4>🖥️ 本机信息</h4>
          <div className="srow"><span className="k">您的 IP</span><span className="v">{localInfo?.ip || (lookupBusy ? "加载中…" : "—")}</span></div>
          <div className="srow"><span className="k">纯净度</span><span className="v">{localInfo ? `${scoreInfo(localInfo)} 分 · ${scoreLevel(localInfo)}` : "—"}</span></div>
          <div className="srow"><span className="k">类型</span><span className="v">{localInfo ? providerType(localInfo) : "—"}</span></div>
          <div className="srow"><span className="k">主机商</span><span className="v">{localInfo ? infoProvider(localInfo) : "—"}</span></div>
          <div className="srow"><span className="k">归属地</span><span className="v">{[localInfo?.country, localInfo?.region !== localInfo?.city ? localInfo?.region : undefined, localInfo?.city].filter(Boolean).join(" ") || "—"}</span></div>
          <div className="srow"><span className="k">时区</span><span className="v">{browserTimezone || "—"}</span></div>
          <div className="srow"><span className="k">语言</span><span className="v">{browserLanguage || "—"}</span></div>
        </section>
        <section className="card sidebar-card" style={{ "--accent": "var(--purple)" } as React.CSSProperties}>
          <h4>📊 纯净度等级</h4>
          {[
            ["#22c55e", "95–100 极纯净", "住宅宽带"],
            ["#14b8a6", "85–94 纯净", "可放心使用"],
            ["#ffb43c", "65–84 一般", "干净机房"],
            ["#f97316", "40–64 较差", "谨慎使用"],
            ["#f43f5e", "0–39 不纯净", "代理/黑名单"],
          ].map(([color, grade, note]) => (
            <div className="grade" key={grade}><i style={{ backgroundColor: color }} /><b>{grade}</b>{note}</div>
          ))}
        </section>
      </aside>
      <aside id="sidebar-r" aria-label="工具箱和提示">
        <section className="card sidebar-card" style={{ "--accent": "var(--blue)" } as React.CSSProperties}>
          <h4>🛠️ 工具箱</h4>
          <a className="navlink" href="#sixsrc">六个来源对比</a>
          <a className="navlink" href="#tool-local">本机网络 / 双栈检测</a>
          <a className="navlink" href="#tool-dnsleak">DNS 泄漏检测</a>
          <a className="navlink" href="#tool-speed">网速测试</a>
          <a className="navlink" href="#tool-conn">网站连通性检测</a>
          <a className="navlink" href="#tool-ping">Ping 延迟检测</a>
          <a className="navlink" href="#tool-dns">DNS 记录查询</a>
        </section>
        <section className="card sidebar-card" style={{ "--accent": "var(--pink)" } as React.CSSProperties}>
          <h4>💡 小提示</h4>
          <div className="grade">输入域名会自动解析再检测</div>
          <div className="grade">批量查询一次最多 10 个 IP</div>
          <div className="grade">大陆检测为真实探针数据</div>
        </section>
      </aside>
    </main>
  );
}
