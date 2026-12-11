// The notice at the bottom of Settings and Help: free for personal use, a licence for companies, Pro coming, beware of impostors.
import { FREE_NOTICE } from "./words.js";

export function FreeNotice() {
  return (
    <p className="free-notice" role="note">
      <strong>{FREE_NOTICE}</strong>
    </p>
  );
}
