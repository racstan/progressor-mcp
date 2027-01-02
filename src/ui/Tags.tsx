// The tags on a Goal's Tasks and decisions, shown while Tagged notes is on (App.tsx provides that).
import { createContext, useContext } from "react";

export const TagsShown = createContext(false);

export function TagChips({ tags }: { tags: string[] | undefined }) {
  if (!useContext(TagsShown) || !tags?.length) return null;
  return (
    <span className="tag-chips">
      {tags.map((t) => <span key={t} className="tag-chip">{t}</span>)}
    </span>
  );
}
