"use client";

/**
 * Activity Toolbar Component
 *
 * Status filter chips (same look as the app's list screens) plus a search box for an activity list.
 *
 * @module components/activities/ActivityToolbar
 */

import { IoSearch } from "react-icons/io5";

/**
 * @param {Object} props
 * @param {{ id: string, label: string }[]} [props.filters] - Status pills (omit for none)
 * @param {string} [props.activeFilter]
 * @param {(id: string) => void} [props.onFilter]
 * @param {string} props.query
 * @param {(value: string) => void} props.onQuery
 * @param {string} props.placeholder
 * @returns {JSX.Element}
 */
export default function ActivityToolbar({
  filters = [],
  activeFilter,
  onFilter,
  query,
  onQuery,
  placeholder,
}) {
  return (
    <div className="act-toolbar">
      {filters.length > 0 ? (
        <div className="act-pills" role="tablist" aria-label="Filter by status">
          {filters.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeFilter === id}
              className={`act-pill${activeFilter === id ? " is-active" : ""}`}
              onClick={() => onFilter?.(id)}
            >
              {label}
            </button>
          ))}
        </div>
      ) : (
        <span />
      )}

      <label className="act-search">
        <IoSearch size={16} aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
        />
      </label>
    </div>
  );
}
