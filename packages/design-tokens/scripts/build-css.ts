// Generates apps/web/src/app/tokens.css from the shared tokens so CSS never drifts from TS.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { themeCss } from "../src/index";
const out = fileURLToPath(new URL("../../../apps/web/src/app/tokens.css", import.meta.url));
writeFileSync(out, `/* Generated from @scout/design-tokens — do not edit by hand. */\n${themeCss()}`);
console.log("wrote", out);
