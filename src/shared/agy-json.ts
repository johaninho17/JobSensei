// Agy's JSON replies (U156): the reply is one JSON object, but Agy sometimes wraps it in a code fence or adds a line
// after it. The app reads the first complete object and ignores the rest, so a stray line never fails a review.

/** Parses the first complete JSON object in Agy's reply. Throws when there is none. */
export function parseAgyJson(reply: string): unknown {
  const body = reply.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
  try { return JSON.parse(body); } catch (error) {
    const start = body.indexOf("{");
    if (start < 0) throw error;
    let depth = 0;
    let inString = false;
    for (let at = start; at < body.length; at += 1) {
      const char = body[at];
      if (inString) { if (char === "\\") at += 1; else if (char === "\"") inString = false; continue; }
      if (char === "\"") inString = true;
      else if (char === "{") depth += 1;
      else if (char === "}" && --depth === 0) return JSON.parse(body.slice(start, at + 1));
    }
    throw error;
  }
}
