/**
 * Normalizes formatted model responses by removing markdown artifacts such as asterisks (*),
 * bold/italic delimiters, backticks, header markers, and abnormal Unicode spaces.
 */
export function normalizeText(text: string): string {
  if (!text || typeof text !== "string") return "";

  return text
    // Replace triple bold/italic (***text*** or ___text___)
    .replace(/(\*{3}|_{3})([\s\S]*?)\1/g, "$2")
    // Replace bold (**text** or __text__)
    .replace(/(\*{2}|_{2})([\s\S]*?)\1/g, "$2")
    // Replace italic (*text* or _text_)
    .replace(/(\*|_)([\s\S]*?)\1/g, "$2")
    // Remove any remaining stray asterisks
    .replace(/\*/g, "")
    // Remove inline code backticks (`code` -> code)
    .replace(/`([^`]+)`/g, "$1")
    // Strip header hashes (# Header -> Header)
    .replace(/^#{1,6}\s+/gm, "")
    // Normalize unicode non-breaking and narrow spaces to standard spaces
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F]/g, " ")
    // Clean up trailing and multiple spaces on each line
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .trim();
}
