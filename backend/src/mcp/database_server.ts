import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { questionToQueryPlan } from "../services/gemini_service.js";
import { runReadOnlyQuery, runSecondDatabaseReadOnlyQuery } from "../services/database_service.js";

export function createDatabaseMcpServer(): McpServer {
  const server = new McpServer({ name: "postgres-readonly", version: "1.0.0" });

  server.registerTool(
    "ask_database",
    {
      description: "Answer a natural-language question using Gemini to plan read-only queries across the users/transactions database and the user_amounts database, then combine matching rows by user_id.",
      inputSchema: z.object({
        question: z.string().min(1).max(1000).describe("A question about users, transactions, or user amounts"),
      }),
    },
    async ({ question }) => {
      const plan = await questionToQueryPlan(question.trim());
      const [userRows, amountRows] = await Promise.all([
        runReadOnlyQuery(plan.usersSql),
        plan.userAmountsSql
          ? runSecondDatabaseReadOnlyQuery(plan.userAmountsSql)
          : Promise.resolve([]),
      ]);

      if (
        plan.userAmountsSql &&
        (userRows.some((row) => row.user_id == null) || amountRows.some((row) => row.user_id == null))
      ) {
        throw new Error("Queries that combine user amounts must return user_id in every row.");
      }

      const amountsByUser = new Map<string, Record<string, unknown>[]>();
      for (const row of amountRows) {
        const userId = String(row.user_id);
        const existing = amountsByUser.get(userId) ?? [];
        existing.push(row);
        amountsByUser.set(userId, existing);
      }

      const rows = plan.userAmountsSql
        ? userRows
            .map((row) => ({
              ...row,
              user_amounts: row.user_id == null ? [] : amountsByUser.get(String(row.user_id)) ?? [],
            }))
            .filter((row) => !plan.matchAmounts || row.user_amounts.length > 0)
        : userRows;
      return { content: [{ type: "text", text: JSON.stringify(rows) }] };
    },
  );

  return server;
}
