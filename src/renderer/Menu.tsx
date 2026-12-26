// The one menu shown by state: a button and its list. Tabs with a menu, grouped views, and the top bar's ⋯ all use it,
// so arrow keys, Escape, an outside click and where the focus goes are the same everywhere. How a menu looks is the menu
// template in layout.css (U141). A menu whose rows are not simple choices stays a `<details>` with a `.menu` inside.
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { useDismiss } from "./menu-dismiss";

export type MenuChoice = {
  id: string;
  label: ReactNode;
  /** Whether this one is on. Set on some rows only, those are a choice and the rest are actions. */
  current?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Set where another element points at the row (a tab panel's `aria-labelledby`). */
  htmlId?: string;
  run: () => void;
};

export function MenuButton({ label, choices, children, className, listClassName, buttonProps, choice = false }: {
  /** What the list is, for a screen reader. */
  label: string;
  choices: MenuChoice[];
  /** The button's own words. */
  children: ReactNode;
  className?: string;
  /** Places the list; it never restyles it. */
  listClassName?: string;
  buttonProps?: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick">;
  /** One of the rows is always on (views, tabs), so rows are announced as a choice. */
  choice?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const rows = () => [...(root.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? [])];
  useEffect(() => { if (open) (rows().find((row) => row.getAttribute("aria-checked") === "true") ?? rows()[0])?.focus(); }, [open]);
  useDismiss(root, open, () => { const inside = root.current?.contains(document.activeElement); setOpen(false); if (inside) button.current?.focus(); });
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const list = rows();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const to = event.key === "Home" ? 0 : event.key === "End" ? list.length - 1 : (at + (event.key === "ArrowDown" ? 1 : list.length - 1)) % list.length;
    list[to]?.focus();
  }
  return <div className={className} ref={root} onKeyDown={onKeyDown}>
    <button ref={button} type="button" {...buttonProps} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{children}</button>
    {open && <div className={`menu${listClassName ? ` ${listClassName}` : ""}`} role="menu" aria-label={label}>
      {choices.map((item) => <button key={item.id} id={item.htmlId} type="button" role={choice || item.current !== undefined ? "menuitemradio" : "menuitem"} aria-checked={choice || item.current !== undefined ? Boolean(item.current) : undefined} className={`menu-item${item.danger ? " is-danger" : ""}`} disabled={item.disabled}
        onClick={() => { setOpen(false); button.current?.focus(); item.run(); }}>{item.label}</button>)}
    </div>}
  </div>;
}
