import { useEffect } from "react";

/** Keeps the SPA tab title descriptive after client-side navigation. */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
