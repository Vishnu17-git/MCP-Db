import express from "express";
import { env } from "./config/env.js";
import { queryRouter } from "./routes/query_routes.js";

const app = express();

app.use(express.json({ limit: "100kb" }));
app.get("/", (_request, response) => {
  response.json("Backend running");
});
app.use("/api/query", queryRouter);

app.listen(env.port, () => {
  console.log(`Backend listening at http://localhost:${env.port}`);
});
