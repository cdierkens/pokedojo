import type { ArchetypeProfileDoc } from "@pokedojo/db";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

interface ArchetypeSelectProps {
  readonly "aria-label"?: string;
  readonly id?: string;
  readonly onChange: (value: string) => void;
  readonly profiles: readonly ArchetypeProfileDoc[];
  readonly value: string;
}

export function ArchetypeSelect({ "aria-label": ariaLabel, id, onChange, profiles, value }: ArchetypeSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    if (!filter) return profiles;
    const lower = filter.toLowerCase();
    return profiles.filter(
      (p) =>
        p.variantName.toLowerCase().includes(lower) ||
        p.parentArchetype.toLowerCase().includes(lower) ||
        p.archetype.toLowerCase().includes(lower),
    );
  }, [profiles, filter]);

  const selectedProfile = useMemo(
    () => profiles.find((p) => p.archetype === value),
    [profiles, value],
  );

function profileLabel(profile: ArchetypeProfileDoc): string {
  const name = profile.variantName || profile.archetype;
  const parent = profile.parentArchetype || profile.archetype;
  return name !== parent ? `${name} (${parent})` : name;
}

function displayLabel(profile: ArchetypeProfileDoc | undefined, value: string): string {
  if (value === "") return "Select archetype...";
  if (!profile) return "Unknown";
  return profileLabel(profile);
}

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target;
      if (target instanceof Node && containerRef.current && !containerRef.current.contains(target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setFilter("");
      setHighlightedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [isOpen]);

  const selectItem = useCallback(
    (archetype: string) => {
      onChange(archetype);
      setIsOpen(false);
    },
    [onChange],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!isOpen) return;
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          setHighlightedIndex((prev) => Math.min(prev + 1, filtered.length - 1));
          break;
        case "ArrowUp":
          e.preventDefault();
          setHighlightedIndex((prev) => Math.max(prev - 1, 0));
          break;
        case "Enter":
          e.preventDefault();
          if (filtered[highlightedIndex]) {
            selectItem(filtered[highlightedIndex].archetype);
          }
          break;
        case "Escape":
          e.preventDefault();
          setIsOpen(false);
          break;
      }
    },
    [filtered, highlightedIndex, isOpen, selectItem],
  );

  return (
    <div className="relative" ref={containerRef}>
      <button
        aria-label={ariaLabel}
        className="w-full rounded-lg border border-border/50 bg-surface-raised px-4 py-2 text-left focus:border-brand focus:outline-none"
        id={id}
        onClick={() => setIsOpen(!isOpen)}
        type="button"
      >
        {displayLabel(selectedProfile, value)}
      </button>
      {isOpen && (
        <div className="absolute z-10 mt-1 w-full rounded-lg border border-border/50 bg-surface-raised shadow-lg">
          <input
            className="w-full border-b border-border/30 bg-transparent px-3 py-2 text-sm focus:outline-none"
            onChange={(e) => {
              setFilter(e.target.value);
              setHighlightedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Filter archetypes..."
            ref={inputRef}
            value={filter}
          />
          <ul className="max-h-60 overflow-y-auto py-1" role="listbox">
            {filtered.length === 0 ? (
              <li className="px-3 py-2 text-sm text-content-subtle">No matches</li>
            ) : (
              filtered.map((profile, idx) => (
                <li
                  aria-selected={idx === highlightedIndex}
                  className={`px-3 py-2 text-sm cursor-pointer ${
                    idx === highlightedIndex
                      ? "bg-brand/10 text-brand"
                      : "hover:bg-surface-sunken"
                  }`}
                  key={profile.archetype}
                  onClick={() => selectItem(profile.archetype)}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  role="option"
                >
                  <span>{profileLabel(profile)}</span>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
