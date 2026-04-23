import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MapPin, Loader2, AlertCircle } from 'lucide-react';
import { Input } from './ui/input';
import { cn } from '../lib/utils';
import api from '../services/api';

/**
 * City autocomplete. Calls /api/places/autocomplete (backend proxy) so the
 * Google Places key never touches the browser and we're insulated from the
 * legacy JS SDK's deprecation and referer-restriction pitfalls.
 */
export default function PlaceAutocompleteInput({
  value,
  onChange,
  placeholder,
  icon: Icon = MapPin,
  className,
  inputClassName,
  autoFocus = false,
  types = '(cities)',
}) {
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);

  const debounceRef = useRef(null);
  const requestIdRef = useRef(0); // increments per request so slow responses are dropped
  const wrapperRef = useRef(null);

  useEffect(() => {
    const handleClick = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Debounced GET; min length 2 matches backend behaviour.
  const fetchSuggestions = useCallback(async (input) => {
    if (!input || input.length < 2) {
      setSuggestions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const rid = ++requestIdRef.current;
    try {
      const { data } = await api.get('/places/autocomplete', {
        params: { input, types: Array.isArray(types) ? types[0] : types },
      });
      if (rid !== requestIdRef.current) return; // stale response

      setSuggestions(data.predictions || []);
      setError(null);
      setOpen(true);
      setHighlight(-1);
    } catch (e) {
      if (rid !== requestIdRef.current) return;
      setSuggestions([]);
      setError(e.response?.data?.error || 'Autocomplete unavailable. Type the city name manually.');
    } finally {
      if (rid === requestIdRef.current) setLoading(false);
    }
  }, [types]);

  const handleChange = (e) => {
    const v = e.target.value;
    onChange(v);
    setOpen(true);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchSuggestions(v), 250);
  };

  const handleSelect = (s) => {
    onChange(s.description);
    setSuggestions([]);
    setOpen(false);
    setHighlight(-1);
  };

  const handleKeyDown = (e) => {
    if (!open || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter' && highlight >= 0) {
      e.preventDefault();
      handleSelect(suggestions[highlight]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const showDropdown = open && (value?.length || 0) >= 2 && (loading || suggestions.length > 0 || error);

  return (
    <div ref={wrapperRef} className={cn('relative', className)}>
      <Icon className="w-5 h-5 text-muted-foreground absolute left-4 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
      <Input
        type="text"
        className={cn('pl-12 text-lg h-14', inputClassName)}
        placeholder={placeholder}
        value={value || ''}
        onChange={handleChange}
        onFocus={() => (value?.length || 0) >= 2 && setOpen(true)}
        onKeyDown={handleKeyDown}
        autoFocus={autoFocus}
        autoComplete="off"
      />
      {showDropdown && (
        <div className="absolute z-20 mt-1 w-full rounded-xl border border-border bg-popover shadow-lg overflow-hidden">
          {loading && suggestions.length === 0 && (
            <div className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" /> Searching…
            </div>
          )}
          {error && !loading && (
            <div className="flex items-start gap-2 px-4 py-3 text-xs text-amber-700 bg-amber-50">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {suggestions.map((s, i) => (
            <button
              key={s.place_id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleSelect(s)}
              onMouseEnter={() => setHighlight(i)}
              className={cn(
                'w-full text-left px-4 py-3 text-sm cursor-pointer border-t border-border/50 first:border-t-0 flex items-start gap-2',
                i === highlight ? 'bg-secondary' : 'bg-popover hover:bg-secondary'
              )}
            >
              <MapPin className="w-4 h-4 text-muted-foreground mt-0.5 flex-shrink-0" />
              <span>
                <span className="font-medium">{s.main_text}</span>
                {s.secondary_text && (
                  <span className="text-muted-foreground">, {s.secondary_text}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
