// The Manual tests page's answer from the dashboard server, with the lists an older server leaves out
// filled in. The page is rebuilt by `npm run build` while a dashboard started earlier keeps serving
// it from its older server code, so the page must not crash on a field that server never sends.
import type { BacklogView } from "../dashboard/routes/backlog.js";

export function backlogFromHub(v: BacklogView): BacklogView {
  return { ...v, goals: v.goals ?? [], tryNow: v.tryNow ?? [] };
}
