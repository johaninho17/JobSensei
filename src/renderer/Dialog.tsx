// Every window over the page (U229): the backdrop, the frame, and Escape. Tab stays inside, and closing
// gives the focus back to what opened it: dialog-focus.ts does both for every window. A click outside closes only a dialog that says nothing can be lost.
// Questions with a yes and a no go through `askConfirm` (confirm.tsx), which draws itself with this.
import { useEffect, useId, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

export function Dialog({ title, label, onClose, onSubmit, size = "s", closeOnOutside = false, role = "dialog", describedBy, className, actions, children }: {
  /** The heading, which also names the dialog. Leave it out only with `label`. */
  title?: ReactNode;
  label?: string;
  /** Escape, and with `closeOnOutside` a click beside it. A dialog that holds typed text asks first (`whenSaved`). */
  onClose: () => void;
  /** Makes the dialog a form; its main button is a submit button. */
  onSubmit?: () => void;
  size?: "s" | "m" | "l";
  closeOnOutside?: boolean;
  role?: "dialog" | "alertdialog";
  describedBy?: string;
  className?: string;
  /** The buttons at the bottom right, the main one last. */
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement & HTMLFormElement>(null);
  const titleId = useId();
  useEffect(() => {
    // A field or button with autoFocus has it already.
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true });
  }, []);
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); onClose(); return; }
  }
  const Box = onSubmit ? "form" : "div";
  return <div className="dialog-backdrop" role="presentation" onKeyDown={onKeyDown} onMouseDown={(event) => { if (closeOnOutside && event.target === event.currentTarget) onClose(); }}>
    <Box ref={box} className={`dialog is-${size}${className ? ` ${className}` : ""}`} role={role} aria-modal="true" aria-label={label} aria-labelledby={title ? titleId : undefined} aria-describedby={describedBy} tabIndex={-1} {...(onSubmit ? { onSubmit: (event: FormEvent) => { event.preventDefault(); onSubmit(); } } : {})}>
      {title && <h2 id={titleId}>{title}</h2>}
      {children}
      {actions && <div className="dialog-actions">{actions}</div>}
    </Box>
  </div>;
}
