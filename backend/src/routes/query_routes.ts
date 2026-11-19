import { Router, type Request, type Response } from "express";
import { askDatabaseAndWebThroughMcp } from "../mcp/mcp_client.js";
import { clearSearchHistory, getSearchHistory, saveSearchHistory } from "../services/database_service.js";

export const queryRouter = Router();

function formatDatabaseRows(rows: unknown[]): string {
  if (rows.length === 0) return "The query returned no rows.";
  if (rows.every((row) => row && typeof row === "object" && !Array.isArray(row))) {
    const records = rows as Record<string, unknown>[];
    const columns = [...new Set(records.flatMap((row) => Object.keys(row)))];
    const cell = (value: unknown) => String(value ?? "—").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    return [
      `| ${columns.join(" | ")} |`,
      `| ${columns.map(() => "---").join(" | ")} |`,
      ...records.map((row) => `| ${columns.map((column) => cell(row[column])).join(" | ")} |`),
    ].join("\n");
  }
  return rows.map((row) => typeof row === "string" ? row : JSON.stringify(row)).join("\n");
}

queryRouter.get("/history", async (_request: Request, response: Response) => {
  try {
    const savedHistory = await getSearchHistory();
    const history = savedHistory.map((entry) => {
      const savedResponse = Array.isArray(entry.response)
        ? { rows: entry.response }
        : entry.response && typeof entry.response === "object"
          ? entry.response
          : {};
      const responseFields = savedResponse as Record<string, unknown>;
      const legacyRows = Array.isArray(responseFields.rows) ? responseFields.rows : undefined;
      const savedAnswer = typeof responseFields.answer === "string" && responseFields.answer.trim()
        ? responseFields.answer
        : legacyRows
          ? formatDatabaseRows(legacyRows)
          : typeof responseFields.result === "string"
            ? responseFields.result
            : "";
      return {
        id: entry.id,
        question: entry.question,
        ...savedResponse,
        answer: savedAnswer,
        ...(legacyRows ? { databaseRows: legacyRows } : {}),
        normalizedText: typeof responseFields.normalizedText === "string" && responseFields.normalizedText.trim()
          ? responseFields.normalizedText
          : savedAnswer,
        createdAt: entry.createdAt,
      };
    });
    response.json({ history });
  } catch (error) {
    console.error("Could not load query history:", error);
    response.status(500).json({ error: "Could not load search history from PostgreSQL." });
  }
});

queryRouter.delete("/history", async (_request: Request, response: Response) => {
  try {
    await clearSearchHistory();
    response.json({ cleared: true });
  } catch (error) {
    console.error("Could not clear query history:", error);
    response.status(500).json({ error: "Could not clear search history in PostgreSQL." });
  }
});

function publicErrorMessage(error: unknown): string {
  if (!error || typeof error !== "object") {
    return typeof error === "string"
      ? error
      : "The request failed.";
  }

  const details = error as {
    code?: string;
    status?: number;
    statusCode?: number;
    message?: string;
    cause?: { code?: string };
  };
  const status = details.status ?? details.statusCode;
  if (
    details.message === "fetch failed" ||
    details.cause?.code === "EACCES" ||
    details.cause?.code === "ENETUNREACH"
  ) {
    return "The backend cannot reach the OpenRouter API. ";
  }

  if (status === 401 || status === 403) {
    return "OpenRouter rejected the API key. ";
  }
  if (status === 404) {
    return "OpenRouter could not find the configured model.";
  }
  if (status === 429) {
    return "OpenRouter rate limit or quota reached.";
  }
  if (status === 503) {
    return "OpenRouter is temporarily unavailable or overloaded.";
  }
  if (status === 504) {
    return "OpenRouter timed out while processing the request.";
  }
  if (status === 500 || status === 502) {
    return "OpenRouter is temporarily having trouble.";
  }
  if (details.code === "ECONNREFUSED" || details.code === "ENOTFOUND") {
    return "The database could not be reached. ";
  }
  if (details.code === "28P01") {
    return "PostgreSQL rejected the database credentials.";
  }
  if (details.code === "3D000") {
    return "The database does not exist.";
  }
  if (details.code === "42P01" || details.code === "42703") {
    return "The generated query refers to a table or column that is missing from the database.";
  }

  return details.message?.trim() || `The request failed${details.code ? ` (${details.code})` : ""}.`;
}

queryRouter.post("/", async (request: Request, response: Response) => {
  const question: unknown = request.body?.question;

  if (typeof question !== "string" || question.trim().length === 0) {
    response.status(400).json({ error: "Enter a question." });
    return;
  }

  if (question.length > 1000) {
    response.status(400).json({ error: "Question is too long." });
    return;
  }

  try {
    const { answer, normalizedText, databaseRows } = await askDatabaseAndWebThroughMcp(question.trim());
    const resultBody = { answer, normalizedText, ...(databaseRows ? { databaseRows } : {}) };

    try {
      const savedEntry = await saveSearchHistory(question.trim(), resultBody);
      const historyEntry = {
        id: savedEntry.id,
        question: savedEntry.question,
        ...resultBody,
        createdAt: savedEntry.createdAt,
      };
      response.json({ ...resultBody, historyEntry, historySaved: true });
    } catch (historyError) {
      console.error("Query succeeded but search history could not be saved:", historyError);
      response.json({ ...resultBody, historySaved: false });
    }
  } catch (error) {
    console.error("Query request failed:", error);
    if (error instanceof Error && error.message === "Irrelevant question") {
      response.status(400).json({ error: "Irrelevant question" });
      return;
    }
    response.status(500).json({
      error: publicErrorMessage(error),
    });
  }
});
