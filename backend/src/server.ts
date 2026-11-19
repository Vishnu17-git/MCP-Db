import express from "express";
import { env } from "./config/env.js";
import { queryRouter } from "./routes/query_routes.js";
import { initializeSearchHistory } from "./services/database_service.js";

const app = express();

app.use(express.json({ limit: "100kb" }));
app.get("/", (_request, response) => {
  response.json("Backend running");
});
app.use("/api/query", queryRouter);

async function startServer() {
  try {
    await initializeSearchHistory();
  } catch (error) {
    console.error("PostgreSQL search history could not be initialized; query history will be unavailable:", error);
  }
  app.listen(env.port, () => {
    console.log(`Backend listening at http://localhost:${env.port}`);
  });
}

startServer().catch((error: unknown) => {
  console.error("Could not initialize PostgreSQL search history:", error);
  process.exitCode = 1;
});
