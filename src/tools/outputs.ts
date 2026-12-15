// The structured answers (structuredContent) of the main tools and their output schemas. The text
// answer stays the same beside them, for apps that only read text. Keep these small: some apps send
// output schemas to the AI too.
import * as z from "zod";
import type { Task } from "../planFile.js";
import type { FoundItem, OpenGoal, Status } from "../project.js";

const taskOut = z.object({
  ref: z.string(),
  id: z.string(),
  title: z.string(),
  status: z.string(),
  estimate_minutes: z.number().optional(),
});

/** What the Task tools answer with: the Tasks they changed or added. */
export const tasksOutput = { tasks: z.array(taskOut) };

export const taskData = (t: Task): z.infer<typeof taskOut> => ({
  ref: t.ref ?? "",
  id: t.id ?? "",
  title: t.title,
  status: t.status,
  ...(t.estimate !== undefined ? { estimate_minutes: t.estimate } : {}),
});

const taskBrief = z.object({ id: z.string(), title: z.string(), status: z.string() }).optional();
const brief = (t: Task | undefined) => (t ? { id: t.id ?? "", title: t.title, status: t.status } : undefined);

/** get_status: where this Session's work stands. */
export const statusOutput = {
  project_folder: z.string(),
  dashboard: z.string().optional(),
  held: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      status: z.string(),
      done: z.number(),
      total: z.number(),
      current_task: taskBrief,
      next_task: taskBrief,
      detour: z.string().optional(),
    }),
  ),
  /** Only while this Session holds no Goal: every open Goal by state (done ones left out). */
  open_goals: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        state: z.string(),
        current_task: taskBrief,
        next_task: taskBrief,
      }),
    )
    .optional(),
};

export const openGoalsData = (open: OpenGoal[]) =>
  open.map((g) => ({
    id: g.id,
    title: g.title,
    state: g.state,
    ...(g.current ? { current_task: brief(g.current) } : {}),
    ...(g.next ? { next_task: brief(g.next) } : {}),
  }));

export const heldData = (held: Status[]) =>
  held.flatMap((s) =>
    s.goal
      ? [
          {
            id: s.goal.id,
            title: s.goal.title,
            status: s.goal.status,
            done: s.done,
            total: s.total,
            ...(s.currentTask ? { current_task: brief(s.currentTask) } : {}),
            ...(s.nextTask ? { next_task: brief(s.nextTask) } : {}),
            ...(s.openDetour ? { detour: s.openDetour.title } : {}),
          },
        ]
      : [],
  );

/** get_item: each ref looked up, or its error. */
export const itemsOutput = {
  items: z.array(
    z.object({
      ref: z.string(),
      kind: z.string().optional(),
      title: z.string().optional(),
      status: z.string().optional(),
      file: z.string().optional(),
      line: z.number().optional(),
      error: z.string().optional(),
    }),
  ),
};

export const itemData = (found: FoundItem) => {
  const item = found.item as { title?: unknown; status?: unknown; text?: unknown };
  const title = typeof item.title === "string" ? item.title : typeof item.text === "string" ? item.text : undefined;
  return {
    ref: found.ref,
    kind: found.kind,
    ...(title !== undefined ? { title } : {}),
    ...(typeof item.status === "string" ? { status: item.status } : {}),
    file: found.file,
    line: found.line,
  };
};
