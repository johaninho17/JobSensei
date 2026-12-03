// A help article on the page canvas (#316, ledger U140 rule 3): no document sheet, UI-font headings, and a left rail
// with the pages and the current page's sections, like a product's docs site. The text stays in docs/app/*.md (U60).
import { useMemo } from "react";
import { markdownHtml } from "./markdown";

export type DocSection = { id: string; title: string };

/** The page's `##` sections, with the ids markdownHtml gives its headings. */
export function docSections(markdown: string): DocSection[] {
  return [...markdown.matchAll(/^##\s+(.+)$/gm)].map((match) => {
    const title = match[1]!.replace(/[*`]/g, "").trim();
    return { id: `heading-${match[1]!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 54)}`, title };
  });
}

/** Runs of "**When:** …" lines become one label-value grid instead of bold-led paragraphs. */
export function factsHtml(html: string): string {
  const fact = /<p><strong>([^<]{1,30}):<\/strong>\s*([\s\S]*?)<\/p>/;
  const run = new RegExp(`(?:${fact.source}\\s*)+`, "g");
  return html.replace(run, (block) => {
    const rows = [...block.matchAll(new RegExp(fact.source, "g"))].map((match) => `<div><dt>${match[1]}</dt><dd>${match[2]}</dd></div>`);
    return `<dl class="doc-facts">${rows.join("")}</dl>`;
  });
}

function jump(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function DocArticle<T extends string>({ text, label, pages, current, onPage }: {
  text: string; label: string;
  /** The Docs pages; without them the rail lists only this page's sections. */
  pages?: ReadonlyArray<{ id: T; label: string }>; current?: T; onPage?: (id: T) => void;
}) {
  const html = useMemo(() => factsHtml(markdownHtml(text, [], { readable: true })), [text]);
  const sections = useMemo(() => docSections(text), [text]);
  const sectionLinks = sections.length > 1 && <ul className="doc-rail-sections">{sections.map((section) => <li key={section.id}><button onClick={() => jump(section.id)}>{section.title}</button></li>)}</ul>;
  return <div className="doc-layout">
    <nav className="doc-rail" aria-label={label}>
      {pages ? <ul className="doc-rail-pages">{pages.map((page) => <li key={page.id}>
        <button className={page.id === current ? "is-current" : ""} aria-current={page.id === current ? "page" : undefined} onClick={() => onPage?.(page.id)}>{page.label}</button>
        {page.id === current && sectionLinks}
      </li>)}</ul> : <><p className="doc-rail-title">On this page</p>{sectionLinks}</>}
    </nav>
    <article className="doc-article" dangerouslySetInnerHTML={{ __html: html }} />
  </div>;
}
