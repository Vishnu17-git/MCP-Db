import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { answerFromWebpage } from "../services/openrouter_service.js";

const MAX_PAGE_BYTES = 2_000_000;
const MAX_PAGE_TEXT = 20_000;
const MAX_REDIRECTS = 3;
const CONFIGURED_WEB_SEARCH_URL = "https://lmb.purpleplumfi.com/api/corporate/payments/getRates?currencyCode=GBP&countryCode=GB";

export function createWebSearchMcpServer(): McpServer {
  const server = new McpServer({ name: "web-page-search", version: "1.0.0" });
  registerWebSearchTool(server);
  return server;
}

export function registerWebSearchTool(server: McpServer): void {
  server.registerTool(
    "search_configured_webpage",
    {
      description: "Answer a question using the configured public web source.",
      inputSchema: z.object({ question: z.string().min(1).max(1000) }),
    },
    async ({ question }) => {
      const page = await fetchConfiguredWebpage();
      const answer = await answerFromWebpage(question.trim(), page);
      return {
        content: [{
          type: "text",
          text: JSON.stringify({ answer, sourceUrl: page.url, pageTitle: page.title }),
        }],
      };
    },
  );
}

export async function fetchConfiguredWebpage(): Promise<{ url: string; title: string; text: string }> {
  return fetchWebpage(CONFIGURED_WEB_SEARCH_URL);
}

async function fetchWebpage(rawUrl: string): Promise<{ url: string; title: string; text: string }> {
  let currentUrl = rawUrl;

  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const url = await validatePublicUrl(currentUrl);
    const headers: Record<string, string> = {
      "User-Agent": "AskYourDataWebReader/1.0",
      Accept: "text/html,text/plain,application/xhtml+xml,application/json",
    };
    if (url.hostname === "lmb.purpleplumfi.com" && url.pathname === "/api/corporate/payments/getRates") {
      headers["x-api-encrypt"] = "false";
    }
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
      headers,
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || redirect === MAX_REDIRECTS) throw new Error("The webpage redirected too many times.");
      currentUrl = new URL(location, url).toString();
      continue;
    }
    if (!response.ok) throw new Error(`The webpage returned HTTP ${response.status}.`);

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    const isJson = contentType.includes("json");
    const isHtml = contentType.includes("text/html") || contentType.includes("application/xhtml+xml");
    const isPlainText = contentType.includes("text/plain");
    if (!isHtml && !isPlainText && !isJson) {
      throw new Error("The link must return an HTML, plain-text, or JSON response.");
    }
    const contentLength = Number(response.headers.get("content-length") ?? 0);
    if (contentLength > MAX_PAGE_BYTES) throw new Error("The webpage is too large to read.");

    const rawText = await readLimitedBody(response, MAX_PAGE_BYTES);
    const title = isHtml ? extractTitle(rawText) : "API response";
    let text: string;
    if (isJson) {
      try {
        text = JSON.stringify(JSON.parse(rawText), null, 2);
      } catch {
        text = rawText;
      }
    } else {
      text = isPlainText ? rawText : extractReadableText(rawText);
    }
    if (!text) throw new Error("No readable text could be extracted from the webpage.");

    return { url: url.toString(), title, text: text.slice(0, MAX_PAGE_TEXT) };
  }

  throw new Error("Could not fetch the webpage.");
}

async function validatePublicUrl(rawUrl: string): Promise<URL> {
  const url = new URL(rawUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only HTTP and HTTPS webpage links are supported.");
  if (url.username || url.password) throw new Error("Webpage links cannot include embedded credentials.");
  if (url.port && url.port !== (url.protocol === "https:" ? "443" : "80")) {
    throw new Error("Only webpages on the standard HTTP or HTTPS port can be fetched.");
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
    throw new Error("Only public webpages can be fetched.");
  }

  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) throw new Error("Only public webpages can be fetched.");
  } else {
    const addresses = await lookup(hostname, { all: true, verbatim: true });
    if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
      throw new Error("Only public webpages can be fetched.");
    }
  }

  return url;
}

function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19));
  }

  const normalized = address.toLowerCase();
  if (normalized.startsWith("::ffff:")) return isPrivateAddress(normalized.slice(7));
  return normalized === "::" || normalized === "::1" || normalized.startsWith("fc") ||
    normalized.startsWith("fd") || /^fe[89ab]/.test(normalized);
}

async function readLimitedBody(response: Response, limit: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > limit) {
      await reader.cancel();
      throw new Error("The webpage is too large to read.");
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function extractTitle(html: string): string {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  return match ? decodeEntities(match[1].replace(/<[^>]*>/g, " ").trim()) : "";
}

function extractReadableText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|nav|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
}
