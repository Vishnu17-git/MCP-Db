import { useEffect, useRef, useState } from "react";
import "./App.css";

type Row = Record<string, unknown>;
type HistoryEntry = {
  id: string;
  question: string;
  rows: Row[];
  createdAt: number;
};

const HISTORY_STORAGE_KEY = "ask-your-data-history";
const MAX_HISTORY_ENTRIES = 20;

function loadHistory(): HistoryEntry[] {
  try {
    const saved = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is HistoryEntry =>
      entry &&
      typeof entry.id === "string" &&
      typeof entry.question === "string" &&
      Array.isArray(entry.rows) &&
      typeof entry.createdAt === "number",
    ).slice(0, MAX_HISTORY_ENTRIES);
  } catch {
    return [];
  }
}

function App() {
  const [question, setQuestion] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>(loadHistory);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      setError("Search history could not be saved in this browser.");
    }
  }, [history]);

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
      const resultRows = Array.isArray(data.rows) ? data.rows as Row[] : [];
      setRows(resultRows);
      setHasSearched(true);
      const historyEntry: HistoryEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        question: question.trim(),
        rows: resultRows,
        createdAt: Date.now(),
      };
      setHistory((current) => [historyEntry, ...current].slice(0, MAX_HISTORY_ENTRIES));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The request failed.");
    } finally {
      setLoading(false);
    }
  }

  function hasAvailableValue(value: unknown): boolean {
    if (value == null || (typeof value === "string" && value.trim() === "")) return false;
    if (Array.isArray(value)) return value.some(hasAvailableValue);
    if (typeof value === "object") return Object.values(value as Row).some(hasAvailableValue);
    return true;
  }

  const availableRows = rows.filter((row) => Object.values(row).some(hasAvailableValue));
  const columns = [...new Set(availableRows.flatMap((row) => Object.keys(row)))].filter(
    (column) => availableRows.some((row) => hasAvailableValue(row[column])),
  );

  function display(value: unknown, column?: string): string {
    if (value == null) return "";
    if (column && (typeof value === "string" || typeof value === "number")) {
      const label = formatPeriod(value, column);
      if (label !== undefined) return label;
    }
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

  function formatPeriod(value: string | number, column: string): string | undefined {
    const name = column.toLowerCase();
    const text = String(value).trim();
    const dateStart = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(text);
    const year = text.match(/^(\d{4})(?:[-/T ]|$)/)?.[1];

    if (name.includes("year") && year) {
      if (name.includes("month") && dateStart) {
        const date = new Date(text);
        if (!Number.isNaN(date.getTime())) {
          const month = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(date);
          return `${month} ${year}`;
        }
      }
      return year;
    }

    if (name.includes("month")) {
      if (dateStart) {
        const date = new Date(text);
        if (!Number.isNaN(date.getTime())) {
          return new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(date);
        }
      }
      if (/^(?:0?[1-9]|1[0-2])$/.test(text)) {
        const monthIndex = Number(text) - 1;
        return new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" })
          .format(new Date(Date.UTC(2020, monthIndex, 1)));
      }
    }

    return undefined;
  }

  function heading(column: string): string {
    return column.replaceAll("_", " ");
  }

  function restoreHistory(entry: HistoryEntry) {
    setQuestion(entry.question);
    setRows(entry.rows);
    setError("");
    setHasSearched(true);
    requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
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

      <div className="query-result" ref={resultsRef}>
        {error && <p className="error" role="alert">{error}</p>}
        {availableRows.length > 0 && columns.length > 0 && (
          <div className="results">
            <table>
              <thead>
                <tr>{columns.map((column) => <th key={column}>{heading(column)}</th>)}</tr>
              </thead>
              <tbody>
                {availableRows.map((row, index) => (
                  <tr key={index}>
                    {columns.map((column) => <td key={column}>{display(row[column], column)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && !error && hasSearched && (availableRows.length === 0 || columns.length === 0) && (
          <p className="empty" role="alert">No available data was found for that question.</p>
        )}
      </div>

      <section className="history" aria-labelledby="history-heading">
        <div className="history-header">
          <h2 id="history-heading">Previous searches</h2>
          <button
            className="clear-history"
            type="button"
            onClick={() => setHistory([])}
            disabled={history.length === 0}
          >
            Clear history
          </button>
        </div>
        {history.length === 0 ? (
          <p className="history-empty">Your successful searches will appear here.</p>
        ) : (
          <ul className="history-list">
            {history.map((entry) => (
              <li key={entry.id}>
                <button className="history-item" type="button" onClick={() => restoreHistory(entry)}>
                  <span>{entry.question}</span>
                  <time dateTime={new Date(entry.createdAt).toISOString()}>
                    {new Date(entry.createdAt).toLocaleString()}
                  </time>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export default App;
