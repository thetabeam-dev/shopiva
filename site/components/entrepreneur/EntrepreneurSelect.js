"use client";

import { useEffect, useId, useRef, useState } from "react";
import "./entrepreneur-select.css";

/**
 * Modern replacement for native entrepreneur dashboard selects.
 * `onChange` receives `{ target: { value } }` so existing handlers keep working.
 */
export default function EntrepreneurSelect({
  id,
  value,
  onChange,
  options = [],
  ariaLabel,
  className = "",
  disabled = false,
  placement = "bottom",
  placeholder = "",
  invalid = false,
}) {
  const autoId = useId();
  const selectId = id || autoId;
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);
  const matched = options.find((option) => String(option.value) === String(value));
  const selected = matched || (!String(value ?? "") && placeholder ? null : options[0]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const choose = (nextValue) => {
    setOpen(false);
    if (String(nextValue) === String(value)) return;
    onChange?.({ target: { value: String(nextValue) } });
  };

  return (
    <div
      ref={rootRef}
      className={`entrepreneur-select${open ? " is-open" : ""}${placement === "top" ? " entrepreneur-select--top" : ""}${invalid ? " is-invalid" : ""}${className ? ` ${className}` : ""}`}
    >
      <button
        type="button"
        id={selectId}
        className="entrepreneur-select__button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={`entrepreneur-select__value${selected ? "" : " is-placeholder"}`}>{selected?.label ?? placeholder ?? "Select"}</span>
        <svg className="entrepreneur-select__chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <ul className="entrepreneur-select__menu" role="listbox" aria-labelledby={selectId}>
          {options.map((option) => {
            const isSelected = String(option.value) === String(selected?.value);
            return (
              <li key={String(option.value)} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`entrepreneur-select__option${isSelected ? " is-selected" : ""}`}
                  onClick={() => choose(option.value)}
                >
                  <span>{option.label}</span>
                  {isSelected ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                      <path d="M5 12l5 5L20 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export function shopsToSelectOptions(shops, shopRowId) {
  return (Array.isArray(shops) ? shops : []).map((shop, index) => {
    const id = shopRowId(shop);
    return {
      value: String(id ?? ""),
      label: shop?.name ?? shop?.Name ?? `Shop ${index + 1}`,
    };
  });
}
