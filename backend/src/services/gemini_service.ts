import { GoogleGenAI } from "@google/genai";
import { env } from "../config/env.js";

const gemini = new GoogleGenAI({
  apiKey: env.geminiApiKey,
  httpOptions: {
    timeout: 60000,
    retryOptions: { attempts: 1 },
  },
});

export type DatabaseQueryPlan = {
  usersSql: string;
  userAmountsSql: string | null;
  matchAmounts: boolean;
};

export async function questionToQueryPlan(question: string): Promise<DatabaseQueryPlan> {
  const response = await gemini.models.generateContent({
    model: env.geminiModel,
    contents: question,
    config: {
      temperature: 0,
      systemInstruction: `
Create a query plan for a natural-language question. Return only valid JSON with exactly these properties:
{"usersSql":"...","userAmountsSql":null,"matchAmounts":false}

Database 1 schema:
- users(id, name, email)
- transactions(id, user_id, amount, status)

Database 2 schema:
- user_amounts(user_id, amount)
- user_amounts.user_id matches users.id, but these are separate databases and cannot be joined in SQL.

Rules:
- usersSql must be one SELECT query using only Database 1 tables, and return the user ID as user_id (users.id AS user_id or transactions.user_id AS user_id).
- If the question mentions user_amounts or applies any condition to its amount, userAmountsSql must be one SELECT query against Database 2 that returns user_id and amount and applies the requested amount conditions. Otherwise set it to null.
- Set matchAmounts true when the question asks for users selected by a user_amounts condition, such as "users whose user amount is greater than 40". This means the backend returns only users whose ID appears in the rows from userAmountsSql. Set it false when amounts are only supplementary information for all requested users.
- Never join across databases. The backend matches results by user_id.
- Use only the listed tables and columns. Do not modify data.
- Return all rows needed to answer the question; do not add a limit unless the user requests one.
- Do not include SQL comments, markdown, or explanatory text.
`,
    },
  });

  const generatedText = response.text;
  if (!generatedText) {
    throw new Error("Gemini returned an empty response.");
  }

  const result = generatedText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  let plan: DatabaseQueryPlan;
  try {
    plan = JSON.parse(result) as DatabaseQueryPlan;
  } catch {
    throw new Error("The model did not return a valid query plan.");
  }

  if (
    typeof plan.usersSql !== "string" ||
    !(typeof plan.userAmountsSql === "string" || plan.userAmountsSql === null) ||
    typeof plan.matchAmounts !== "boolean"
  ) {
    throw new Error("The model returned an incomplete query plan.");
  }

  validateSelect(plan.usersSql);
  if (plan.userAmountsSql !== null) validateSelect(plan.userAmountsSql);
  if (plan.matchAmounts && plan.userAmountsSql === null) {
    throw new Error("The query plan requires user amounts but has no amounts query.");
  }
  return plan;
}

function validateSelect(sql: string): void {
  const normalized = sql.trim();
  if (!/^SELECT\b/i.test(normalized) || normalized.includes(";")) {
    throw new Error("The model did not return a single SELECT query.");
  }
}
