// One table for a person's lists (#800): the story bank, saved answers, bullets, what to work on, recordings, what is
// missing. It looks like the Jobs and Past lists. A row opens its details below it, one row at a time. Where the page is
// narrow a column marked `low` goes under its row with its name in front, so no fact is left out.
import type { ReactNode } from "react";

export type RowColumn<T> = {
  head: string;
  cell: (row: T) => ReactNode;
  /** Goes to its own named line under the row on a narrow page. */
  low?: boolean;
  /** The heading is for screen readers only (a column of buttons). */
  quiet?: boolean;
};

export function RowTable<T>({ label, className, columns, rows, id, openId = null, onOpen, opens, detail }: {
  label: string;
  /** Sets the column widths: `--cols` and `--cols-narrow` in layout.css. */
  className: string;
  columns: Array<RowColumn<T>>;
  rows: T[];
  id: (row: T) => string;
  openId?: string | null;
  /** A click on a row, or Enter on it. Leave out for a table whose rows only hold buttons. */
  onOpen?: (id: string) => void;
  /** Whether this row has anything to open; every row does when left out. */
  opens?: (row: T) => boolean;
  detail?: (row: T) => ReactNode;
}) {
  return <div className={`job-list row-table ${className}`} role="table" aria-label={label}>
    <div className="job-list-head row-table-row" role="row">
      {columns.map((column) => <span key={column.head} role="columnheader" className={column.low ? "is-low" : undefined}>{column.quiet ? <span className="sr-only">{column.head}</span> : column.head}</span>)}
    </div>
    {rows.map((row) => {
      const key = id(row);
      const canOpen = Boolean(onOpen) && (opens?.(row) ?? true);
      const expanded = openId === key;
      return <div key={key} role="rowgroup">
        <div role="row" className={`job-row row-table-row${expanded ? " is-selected" : ""}${canOpen ? " can-open" : ""}`} tabIndex={canOpen ? 0 : undefined} aria-expanded={canOpen ? expanded : undefined}
          onClick={canOpen ? (event) => { if (!(event.target as HTMLElement).closest("button, a, select, input, summary")) onOpen!(key); } : undefined}
          onKeyDown={canOpen ? (event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onOpen!(key); } } : undefined}>
          {columns.map((column) => <span key={column.head} role="cell" className={column.low ? "is-low" : undefined} data-label={column.low ? column.head : undefined}>{column.cell(row)}</span>)}
        </div>
        {expanded && detail && <div role="row" className="row-table-detail"><div role="cell">{detail(row)}</div></div>}
      </div>;
    })}
  </div>;
}

/** No value: a dash that a screen reader hears as words. */
export const NoValue = ({ says = "None" }: { says?: string }) => <span className="muted"><span aria-hidden="true">–</span><span className="sr-only">{says}</span></span>;
