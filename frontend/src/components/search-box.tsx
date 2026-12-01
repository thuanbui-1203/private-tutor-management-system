'use client';
/**
 * The search of the admin lists (docs/11 S1): the server searches, 300 ms after the last key, and
 * the box sits top-right, outside the table, on the same row as the filters (which go left).
 */
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';

/** `value`, once it has not changed for `ms` milliseconds. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function SearchBox({
  value,
  onChange,
  label = 'Tìm kiếm',
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
}) {
  return (
    <label className="search-box">
      <span className="sr-only">{label}</span>
      <Search size={16} aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={value}
        maxLength={100}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/** Filters on the left, the search box on the right, wrapping on a phone. */
export function ListToolbar({
  filters,
  search,
}: {
  filters?: React.ReactNode;
  search: React.ReactNode;
}) {
  return (
    <div className="list-toolbar">
      <div className="list-toolbar-filters">{filters}</div>
      <div className="list-toolbar-search">{search}</div>
    </div>
  );
}
