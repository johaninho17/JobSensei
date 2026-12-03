// The posting as the user reads it in the app (#322, format plan C1): the title and the header facts the fetch or paste
// writes at the top of original_jd.md ("- **Company**: …", "- **Source URL**: …") repeat the job header and the
// Overview, so the reading view starts at the posting's own text and shows the source as one "View original posting"
// link. The file itself is unchanged; Edit still opens it whole.

/** Labels the fetch or paste writes as header facts. Any other label ends the header, so posting text is never cut. */
const HEADER_LABEL = /^(?:company|employer|role|title|job title|position|location|locations|job id|requisition id|req id|source|source url|url|job url|posted|posted on|date posted|department|team|employment type|job type|work setup|workplace type|remote type|time type|pay|compensation|salary)$/i;
const FACT = /^\s*(?:[-*•]\s*)?(?:\*\*)?([^*:]{2,30}?)(?:\*\*)?\s*:(?:\*\*)?\s*(.*)$/;
const URL_LABEL = /^(?:source|source url|url|job url)$/i;

export function postingReading(markdown: string): { body: string; sourceUrl: string | null } {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let index = 0;
  const skipBlank = () => { while (index < lines.length && !lines[index]!.trim()) index += 1; };
  skipBlank();
  if (/^#\s/.test(lines[index] ?? "")) index += 1;
  let sourceUrl: string | null = null;
  for (;;) {
    skipBlank();
    const match = FACT.exec(lines[index] ?? "");
    if (!match || !HEADER_LABEL.test(match[1]!.trim())) break;
    if (URL_LABEL.test(match[1]!.trim())) sourceUrl = match[2]!.match(/https?:\/\/[^\s)>\]]+/)?.[0] ?? sourceUrl;
    index += 1;
  }
  return { body: lines.slice(index).join("\n").trim(), sourceUrl };
}
