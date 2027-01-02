/**
 * For a form's tests: what a screen reader reads out with `input` each time focus lands on it, its
 * description at that moment. A message that shows only after focus has moved isn't in it.
 */
export function readOnFocus(input: HTMLElement): string[] {
  const read: string[] = [];
  input.addEventListener("focus", () => {
    const ids = input.getAttribute("aria-describedby")?.split(" ") ?? [];
    read.push(ids.map((id) => document.getElementById(id)?.textContent).join(" "));
  });
  return read;
}
