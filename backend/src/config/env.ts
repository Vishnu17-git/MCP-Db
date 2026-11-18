import { config as loadDotenv } from "dotenv";
import { fileURLToPath } from "node:url";

loadDotenv({ path: fileURLToPath(new URL("../../src/.env", import.meta.url)) });

function required(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

export const env = {
  port: (() => {
    const port = Number(process.env.PORT );
    return port;
  })(),
  geminiApiKey: required("GEMINI_API_KEY"),
  geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
  databaseUrl: required("DATABASE_URL"),
  typesenseHost: process.env.TYPESENSE_HOST?.trim() || "http://localhost:8108",
  typesenseApiKey: process.env.TYPESENSE_API_KEY?.trim() || "5002",
  typesenseSynonymSet: process.env.TYPESENSE_SYNONYM_SET?.trim() || "query-abbreviations",
};
