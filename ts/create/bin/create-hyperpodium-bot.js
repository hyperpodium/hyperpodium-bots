#!/usr/bin/env node
import { nextSteps, parseArgs, scaffold } from "../lib.js";

try {
  const { name, template, lang } = parseArgs(process.argv.slice(2));
  scaffold({ name, template, lang });
  console.log(nextSteps(name, template, lang));
} catch (e) {
  console.error(`error: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
