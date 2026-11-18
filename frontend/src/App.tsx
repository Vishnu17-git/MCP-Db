import { useState } from "react";
import "./App.css";

type Row = Record<string, unknown>;

function App() {
  const [question, setQuestion] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setRows([]);
    setHasSearched(false);

    try {
      const response = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? `Request failed (${response.status}).`);
      }
      setRows(data.rows ?? []);
      setHasSearched(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The request failed.");
    } finally {
      setLoading(false);
    }
  }

  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];

  function display(value: unknown): string {
    if (value == null) return "";
    if (Array.isArray(value)) {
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
                  {columns.map((column) => <td key={column}>{display(row[column])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && !error && hasSearched && rows.length === 0 && (
        <p className="error">No data was found for that query. Try a different question.</p>
      )}
    </main>
  );
}

export default App;
