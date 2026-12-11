# Using Progressor

Once Progressor is set up, you don't operate it: your AI does. You keep talking to your AI as usual, and Progressor makes sure it plans, keeps track and tells you what's going on. This page explains what happens and what you'll see.

## Goals and steps

When you ask for something, your AI turns it into a **goal**, such as *"Contact form"*. A goal has:

- **Finished when**: one sentence on what done looks like, such as *"Visitors can send a message from the home page and it arrives by email."* Your AI checks its work against this before it calls the goal finished.
- **Steps**: the pieces of work in order, such as *"Add the form"*, *"Send the email"*, *"Show a thank-you message"*.

Your AI works through the steps and ticks each off when it's done. When every step is done and the work matches *Finished when*, it marks the goal finished and tells you in a sentence.

A project can have several goals. **Your goals** on the dashboard lists them all, in the order they'll be done.

## Helpers, waiting on you, decisions and notes

Your AI keeps a little more in the plan than a list of ticks, so that you can see what is going on:

- **Helpers.** Your AI may hand a step to a helper, another AI that works on it on the side. The step shows as **With a helper**. When your AI has looked over the helper's work and it holds up, the step is **Checked**. Once it's merged and out (shipped, installed or published) it's **Released**.
- **Following your git work.** Your AI doesn't have to mark steps by hand when you use git branches. Name a branch after its step (for example `t3-export`): while a helper chat works on that branch the step shows as **With a helper**, and once the branch is merged the step is marked done, with its commits.
- **Waiting on you.** If a step needs you, for example to try something out by hand, your AI marks it **Waiting on you** and tells you in the chat. The dashboard shows the goal in amber until you've done it, so you don't have to hunt for what's holding things up. When you're done, tell your AI and it carries on.
- **Decisions.** When a choice is made that's worth remembering (*"Sessions end after 30 minutes"*), your AI records it under the goal, so a later conversation doesn't reopen it.
- **Notes.** When your AI spots something along the way, such as a bug in a part it isn't working on, it adds a note to the goal that it belongs to and carries on with what it was doing. The note says where it was found, and your AI crosses it off when it's dealt with.
- **Things to try by hand.** When only you can test something, your AI adds it to the goal's *Things to try by hand* list instead of burying it in its chat summary. You mark each one on the dashboard: it works, it doesn't (type a few words and your AI gets a new step to fix it), or you won't test it. Your AI can't finish the goal while one is unmarked, unless you say to finish anyway.
- **Moving a step.** If a step turns out to belong to another goal, your AI moves it there: it keeps its title, details and progress, and the old goal shows it as cancelled, with where it went.
- **Several goals at once.** One conversation can work on more than one goal at the same time, for instance while a helper builds one and you try out another. The dashboard shows each goal's own status.

## How long things take

When your AI plans, it guesses how long each step will take, such as *45 minutes* or *2 hours*, and updates the guess when it learns more. It can also give a whole goal a rough time before the steps are worked out. Progressor records how long each step really took, from when the AI starts it or hands it to a helper until it's done; time while a step is set back to *To do* doesn't count. You see both side by side in the step's details (*Took 1 h 10 m, estimated 45 m*), which helps the AI guess better next time.

From those guesses, the order of your goals and how many helpers may work at once, the dashboard shows a rough schedule: what's running now, what comes next, and when each goal should be done. Steps without a guess are counted, not guessed: *(3 steps not estimated)*.

**How many helpers at once.** Running too many helpers at the same time can overload your computer and leave your AI more work to check and merge than it can keep up with. Tell your AI a limit, such as *"never more than 2 helpers at a time"*, and it saves it as a rule that holds the limit. It then hands out at most that many steps to helpers at once; if it ever goes over, it gets a warning saying so.

All of it shows on the dashboard: see [the dashboard](dashboard.md). You only mark your things to try by hand there; to change anything else, tell your AI.

## Work for another project

Sometimes the work in one project is really for another one: a chat in your app's project fixes and releases the library it uses, say. Your AI records that work in the other project's plan, without you opening a chat there: say *"Record that in the library's plan."* Only a project that already uses Progressor can be changed this way, and only through a goal no chat in that project is working on (a note can always be added).

Every change made that way is marked with the project it came from, and the dashboard shows it with an **Updated from** tag. The AI in the other project is told what changed the next time it looks at the plan.

## Hotfixes

A bug that has to be fixed before anything else, such as one a customer reported, is a **hotfix**. Paste the report on the dashboard's **Hotfixes** page, or tell your AI: *"Hotfix: checkout fails when the cart has a coupon."* The report is kept word for word.

A hotfix goes to the top of your goals, after any older hotfix, so the oldest bug is fixed first. It starts with two steps: a test that shows the bug, then the fix. Every AI chat working in the project is told it is waiting, at each step, until one takes it. That chat finishes the step it is on first, so no work is left half done.

Progressor keeps the plan only: it does not make branches or merge anything. How the fix reaches your users is up to you and your AI, as with any other work.

## Side trips

Sometimes your AI has to step off the plan: a test was already broken, something needs fixing first, or what it learned changes the plan. Instead of drifting off quietly, it declares a **side trip**, with the reason. On the dashboard it shows as a branch off the line.

A side trip ends in one of three ways:

- **Side trip done**: the AI fixed the thing and carried on with the plan as it was.
- **Back to the plan**: the AI went back to the plan, adding steps for what it found.
- **Plan changed**: what it found changed the plan, so the remaining steps were replaced with new ones. The old steps stay on the map, crossed out, if you choose to show **cancelled steps**.

## When the AI's conversation ends

AI conversations end, get too long, or get summarised to save space, and that's usually when an AI loses track. Progressor keeps the plan in your project, in a folder called `.progressor`, so the next conversation picks up exactly where the last one stopped. To carry on, open a chat and say *"carry on"*, or use **/progressor:next**.

If you close the chat in the middle of a goal, the dashboard says **AI stopped**. The goal waits, paused, until a chat picks it up again.

## What to say to your AI

You can use your own words for all of this:

| You want to… | Say something like… |
| --- | --- |
| Start something new | *"Let's add dark mode."* |
| See where things stand | *"Where are we?"* or **/progressor:status** |
| Carry on after a break | *"Carry on."* or **/progressor:next** |
| Plan without starting yet | *"Plan dark mode, but don't start."* or **/progressor:plan** |
| Change the plan | *"Skip the email step, and add a captcha instead."* |
| Put a goal off | *"Leave the contact form for now; work on dark mode first."* |
| Cancel a goal | *"We don't need the contact form any more."* |
| Check finished work | *"Review the contact form against what we wanted."* or **/progressor:review** |
| Get the dashboard link | *"Where's the dashboard?"* or **/progressor:dashboard** |

## Rules your AI keeps

When you tell your AI how you always want something done, such as *"always ask me before adding a new library"*, it saves that as a lasting rule in the plan. Every new conversation starts with your rules, so you don't have to repeat yourself. To change or drop one, just say so: *"You don't need to ask about libraries any more."*

Some rules matter more than others. If you say a rule must never be broken (*"never touch the billing code, no exceptions"*), your AI saves it as a **must** rule. It lists those first, tells its helpers about them too, and the dashboard marks them with a **Must** label. Anything you say more casually stays an ordinary rule, a preference.

## Important context

Each project has one **Important context** page. It holds your rules and the project's background: what the project is, key facts, where things live, and choices that hold for the whole project. Your AI writes it, keeps it short and reads all of it at the start of every conversation, so it doesn't have to work these things out again. You can read it on the dashboard. To change something, just tell your AI: *"Note that the dashboard always runs on port 4747."*

## What your AI does by itself

Your AI runs all of these on its own. You never have to do anything for them; each one has a section on the **Settings** page (the gear at the top right, or Settings in the sidebar) if you want to change how it works, and every section has **Reset this section**, with **Reset all settings to defaults** under About.

- **Undo for the plan.** Every change to the plan, by your AI or by you on the dashboard, is kept on the **History** page, with who made it and when. **Go back to before this** undoes it and everything after it, and going back can itself be undone. Your AI can do the same if you ask: *"undo the last change to the plan"*.
- **Steps linked to their commits and tests.** When a step is finished, Progressor notes the commits made for it, the branch and the test run behind it, and shows them on the step. If the step's files still have changes not saved in git, your AI is warned.
- **Estimates that learn.** Progressor compares how long steps really took with what your AI guessed, and adjusts the finish times it shows you. Your AI sees one line saying how far off its guesses have been, so it guesses better.
- **A check-up of the plan.** At the start of each conversation your AI looks the plan over once: mixed line endings, files left by a save that didn't finish, goals held by a conversation that has ended, steps finished without any record of their work, missing pictures. What is safe to repair is repaired (and can be undone from History); the rest is listed. The **Plan check-up** card on the Dashboard page shows the last result, with **Check now**.
- **Changelogs written from finished goals.** When it's time for a new version, your AI adds a **release goal**. It gathers the finished goals since the last release, their steps and decisions, and the commits since the last version, then writes the changelog entry and the new version number from them. It asks you before tagging or publishing anything.
- **Goals that wait on other goals.** A goal can wait on another one, here or in another project. It shows *Waits on …* on the dashboard, its expected finish starts after the other one's, and your AI is reminded if it starts it early.
- **Goals that come back.** Some work repeats: a weekly dependency check, a monthly clean-up. Your AI can make a goal come back every day, week, two weeks, month or on a weekday. When it's due, a fresh goal is added by itself, but never while the last one is still open. They're listed under **Goals that come back** on Project notes, where you can pause or stop one.
- **Phone notifications.** Turn on **Phone notifications** in Settings and install the free [ntfy](https://ntfy.sh) app to get a push when your AI asks a question, has something for you to try, finishes a goal, offers ways to go, or a bug report comes in. Pick a long, private topic name: anyone who knows it can read the messages.
- **Ways to go, to pick from.** For a big product or design choice, your AI offers 2 to 4 options on the goal page, with a line and a picture each and the one it recommends. You can pick one, ask for other options, or do nothing: after the wait in Settings it goes ahead with its own pick. If you pick another one later, it changes course.
- **Handoffs.** A handoff is a write-up of a stretch of work for whoever picks it up next: another AI conversation, a teammate, or you after a break. Your AI writes one after each release, and whenever you ask (*"write a handoff of this week"*, or **Ask for a handoff** on the Handoffs page, by dates or by the last few commits). They're kept on the **Handoffs** page.

Progressor is free. There is no paid version or subscription; anyone selling one is not us.

## The commands

Most apps list Progressor's commands when you type `/` in the chat. In Claude Code they look like `/progressor:status (MCP)`; other apps name them a little differently. You never need them, since plain words work just as well, but they're handy shortcuts:

| Command | What it does |
| --- | --- |
| **status** | Where things stand, in a few lines, what waits for you, and the dashboard link. |
| **next** | Carry on where the work was left. |
| **plan** | Plan something new with you, before starting. |
| **review** | Check finished work against what it should do, and say what's missing. |
| **dashboard** | Give you the dashboard link (and open it, in apps that have a browser). |
| **setup** | Set Progressor up in the folder you're in, if it's registered for all your projects. |

Some apps, Claude's among them, only accept plain words after a command: no links or formatting. If you have more to say, send the command on its own, and your AI asks you in the chat.

## Where the plan is kept

The plan is plain text inside your project, in the `.progressor` folder. You can keep it with your code (it shows how the project came together), share it with others, or leave it out. Don't edit those files yourself: your AI keeps them in order, and the dashboard reads them. If you want something changed, ask your AI.
