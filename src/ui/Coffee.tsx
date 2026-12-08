import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon.js";
import { SPONSORS_URL, SUPPORT_URL } from "./feedback.js";
import { SUPPORT_LINE } from "./words.js";

/**
 * The top bar's "Buy me a coffee": a small icon button. A click opens a popover with two buttons, Buy me
 * a coffee and GitHub Sponsors, each opening in a new tab; Escape or a click outside closes it.
 */
export function CoffeeButton() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener("keydown", onKey);
    addEventListener("mousedown", onDown);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("mousedown", onDown);
    };
  }, [open]);

  return (
    <span className="coffee-wrap" ref={box}>
      <button className={`iconbtn coffee-btn ${open ? "on" : ""}`} aria-haspopup="dialog" aria-expanded={open}
        title="Buy me a coffee" aria-label="Buy me a coffee" onClick={() => setOpen(!open)}>
        <Icon name="coffee" size={18} />
      </button>
      {open && (
        <div className="coffee-pop" role="dialog" aria-label="Buy me a coffee">
          <p>{SUPPORT_LINE}</p>
          <div className="coffee-go">
            <a className="btn small" href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>Buy me a coffee</a>
            <a className="btn small ghost" href={SPONSORS_URL} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>GitHub Sponsors</a>
          </div>
        </div>
      )}
    </span>
  );
}
