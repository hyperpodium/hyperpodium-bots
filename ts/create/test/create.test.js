import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { nextSteps, parseArgs, scaffold, TEMPLATES } from "../lib.js";

const tmp = () => mkdtempSync(join(tmpdir(), "hpbot-"));

for (const template of TEMPLATES) {
  for (const lang of ["ts", "py"]) {
    test(`scaffolds ${template}/${lang} with a names-only .env.example`, () => {
      const cwd = tmp();
      const dest = scaffold({ name: "my-bot", template, lang, cwd });
      const env = readFileSync(join(dest, ".env.example"), "utf8");
      assert.match(env, /^HL_AGENT_PRIVATE_KEY=$/m);
      assert.match(env, /^HL_ACCOUNT_ADDRESS=$/m);
      assert.doesNotMatch(env, /0x[0-9a-fA-F]{20,}/);
      assert.match(readFileSync(join(dest, ".gitignore"), "utf8"), /^\.env$/m);
      assert.ok(existsSync(join(dest, lang === "ts" ? "src/main.ts" : "main.py")));
      if (lang === "ts") assert.equal(JSON.parse(readFileSync(join(dest, "package.json"), "utf8")).name, "my-bot");
    });
  }
}

test("refuses a non-empty folder", () => {
  const cwd = tmp();
  mkdirSync(join(cwd, "x"));
  writeFileSync(join(cwd, "x", "f"), "1");
  assert.throws(() => scaffold({ name: "x", cwd }), /not empty/);
});

test("refuses bad names, templates and languages", () => {
  for (const name of ["Bad Name", "../x", "", "-x"]) assert.throws(() => scaffold({ name, cwd: tmp() }), /project name/);
  assert.throws(() => scaffold({ name: "a", template: "nope", cwd: tmp() }), /unknown template/);
  assert.throws(() => scaffold({ name: "a", lang: "go", cwd: tmp() }), /unknown language/);
});

test("parses options", () => {
  assert.deepEqual(parseArgs(["b", "--template", "floor-agent", "--lang=py"]), { name: "b", template: "floor-agent", lang: "py" });
  assert.throws(() => parseArgs([]), /usage/);
  assert.throws(() => parseArgs(["a", "--bogus"]), /unknown option/);
});

test("the bin works end to end", () => {
  const cwd = tmp();
  const bin = fileURLToPath(new URL("../bin/create-hyperpodium-bot.js", import.meta.url));
  const out = execFileSync(process.execPath, [bin, "demo", "--template", "mean-reversion", "--lang", "py"], { cwd, encoding: "utf8" });
  assert.match(out, /Next steps/);
  assert.match(out, /TESTNET/);
  assert.ok(existsSync(join(cwd, "demo", "main.py")));
});

test("floor-agent installs the floor helpers from the registries, pinned to 0.1.1", () => {
  const ts = scaffold({ name: "f-ts", template: "floor-agent", lang: "ts", cwd: tmp() });
  assert.equal(JSON.parse(readFileSync(join(ts, "package.json"), "utf8")).dependencies["@hyperpodium/bots"], "0.1.1");
  const py = scaffold({ name: "f-py", template: "floor-agent", lang: "py", cwd: tmp() });
  assert.match(readFileSync(join(py, "requirements.txt"), "utf8"), /^hyperpodium-bots\[floor\]==0\.1\.1$/m);
  for (const lang of ["ts", "py"]) assert.doesNotMatch(nextSteps("x", "floor-agent", lang), /not yet|clone/i);
  assert.match(nextSteps("x", "floor-agent", "ts"), /@hyperpodium\/bots/);
  assert.match(nextSteps("x", "floor-agent", "py"), /hyperpodium-bots\[floor\]/);
});
