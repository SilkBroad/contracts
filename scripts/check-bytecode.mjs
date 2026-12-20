// SPDX-License-Identifier: Apache-2.0
// Compiles every contract that has committed creation bytecode in build/ with solc 0.8.28 (optimizer on)
// and fails if the executable code differs. The trailing CBOR metadata (source hash, compiler settings)
// is ignored, so a comment or SPDX change does not count as a code change.
import { readFileSync, readdirSync } from 'node:fs';
import { compile } from './compile.mjs';

const strip = hex => hex.trim().replace(/a264697066735822[0-9a-f]{68}64736f6c6343[0-9a-f]{6}0033$/, '');
let failed = 0;
for (const file of readdirSync(new URL('../build/', import.meta.url)).filter(f => f.endsWith('.bin'))) {
  const name = file.slice(0, -4);
  let built;
  try { built = compile(name).evm.bytecode.object; } catch (e) { console.error(e.message); failed++; continue; }
  const committed = readFileSync(new URL(`../build/${file}`, import.meta.url), 'utf8');
  if (strip(built) === strip(committed)) console.log(`ok ${name}: build/${file} matches src/${name}.sol`);
  else { console.error(`FAIL ${name}: build/${file} does not match src/${name}.sol`); failed++; }
}
process.exit(failed ? 1 : 0);
