#!/usr/bin/env node
import { createServer, runStdio } from "../src/server.js";

runStdio(createServer());
