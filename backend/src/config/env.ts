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
  geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash",
  databaseUrl: required("DATABASE_URL"),
  secondDatabaseUrl: required("DATABASE_URL2"),
};
