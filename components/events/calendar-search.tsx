"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { TextField } from "@/components/ui/form-fields";
import { QUERY_MAX, readCalendarChoices, readQuery } from "@/lib/events/calendar-params";

type CalendarSearchProps = {
  /** The search the calendar shows: the address's. */
  query: string;
  /** Takes the search for the address as someone types it, "" for none. */
  onSearch: (query: string) => void;
};

/**
 * The calendar's search box (decision 0041). It searches as someone types, like the venue
 * directory's. The address holds the search, but the box keeps its own text: Next.js passes a new
 * address on in a transition, so a box that showed the address would lose letters typed meanwhile.
 */
export function CalendarSearch({ query, onSearch }: CalendarSearchProps) {
  const box = useRef<HTMLInputElement>(null);
  const ready = useRef(false);

  // What was typed before the page was ready, when nothing listened to the box yet. Only once: when
  // someone leaves, Next.js keeps the page hidden with its box, and runs this again on their return.
  // A link they came back by says what to show then, not the text they left.
  const searchEarlyText = useEffectEvent(() => {
    if (ready.current) return;
    ready.current = true;
    const typed = readQuery(box.current?.value);
    if (typed !== query) onSearch(typed);
  });
  useEffect(() => searchEarlyText(), []);

  // Back, Forward and links change the address without the box, which then follows it. While
  // someone types, the address is ahead of `query`, and the box is left alone.
  useEffect(() => {
    const address = readCalendarChoices(new URLSearchParams(window.location.search));
    if (box.current && address.query === query && readQuery(box.current.value) !== query) {
      box.current.value = query;
    }
  }, [query]);

  return (
    <TextField
      ref={box}
      type="search"
      label="Search events by name, venue or town"
      defaultValue={query}
      maxLength={QUERY_MAX}
      onChange={(event) => onSearch(readQuery(event.target.value))}
      className="max-w-sm"
    />
  );
}
