# Keeping your plans the same on every computer

If you work on the same projects from more than one computer (say a Windows desktop and a Linux laptop), Progressor can keep every project's plan the same on all of them. It does this through **a folder your computers already share**: one that Dropbox, OneDrive, MEGA, Proton Drive, Google Drive, Nextcloud, Syncthing or a network drive keeps on each of them. Progressor needs no account and no sign-in for it.

It is **off until you turn it on**, and nothing else changes when it is off.

This is for *your own* computers. To share a plan with the other people on a project, through the project's own git repository, see [Sharing a plan with your team](teams.md).

## Turn it on

1. Install the cloud app you like on each computer and sign in to it there. Any app that keeps a real folder on your disk will do.
2. In Progressor, open **Settings › Connections › Sync**. It lists the apps' folders it found; press **Use Dropbox** (or the one you have), or type another folder's path.
3. Do the same on each of your other computers, with that computer's copy of the same folder.

Or ask your AI: *"Turn on plan sync through my Dropbox folder."* It runs `npx progressor-mcp sync folder <path>`; without a path the command uses the folder that already holds your plans, or lists the ones it found.

Progressor makes a folder called **Progressor plans** in it. Leave the files in there alone: they are packed copies, and your real plans stay in each project. There is no step per project: by default every project on the computer syncs (to pick only some, see below).

**Before you switch off or change to another system**, give the cloud app a moment to finish uploading; it shows when it is done. The same goes for Progressor's few seconds after a change.

The cloud app's company can read what is in that folder, unless the app encrypts it so that they can't (MEGA, Proton Drive) or there is no company in between (Syncthing).

### How it stays safe

Each computer writes only to its own part of the folder, so the cloud app never has two computers changing one file, which is what makes "conflicted copies". Files that are still arriving are waited for and checked, damaged ones are never used, and when the folder is missing (a drive that isn't connected, an app that isn't running) nothing is written or deleted.

## Or through GitHub

If you would rather use a **private GitHub repository** of yours, ask your AI to *"sync my plans through GitHub"*. It runs:

```
npx progressor-mcp sync connect
```

That command uses the [GitHub CLI](https://cli.github.com) (`gh`) to find your private repository called `progressor-plans`, or makes it the first time. If `gh` isn't installed or signed in, it says so: install it and run `gh auth login`, then try again. Prefer a repository you already have? Give it instead: `npx progressor-mcp sync connect your-name/your-repo` (or its full address). Do the same on each of your other computers.

### Moving from GitHub to a folder

Choose the folder as above, **on every computer**: one on GitHub and one on a folder don't see each other's changes. Your plans move over by themselves, including those of projects that aren't on this computer. The GitHub repository stays as it is; delete it yourself when you no longer want it.

## How a project is matched between computers

Each project is matched by its GitHub address (the `origin` remote; without one, or when it points to a server on your own computer, another remote such as `github`), so the same project in `C:\Work\app` on one computer and `~/code/app` on another shares one plan. A project with no GitHub address is matched by its folder name, and only when the two plans have a goal in common: two unrelated projects in folders of the same name stay apart, and Settings › Connections › Sync says so.

When a project gets a GitHub address later, its plan moves to that address by itself.

If a project's address differs between your computers, link it by hand from its folder: `npx progressor-mcp sync link github.com/your-name/app`.

**A project that has no plan on this computer yet gets it by itself**, when its folder's GitHub address matches a plan your other computers share. Progressor looks among your projects, the folders beside them, your Workspaces and the folders you have used Claude Code in. It never does this by folder name alone, and it leaves out projects you removed from the dashboard. The plan is kept out of the project's own git.

## A sync never deletes a plan

If a plan's files go missing on one computer, or the shared folder or plans repository is emptied or replaced, the next sync puts the plan back from the side that still has it. To stop using a plan on one computer, remove the project from the dashboard rather than deleting its `.progressor` folder.

The same goes for goals: when more than half of a plan's goals (three or more) are missing on one computer all at once, they are put back, not removed from the others.

What a sync changes in a plan is noted on the plan's **History** page first, on the computer where it is changed, so you can go back to before it.

A project you stop syncing and later sync again is compared with what it last had, so the newer changes made elsewhere are kept.

## What syncs, and what stays on this computer

| Syncs | Stays on this computer |
| --- | --- |
| Goals, tasks, decisions, notes, manual tests, your Project rules, its Project context and the Ideas |
| Archived goals, reports on tasks, handoffs | | The plan's history (for going back), cost and token counts, the last Health check |
| Your rules for every project | Settings, including your phone-notification token |
| | Messages with your AI and screenshots, **unless** you turn on *Sync messages and screenshots* in Settings › Connections › Sync |

## When it syncs

While Progressor or the background dashboard is running, it takes in other computers' changes when it starts and every few minutes (with a folder, within seconds of their arriving), and sends yours a few seconds after the plan changes. With no internet, changes wait and go through once you're back online. Run `npx progressor-mcp sync now` to sync at once.

## When two computers change the same thing

Changes to different goals, or different tasks of one goal, are both kept. If both computers added a new task or goal before they synced, both are kept, and one gets a new number or name (`login-2`).

A clash is when the *same* thing was changed on both computers before they synced. You choose how it is settled, in **Settings › Connections › Sync** or with a command, and the choice holds on all your computers (the later choice wins):

| Way | What happens | Command |
| --- | --- | --- |
| **Newest change wins** (the default) | The change made last is kept. | `npx progressor-mcp sync clashes newest` |
| **Main computer wins** | The main computer's change is kept. It wins **only the clashing item**: everything else, such as goals and tasks that exist only on another computer, is still merged. Where the main computer has not saved that file since your last sync, the newest wins. | `npx progressor-mcp sync clashes main` (run on the computer that should be main) |
| **Keep both** | The newer change stays and the other wording is added right after it as a new task, decision or note, ending in *(from laptop (Windows))*. For a goal's name or Done when, a note is added to the goal. In the Project context, the other lines are added below. Status and times are not copied; global rules and pictures use the newest. | `npx progressor-mcp sync clashes both` |

In every way, a thing removed on one computer and changed on another is kept.

### Use this one instead

The version that lost is saved, so nothing is lost. **Settings › Connections › Sync** lists the last 50 clashes, each with **Use this one instead**, which puts that version back and keeps the one it replaced, so you can swap again. From a terminal: `npx progressor-mcp sync clashes` lists them with their IDs, and `npx progressor-mcp sync use <id>` brings one back. The change is noted on the plan's History page first and reaches your other computers with the next sync. All clashes are also in `~/.progressor/sync-clashes.jsonl`.

## Choose which projects sync

By default every project syncs. To sync only some, use **Settings › Connections › Sync › Which projects sync** (choose *Only the ones ticked* and tick the projects), or ask your AI to do it from each project's folder:

- `npx progressor-mcp sync add` syncs this project. From "every project" it switches to *only this one*; run it in each project you want.
- `npx progressor-mcp sync remove` stops syncing this project. (Taking out the last chosen project is refused, because an empty choice would mean every project. Use `sync off` to stop everything.)
- `npx progressor-mcp sync all` goes back to every project.
- `npx progressor-mcp sync connect --only-this` turns sync on with just this project.

A project that isn't chosen is left completely alone: Progressor doesn't read, change or upload it, and what was already shared of it stays there as it is. Your rules for every project always sync. `sync status` shows which projects sync and whether this folder does.

If a project and its git worktrees (extra folders of the same repository) are all on the dashboard, they share one plan, and Progressor syncs the main folder's copy.

## The sync badge

While sync is on, a small grey badge sits in the top bar of the dashboard: *Synced 3 min ago*, *Syncing…*, *Offline · 2 waiting*, *Sync problem*, or *1 new clash* (a clash settled since you last opened Settings › Connections › Sync). Click it to open Settings › Connections › Sync. Problems are shown with a heavier border and bold text; in the Light theme they are amber.

## A project that doesn't sync

**Settings › Connections › Sync** and `npx progressor-mcp sync status` list the projects on this computer that are left out, with the reason and what to do, and the plans of your other computers whose project isn't on this one.

With a folder, a plan that is still on its way after ten minutes is said too: check that the cloud app is running on both computers.

If GitHub turns this computer down, both say so: run `gh auth login`, then `gh auth setup-git`, and sync again.

## Check it or turn it off

- **Settings › Connections › Sync** on the dashboard shows whether sync is on, the folder or repository, when it last synced and any problem.
- `npx progressor-mcp sync status` says the same in the terminal, and which plan the current folder is.
- `npx progressor-mcp sync off` turns it off on this computer. Your plans stay in each project as they are.
