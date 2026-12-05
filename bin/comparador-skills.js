#!/usr/bin/env node
import { main } from '../src/cli.js';

const r = await main(process.argv.slice(2));
if (r.salida) console.log(r.salida);
if (r.error) console.error(r.error);
process.exitCode = r.codigo;
