import { Router, type Request, type Response } from "express";
import { askDatabaseThroughMcp } from "../mcp/database_client.js";

export const queryRouter = Router();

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
    return "The backend cannot reach the Gemini API. ";
  }

  if (status === 401 || status === 403) {
    return "Gemini rejected the API key. ";
  }
  if (status === 404) {
    return "Gemini could not find model.";
  }
  if (status === 429) {
    return "Gemini rate limit or quota reached.";
  }
  if (status === 503) {
    return "Gemini is temporarily unavailable or overloaded.";
  }
  if (status === 504) {
    return "Gemini timed out while processing the request.";
  }
  if (status === 500 || status === 502) {
    return "Gemini is temporarily having trouble.";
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
    const rows = await askDatabaseThroughMcp(question.trim());

    response.json({ rows });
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
