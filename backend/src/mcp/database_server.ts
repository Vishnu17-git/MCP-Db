import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { questionToQueryPlan } from "../services/gemini_service.js";
import { runReadOnlyQuery } from "../services/database_service.js";

export function createDatabaseMcpServer(): McpServer {
  const server = new McpServer({ name: "postgres-readonly", version: "1.0.0" });

  server.registerTool(
    "ask_database",
    {
      description: "Answer questions about the users, transactions, and companies tables in the Mcp_pg database using a Gemini-generated read-only PostgreSQL query.",
      inputSchema: z.object({
        question: z.string().min(1).max(1000).describe("A question about users, transactions, or user amounts"),
      }),
    },
    async ({ question }) => {
      const plan = await questionToQueryPlan(question.trim());
      if (!plan.relevant) {
        return {
          isError: true,
          content: [{ type: "text", text: "Irrelevant question" }],
        };
      }

      const rows = await runReadOnlyQuery(plan.sql);
      return { content: [{ type: "text", text: JSON.stringify(rows) }] };
    },
  );

  return server;
}
