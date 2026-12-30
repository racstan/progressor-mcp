# Keeping your plans the same on every computer

If you work on the same projects from more than one computer (say a Windows desktop and a Linux laptop), Progressor can keep every project's plan in one **private GitHub repository** of yours, so each computer shows the same goals and tasks.

It is **off until you turn it on**, and nothing else changes when it is off.

This is for *your own* computers. To share a plan with the other people on a project, through the project's own git repository, see [Sharing a plan with your team](teams.md).

## Turn it on

Ask your AI:

> Turn on plan sync for this computer.

It runs one command:

```
npx progressor-mcp sync connect
```

That command uses the [GitHub CLI](https://cli.github.com) (`gh`) to find your private repository called `progressor-plans`, or makes it the first time. If `gh` isn't installed or signed in, it says so: install it and run `gh auth login`, then try again.

Do the same on each of your other computers. There is no step per project: by default every project on the computer syncs (to pick only some, see below).

Prefer a repository you already have? Give it instead: `npx progressor-mcp sync connect your-name/your-repo` (or its full address).

## How a project is matched between computers

Each project is matched by its GitHub address (the `origin` remote; without one, or when it points to a server on your own computer, another remote such as `github`), so the same project in `C:\Work\app` on one computer and `~/code/app` on another shares one plan. A project with no GitHub address is matched by its folder name, and only when the two plans have a goal in common: two unrelated projects in folders of the same name stay apart, and Settings › Sync says so.

When a project gets a GitHub address later, its plan moves to that address by itself.

If a project's address differs between your computers, link it by hand from its folder: `npx progressor-mcp sync link github.com/your-name/app`.

**A project that has no plan on this computer yet gets it by itself**, when its folder's GitHub address matches a plan in the repository. Progressor looks among your projects, the folders beside them, your Workspaces and the folders you have used Claude Code in. It never does this by folder name alone, and it leaves out projects you removed from the dashboard. The plan is kept out of the project's own git.

## A sync never deletes a plan

If a plan's files go missing on one computer, or the plans repository is emptied or replaced, the next sync puts the plan back from the side that still has it. To stop using a plan on one computer, remove the project from the dashboard rather than deleting its `.progressor` folder.

The same goes for goals: when more than half of a plan's goals (three or more) are missing on one computer all at once, they are put back, not removed from the others.

What a sync changes in a plan is noted on the plan's **History** page first, on the computer where it is changed, so you can go back to before it.

A project you stop syncing and later sync again is compared with what it last had, so the newer changes made elsewhere are kept.

## What syncs, and what stays on this computer

| Syncs | Stays on this computer |
| --- | --- |
| Goals, tasks, decisions, notes, manual tests, your Project rules, its Project context and the Ideas |
| Archived goals, reports on tasks, handoffs | | The plan's history (for going back), cost and token counts, the last Health check |
| Your rules for every project | Settings, including your phone-notification token |
| | Messages with your AI and screenshots, **unless** you turn on *Sync messages and screenshots* in Settings › Sync |

## When it syncs

While Progressor or the background dashboard is running, it fetches other computers' changes when it starts and every few minutes, and sends yours a few seconds after the plan changes. With no internet, changes wait and go through once you're back online. Run `npx progressor-mcp sync now` to sync at once.

## When two computers change the same thing

Changes to different goals, or different tasks of one goal, are both kept. If both computers added a new task or goal before they synced, both are kept, and one gets a new number or name (`login-2`).

A clash is when the *same* thing was changed on both computers before they synced. You choose how it is settled, in **Settings › Sync** or with a command, and the choice holds on all your computers (the later choice wins):

| Way | What happens | Command |
| --- | --- | --- |
| **Newest change wins** (the default) | The change made last is kept. | `npx progressor-mcp sync clashes newest` |
| **Main computer wins** | The main computer's change is kept. It wins **only the clashing item**: everything else, such as goals and tasks that exist only on another computer, is still merged. Where the main computer has not saved that file since your last sync, the newest wins. | `npx progressor-mcp sync clashes main` (run on the computer that should be main) |
| **Keep both** | The newer change stays and the other wording is added right after it as a new task, decision or note, ending in *(from laptop (Windows))*. For a goal's name or Done when, a note is added to the goal. In the Project context, the other lines are added below. Status and times are not copied; global rules and pictures use the newest. | `npx progressor-mcp sync clashes both` |

In every way, a thing removed on one computer and changed on another is kept.

### Use this one instead

The version that lost is saved, so nothing is lost. **Settings › Sync** lists the last 50 clashes, each with **Use this one instead**, which puts that version back and keeps the one it replaced, so you can swap again. From a terminal: `npx progressor-mcp sync clashes` lists them with their IDs, and `npx progressor-mcp sync use <id>` brings one back. The change is noted on the plan's History page first and reaches your other computers with the next sync. All clashes are also in `~/.progressor/sync-clashes.jsonl`.

## Choose which projects sync

By default every project syncs. To sync only some, use **Settings › Sync › Which projects sync** (choose *Only the ones ticked* and tick the projects), or ask your AI to do it from each project's folder:

- `npx progressor-mcp sync add` syncs this project. From "every project" it switches to *only this one*; run it in each project you want.
- `npx progressor-mcp sync remove` stops syncing this project. (Taking out the last chosen project is refused, because an empty choice would mean every project. Use `sync off` to stop everything.)
- `npx progressor-mcp sync all` goes back to every project.
- `npx progressor-mcp sync connect --only-this` turns sync on with just this project.

A project that isn't chosen is left completely alone: Progressor doesn't read, change or upload it, and anything of it already in the repository stays there as it is. Your rules for every project always sync. `sync status` shows which projects sync and whether this folder does.

If a project and its git worktrees (extra folders of the same repository) are all on the dashboard, they share one plan, and Progressor syncs the main folder's copy.

## The sync badge

While sync is on, a small grey badge sits in the top bar of the dashboard: *Synced 3 min ago*, *Syncing…*, *Offline · 2 waiting*, *Sync problem*, or *1 new clash* (a clash settled since you last opened Settings › Sync). Click it to open Settings › Sync. Problems are shown with a heavier border and bold text; in the Light theme they are amber.

## A project that doesn't sync

**Settings › Sync** and `npx progressor-mcp sync status` list the projects on this computer that are left out, with the reason and what to do, and the plans in the repository whose project isn't on this computer.

If GitHub turns this computer down, both say so: run `gh auth login`, then `gh auth setup-git`, and sync again.

## Check it or turn it off

- **Settings › Sync** on the dashboard shows whether sync is on, the repository, when it last synced and any problem.
- `npx progressor-mcp sync status` says the same in the terminal, and which plan the current folder is.
- `npx progressor-mcp sync off` turns it off on this computer. Your plans stay in each project as they are.
