import { useEffect, useRef, useState } from 'react';

/** Shared search lifetime for the owner-scoped contact and company directories. */
export function useDirectorySearch() {
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onSearch = (value: string) => {
    setInput(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setSearch(value.trim().slice(0, 200));
      setOffset(0);
    }, 300);
  };
  const reset = () => {
    clearTimeout(timer.current);
    setInput('');
    setSearch('');
    setOffset(0);
  };
  return { input, search, offset, setOffset, onSearch, reset };
}
