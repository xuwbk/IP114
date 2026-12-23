import OpenCC from "opencc-js";

const convertTraditionalToSimplified = OpenCC.Converter({ from: "twp", to: "cn" });

export function toSimplifiedChinese(value: string): string {
  return convertTraditionalToSimplified(value).replaceAll("剪贴簿", "剪贴板");
}

export function simplifyJson(value: unknown): unknown {
  if (typeof value === "string") {
    return toSimplifiedChinese(value);
  }
  if (Array.isArray(value)) {
    return value.map(simplifyJson);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record).map((key) => [key, simplifyJson(record[key])]),
    );
  }
  return value;
}
