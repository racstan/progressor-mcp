# Importing a plan from Spec Kit, Taskmaster or a tasks.md

Planned already in another tool? Progressor can bring those goals and tasks in, so your AI carries on from
there. You see what would be added first, nothing changes until you say so, and goals already in the plan
are skipped, so importing twice adds nothing new.

- **On the dashboard:** open the project's **Board** and press **Import a plan**. Progressor finds what can be
  imported in the project's folder (or type a file or folder), shows the goals and tasks it would add, and
  **Add** adds them.
- **From your AI:** ask it to *"import the plan from Spec Kit"* (or Taskmaster, or tasks.md). It uses the
  `import_plan` tool: first to show you what would be added, then to add it.

The **Import a plan** switch under **Settings › Features** removes both.

## What is read, and what it becomes

| From | Where Progressor looks | Becomes |
| --- | --- | --- |
| [Spec Kit](https://github.com/github/spec-kit) | `specs/NNN-feature/tasks.md` (and that folder's `spec.md`) | One goal per feature, named from `spec.md`, with its *User description* as the goal's **Done when**. One task per `T001`-style line, with its phase and ID in the summary and the file paths in it as the task's files. |
| [Taskmaster](https://github.com/eyaltoledano/claude-task-master) | `.taskmaster/tasks/tasks.json` (or the older `tasks/tasks.json`), every tag | One goal per Taskmaster task (its description as **Done when**), its subtasks as the goal's tasks, its dependencies as goals it waits on. Cancelled tasks are left out. |
| A checklist | `tasks.md` | One goal per `##` section (items above the first one go in a goal named after the `#` heading). Each `- [ ]` item is a task; items nested under one go in its summary. |

Ticked items (`[x]`, or `done` in Taskmaster) come in as done. A goal whose tasks are all done comes in
finished. Estimates aren't in those files, so your AI adds them as it starts.
