// Every AI app the usage page counts besides Claude Code (which usage.ts reads), in the order it lists them.
import { codex } from "./codex.js";
import { gemini } from "./gemini.js";
import { kilo } from "./kilo.js";
import { opencode } from "./opencode.js";
import type { UsageApp } from "./types.js";

export const USAGE_APPS: UsageApp[] = [codex, opencode, gemini, kilo];
