// SPDX-License-Identifier: Apache-2.0
// Compiles src/<name>.sol with solc 0.8.28 (optimizer on), the settings every build/*.bin uses.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const solc = createRequire(import.meta.url)('solc');

export function compile(name, outputs = ['evm.bytecode.object']) {
  const source = readFileSync(new URL(`../src/${name}.sol`, import.meta.url), 'utf8');
  const out = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity',
    sources: { [`${name}.sol`]: { content: source } },
    settings: { optimizer: { enabled: true }, outputSelection: { '*': { '*': outputs } } },
  })));
  const errors = (out.errors ?? []).filter(e => e.severity === 'error');
  if (errors.length) throw new Error(errors.map(e => e.formattedMessage).join('\n'));
  return out.contracts[`${name}.sol`][name];
}
