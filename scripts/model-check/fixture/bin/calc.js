#!/usr/bin/env node
import { add } from "../src/calc.js";

const [command, a, b] = process.argv.slice(2);
if (command === "add") console.log(add(Number(a), Number(b)));
else {
  console.error("usage: calc add <a> <b>");
  process.exit(1);
}
