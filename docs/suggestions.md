# Suggestions for later

Ideas that came up while working on Progressor and were set aside for now. Nothing here is planned yet.

## Use fewer tokens

Measured on 2026-11-11 (1.3.1), at about 4 characters per token:

| What the AI reads | Size | How often |
|---|---|---|
| Server instructions | ~900 tokens, plus the rules for everything (capped) | once per conversation |
| Status in a small project | ~200 tokens | start of a conversation, after compression |
| Status in Progressor's own project | ~1,400 tokens | same |
| Rules block for a helper | ~600 tokens | each helper brief |
| Reminder on each message | 1–2 lines, often nothing | each message |
| Tool definitions (34 tools) | ~9,280 tokens, measured 2026-12-11 (`node scripts/tool-sizes.mjs` after a build); the hints and output schemas add about 1,500 more in apps that pass them to the AI | at the start, in most apps |
| Another project's status | its open goals only; finished and cancelled ones are counted | when the AI looks at another project |

Already lean: tool descriptions were trimmed by about a third (12,770 to ~9,200 tokens, with a test keeping a budget), every status hides finished goals, the rules for everything are capped in the instructions (every hard rule, 10 others, 600 characters per context part), and the per-message reminder is tiny.

## Tell running AIs when a rule for everything changes

Changing a project's rule on the dashboard messages the AI working there, so it hears at its next step. Changing a rule for everything doesn't yet: a conversation already running only sees the change at its next status check (after compression, or in the next conversation). Send a one-line notice to every project with a conversation running when a rule or context for everything changes.
