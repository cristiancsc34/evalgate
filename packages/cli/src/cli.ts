#!/usr/bin/env node
import { runCli } from "./check.js";

const result = runCli(process.argv.slice(2));
const stream = result.exitCode === 2 ? process.stderr : process.stdout;
stream.write(result.output + "\n");
process.exitCode = result.exitCode;
