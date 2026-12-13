// Every AI app the usage page counts besides Claude Code (which usage.ts reads), in the order it lists them.
import { amp } from "./amp.js";
import { cline } from "./cline.js";
import { codex } from "./codex.js";
import { copilot } from "./copilot.js";
import { droid } from "./droid.js";
import { gemini } from "./gemini.js";
import { kilo } from "./kilo.js";
import { opencode } from "./opencode.js";
import { pi } from "./pi.js";
import { qwen } from "./qwen.js";
import type { UsageApp } from "./types.js";

export const USAGE_APPS: UsageApp[] = [codex, opencode, gemini, copilot, amp, droid, cline, kilo, qwen, pi];
