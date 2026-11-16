import { useState } from "react";
import "./App.css";

type Row = Record<string, unknown>;

function App() {
  const [question, setQuestion] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setRows([]);

    try {
      const response = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status}).`);
      setRows(data.rows ?? []);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The request failed.");
    } finally {
      setLoading(false);
    }
  }

  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];

  function display(value: unknown, column: string): string {
    if (value == null) return "";
    if (Array.isArray(value)) {
      if (column === "user_amounts") {
        const amounts = value.map((item) =>
          item && typeof item === "object" && "amount" in item
            ? String((item as Row).amount)
            : String(item),
        );
        return amounts.length > 0 ? amounts.join(", ") : "—";
      }
      return value
        .map((item) => item && typeof item === "object"
          ? Object.values(item as Row).join(" · ")
          : String(item))
        .join(", ");
    }
    if (typeof value === "object") return Object.values(value as Row).join(" · ");
    return String(value);
  }

  function heading(column: string): string {
    if (column === "user_amounts") return "User Amount";
    return column.replaceAll("_", " ");
  }

  return (
    <main className="app">
      <h1>Ask your data</h1>
      <form onSubmit={handleSubmit}>
        <label htmlFor="question">Your question</label>
        <textarea
          id="question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          required
        />
        <button type="submit" disabled={loading}>Ask</button>
      </form>

      {error && <p className="error">{error}</p>}
      {rows.length > 0 && (
        <div className="results">
          <table>
            <thead>
              <tr>{columns.map((column) => <th key={column}>{heading(column)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  {columns.map((column) => <td key={column}>{display(row[column], column)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && !error && rows.length === 0 && question && <p>No rows found.</p>}
    </main>
  );
}

export default App;
