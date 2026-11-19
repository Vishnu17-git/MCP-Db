import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createDatabaseMcpServer } from "./database_server.js";
import { normalizeText } from "../utils/text_normalizer.js";

const client = new Client({ name: "question-api", version: "1.0.0" });
let connectPromise: Promise<void> | undefined;

async function connect(): Promise<void> {
  const server = createDatabaseMcpServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
}

export async function askDatabaseThroughMcp(question: string): Promise<unknown[]> {
  connectPromise ??= connect();
  await connectPromise;

  const result = await client.callTool({
    name: "ask_database",
    arguments: { question },
  });

  if (result.isError) {
    const message = result.content.find((part) => part.type === "text");
    throw new Error(message?.type === "text" ? message.text : "MCP database request failed.");
  }
  
  const textResult = result.content.find((part) => part.type === "text");
  if (textResult?.type !== "text") {
    throw new Error("MCP database server returned no results.");
  }
  
  const rows: unknown = JSON.parse(textResult.text);
  if (!Array.isArray(rows)) {
    throw new Error("MCP database server returned invalid query results.");
  }
  return rows;
}

export type OverallQueryResult = {
  answer: string;
  normalizedText: string;
};

export async function askDatabaseAndWebThroughMcp(question: string): Promise<OverallQueryResult> {
  connectPromise ??= connect();
  await connectPromise;

  const result = await client.callTool({
    name: "ask_database_and_web",
    arguments: { question },
  });
  const textResult = result.content.find((part) => part.type === "text");
  if (result.isError || textResult?.type !== "text") {
    throw new Error(textResult?.type === "text" ? textResult.text : "Combined MCP query returned no answer.");
  }

  try {
    const parsed = JSON.parse(textResult.text) as { answer?: unknown; normalizedText?: unknown };
    if (parsed && typeof parsed.answer === "string") {
      return {
        answer: parsed.answer,
        normalizedText:
          typeof parsed.normalizedText === "string"
            ? parsed.normalizedText
            : normalizeText(parsed.answer),
      };
    }
  } catch {
  }

  return {
    answer: textResult.text,
    normalizedText: normalizeText(textResult.text),
  };
}

export type WebSearchAnswer = { answer: string; sourceUrl: string; pageTitle: string };

export async function searchConfiguredWebpageThroughMcp(question: string): Promise<WebSearchAnswer> {
  connectPromise ??= connect();
  await connectPromise;

  const result = await client.callTool({
    name: "search_configured_webpage",
    arguments: { question },
  });
  const textResult = result.content.find((part) => part.type === "text");
  if (result.isError || textResult?.type !== "text") {
    throw new Error(textResult?.type === "text" ? textResult.text : "Web search MCP returned no answer.");
  }

  try {
    const answer = JSON.parse(textResult.text) as WebSearchAnswer;
    if (
      typeof answer.answer !== "string" ||
      typeof answer.sourceUrl !== "string" ||
      typeof answer.pageTitle !== "string"
    ) {
      throw new Error("invalid search response");
    }
    return answer;
  } catch {
    throw new Error("Web search MCP returned an invalid answer.");
  }
}
