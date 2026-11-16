import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createDatabaseMcpServer } from "./database_server.js";
import z from "zod";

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
