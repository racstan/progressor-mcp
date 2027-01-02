# Sharing a plan with your team

A Progressor plan is private by default: it lives in your project's `.progressor/` folder, and a line that is just `*` in `.progressor/.gitignore` keeps all of it out of git. You can choose to share it instead, so everyone who works on the project (people and their AIs) sees the same Goals, Tasks and Project rules.

## Share it

Pick one:

- Ask your AI: *"Share the Progressor plan with the team."* It uses its `share_plan` tool.
- On the dashboard, open the project, then **Settings › Connections › Share with your team** and choose **Share the plan with your team**.

Either way Progressor rewrites `.progressor/.gitignore`: the `*` line goes, and each person's own folders stay listed (see below). Then commit the plan on its own:

```
git add .progressor
git commit -m "Share the Progressor plan"
```

Teammates get it with `git pull`. To make it private again, ask your AI or pick **Keep the plan on this computer**. If git already tracks plan files, stop tracking them (the files stay on your computer) with `git rm -r --cached .progressor` and commit that.

The choice is stored in `.progressor/.gitignore`, not in your own settings, so it travels with the project. That's also why the section has no Reset button, and **Reset all settings** leaves it as it is.

## What stays personal

Even in a shared plan, these folders in `.progressor/` stay on each person's computer and out of git:

| Folder | What it holds |
| --- | --- |
| `talk/` | Messages, questions and answers between you and your AI on the dashboard |
| `pictures/` | Screenshots and recordings your AI shows you |
| `attachments/` | Files you attach to Ideas |
| `cost/` | How many tokens each Goal used, counted on your computer |
| `history/` | The plan's history, for undoing changes |
| `checkup/` | The last Health check |
| `backups/` | Copies of the plan from before a Progressor update changed it |

Files being saved at that moment (`*.tmp`) are left out too. Everything else is shared: the Roadmap, each Goal's plan file with its Tasks, decisions, notes and Manual tests, Project rules, Project context, Handoffs, Milestones, Risks, Ideas and the archive of finished Goals. Lines your team adds to `.progressor/.gitignore` of its own are kept when you switch.

## A teammate who has the setup but no plan

If the project's setup is in git (its `.mcp.json` or `.claude/settings.json` starts Progressor) but the plan isn't, a teammate who opens it gets no errors. At the start of each chat their AI is told, once, that there is no plan on their computer yet, that this is normal, and how to go on: start their own plan with a first Goal, or ask whoever has the team's plan to share it and then `git pull`. `get_status` says the same.

## Two people working at once

Each chat claims the Goal it works on, and a claim records the computer it was made on, so two teammates' AIs don't work on the same Goal. A claim made on someone else's computer counts as let go once its Goal's plan has gone a while without a change (Settings › Goals › Goals held by a closed chat). Merge conflicts in plan files are plain markdown: keep both sides' lines.

## Sharing and plan sync are different

- **Sharing with your team** puts the plan in the project's own git repository, for everyone who works on the project.
- **[Plan sync](sync.md)** keeps *your* plans the same on *your* computers, through a folder such as Dropbox's or a private GitHub repository of your own. It works whether or not a plan is shared, and it is off until you turn it on.

You can use either, both or neither. Turn the sharing feature off entirely under **Settings › Features › Share with your team**; the plan then stays as it is.
