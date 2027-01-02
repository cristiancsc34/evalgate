#!/usr/bin/env node
import { register } from "node:module";

register("../cli/ts-extension-loader.mjs", import.meta.url);
const { main } = await import("./src/main.ts");
process.exitCode = await main(process.env);
