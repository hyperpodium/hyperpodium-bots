// prepack step: copy ../../examples into ./templates so the published package works offline.
import { cpSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
rmSync(join(here, "templates"), { recursive: true, force: true });
cpSync(join(here, "..", "..", "examples"), join(here, "templates"), {
  recursive: true,
  filter: (src) => !/node_modules|__pycache__|\.venv|state\.json/.test(src),
});
