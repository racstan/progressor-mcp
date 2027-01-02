# Questions

## Do I have to learn anything to use it?

No. You talk to your AI as you normally would. Progressor gives your AI the tools to plan and keep track, and the dashboard shows you what it's doing. There are a few [commands](using.md#the-commands) if you want shortcuts, but plain words work just as well.

## Which AI apps does it work with?

Any app that supports MCP servers: Claude Code (in a terminal, an editor or the Claude desktop app's Code tab), Claude Desktop, VS Code with GitHub Copilot, Cursor, Windsurf, Codex and many others. See [Setup for your app](apps.md).

## Does it cost anything, or send my code anywhere?

Progressor is free for personal and other noncommercial use (PolyForm Noncommercial 1.0.0). Using it in or for a business, or selling, hosting or building a product on it, needs a commercial license from the author: [ask for one](https://github.com/racstan/progressor-mcp/issues/new?template=commercial_license.yml). It runs on your computer and keeps the plan in your project's `.progressor` folder. It doesn't send your code or your plan anywhere: the dashboard is served from your own computer and can't be reached from others unless you turn that on. Your AI app works as it always does. The few things that do go over the internet are listed in [What leaves my computer?](#what-leaves-my-computer).

## What leaves my computer?

Your plan, your code and your project's names and folders stay on your computer. Only these go over the network, and each one can be switched off under **Settings › Features**:

| What | When | What is sent, and where | Off by default? |
| --- | --- | --- | --- |
| **Update check** | at most once a day | An ordinary request to npm (`registry.npmjs.org`) for the newest Progressor version number. Nothing about you or your projects. | No: on, switch it off with *Update check* |
| **Phone notifications** | only once you set them up | A short message to your ntfy server (ntfy.sh unless you choose another) when your AI asks something or a Goal is finished. It includes the Goal's title unless you untick that in Settings › Notifications. | Yes |
| **Webhooks** | only once you add an address | A short JSON message to each address you add in Settings › Notifications › Webhooks when the events you picked happen: the event, the project's and Goal's names and IDs, the Task's title for a Task started, and a link to your dashboard. See [Webhooks](webhooks.md). | Yes |
| **Plan sync** | only once you connect it | Your plans, written to the folder you pick (your cloud app uploads it), or pushed with git to *your own* private GitHub repository. | Yes |
| **Pull requests and CI checks** | while a project uses git | `git` and GitHub's `gh` (or your Gitea's web API) asked about the pull requests and checks for your own commits, with your own login. Nothing new is uploaded. | No: on, switch it off with *Pull requests and CI checks* |
| **Usage insights** | only once you turn it on, at most once a week | An anonymous count: the Progressor version, the operating system (windows, macos or linux), which AI apps connected, which features are on, and how many Goals and Tasks were finished in the last 7 days. **Never** project names, paths, file names, titles, messages or any other text. Settings › Advanced › Usage insights shows exactly what would be sent before you turn it on. No destination is set yet in this version, so nothing is sent even when it is on. | Yes |

The dashboard on your network (Settings › Connections) sends nothing anywhere, but while it is on, devices on your network that you sign in can open the dashboard.

## Does it slow my AI down?

Barely. Your AI makes a quick call to Progressor when it starts or finishes a task. In Claude Code, a one-line reminder of the current task is added to a message only when something changed since the last one.

## What's the difference between a goal and a task?

A **goal** is something you want, such as *"Contact form"*, with a sentence saying what finished looks like (its **Done when** line). **Tasks** are the pieces of work your AI does to get there, in order. See [Using Progressor](using.md).

## What's a Detour?

When your AI has to do something that isn't the current task, such as fixing a broken test first, it says so and gives a reason, instead of drifting off quietly. That's a Detour. See [Detours](using.md#detours).

## Can I edit the plan myself?

Ask your AI to change it: *"Add a task to send a copy to the customer."* The plan files are plain text, so you can read them, but leave the editing to your AI: it keeps them in the right shape, and the dashboard reads them.

## Is my plan private? Should I commit the `.progressor` folder?

Your plan is private by default. It is a set of plain markdown files in your project's `.progressor/` folder, on your computer, and nothing is sent anywhere. When Progressor starts a plan, it puts a `.gitignore` in that folder that keeps the whole plan out of git, so it doesn't end up in your project's history or on GitHub.

Sharing it is up to you. Committing the plan keeps the history of how the project was built, and lets everyone working on it (people and AIs, on any computer) see the same plan. To share it, just ask your AI: *"Share the Progressor plan with the team."*, or choose it on the dashboard under Settings › Connections › Share with your team. Ask again to make it private. What you write to your AI on the dashboard, its screenshots, cost and the plan's history stay out of git either way. See [Sharing a plan with your team](teams.md).

Projects that had a plan before version 1.0.0 are left as they were.

## Can two AI chats work on the same project?

Yes, on different goals. Each chat works on one goal at a time, and Progressor stops two chats from working on the same goal at once.

## Can my AI update another project's plan?

Yes, if that project already uses Progressor. When work in one project is for another one (say a chat in your app releases a library it uses), your AI can record it in the library's plan without a chat there. Those changes show an **Updated from** tag with the project they came from, and the AI in that project is told about them. A goal that a chat in that project is working on only takes notes from outside.

## What happens when my AI's conversation runs out of room?

When an AI's conversation gets long, the app summarises it, and the AI forgets details. Progressor keeps the plan outside the conversation, so the plan is never lost. In Claude Code the AI picks it up again after the summary by itself; in other apps, say *"use Progressor"* if it seems to have lost track. A new conversation picks it up too: say *"use Progressor"* or *"carry on"*.

## I closed the chat halfway. Is the work lost?

No. The goal is paused, with every finished task still ticked. Open a chat in the same project and say *"carry on"*.

## Can I see all my projects at once?

Yes. The dashboard lists every project you've used Progressor in: pick **🗂 All projects** at the top of the sidebar. See [The dashboard](dashboard.md).

## How do I update or remove it?

See [Updating and removing](updating-and-removing.md).
