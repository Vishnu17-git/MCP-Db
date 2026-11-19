import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  generateOverallAnswer,
  planOverallQuestion,
  questionToQueryPlan,
} from "../services/openrouter_service.js";
import { runReadOnlyQuery } from "../services/database_service.js";
import { fetchConfiguredWebpage, registerWebSearchTool } from "./web_search_server.js";
import { normalizeText } from "../utils/text_normalizer.js";

export function createDatabaseMcpServer(): McpServer {
  const server = new McpServer({ name: "postgres-readonly", version: "1.0.0" });

  server.registerTool(
    "ask_database",
    {
      description: "Answer questions about the users, transactions, and companies tables in the Mcp_pg database using an OpenRouter-generated read-only PostgreSQL query.",
      inputSchema: z.object({
        question: z.string().min(1).max(1000).describe("A question about users, transactions, or companies"),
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

  server.registerTool(
    "ask_database_and_web",
    {
      description: "Answer a question with one overall response using the database (users, transactions, companies), the configured webpage link (rates/payments API), or both depending on what the question asks.",
      inputSchema: z.object({
        question: z.string().min(1).max(1000).describe("The question to answer using database, webpage from link, or both"),
      }),
    },
    async ({ question }) => {
      const plan = await planOverallQuestion(question.trim());
      if (!plan.relevant || plan.sources.length === 0) {
        return {
          isError: true,
          content: [{ type: "text", text: "Irrelevant question" }],
        };
      }

      let rows: unknown[] | undefined;
      let page: { url: string; title: string; text: string } | undefined;

      const needsDb = plan.sources.includes("database");
      const needsWeb = plan.sources.includes("webpage");

      const tasks: Promise<void>[] = [];

      if (needsDb && plan.sql) {
        tasks.push(
          runReadOnlyQuery(plan.sql).then((result) => {
            rows = result;
          }),
        );
      }

      if (needsWeb) {
        tasks.push(
          fetchConfiguredWebpage().then((result) => {
            page = result;
          }).catch((fetchError: unknown) => {
            if (!needsDb) {
              const message = fetchError instanceof Error ? fetchError.message : "Could not fetch webpage";
              throw new Error(message);
            }
            console.warn("Webpage fetch failed during dual-source query:", fetchError);
          }),
        );
      }

      try {
        await Promise.all(tasks);
      } catch (taskError) {
        return {
          isError: true,
          content: [{
            type: "text",
            text: taskError instanceof Error ? taskError.message : "Failed to retrieve data.",
          }],
        };
      }

      const answer = await generateOverallAnswer({
        question: question.trim(),
        sources: plan.sources,
        databaseRows: rows,
        webpage: page,
      });

      const normalizedText = normalizeText(answer);

      return {
        content: [{
          type: "text",
          text: JSON.stringify({ answer, normalizedText }),
        }],
      };
    },
  );

  registerWebSearchTool(server);

  return server;
}
