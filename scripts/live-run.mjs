#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Live ReviewEscrow run on a testnet (silkbroad#48): deploys a fresh test token and the escrow (or reuses them),
// then runs three escrows end to end: pass pays the seller, fail refunds the buyer, timeout refunds the buyer.
// The relayer wallet pays all gas; the buyer and reviewer only sign. Testnet only: refuses known mainnet chain ids.
//
//   node scripts/live-run.mjs --rpc https://sepolia.base.org --relayer seller.evmkey --buyer buyer.evmkey \
//     --seller-address 0x... --reviewer reviewer.evmkey [--token 0x...] [--escrow 0x...] [--timeout-secs 90]
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createPublicClient, createWalletClient, http, parseAbi, encodeAbiParameters, keccak256, decodeEventLog } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const MAINNETS = new Set([1, 8453, 10, 42161, 137]);
const TERMS = '(address token,address buyer,address seller,address reviewer,uint256 value,uint64 deadline,bytes32 jobId)';
const AUTH = '(uint256 validAfter,uint256 validBefore,uint8 v,bytes32 r,bytes32 s)';
const tokenAbi = parseAbi(['function balanceOf(address) view returns (uint256)']);
const escrowAbi = parseAbi([
  `function open(${TERMS} t, ${AUTH} a) returns (bytes32)`,
  'function settle(bytes32,bool,uint8,bytes32,bytes32)',
  'function refundExpired(bytes32)',
  `function escrowIdOf(${TERMS} t) pure returns (bytes32)`,
  'event Opened(bytes32 indexed escrowId, address indexed buyer, address indexed seller, address reviewer, bytes32 jobId)',
  'event Released(bytes32 indexed escrowId)',
  'event Refunded(bytes32 indexed escrowId, bool timedOut)',
]);
const TERMS_TYPE = [{ type: 'tuple', components: [
  { name: 'token', type: 'address' }, { name: 'buyer', type: 'address' }, { name: 'seller', type: 'address' },
  { name: 'reviewer', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'deadline', type: 'uint64' },
  { name: 'jobId', type: 'bytes32' }] }];

export const escrowIdOf = t => keccak256(encodeAbiParameters(TERMS_TYPE, [t]));
const split = sig => ({ r: `0x${sig.slice(2, 66)}`, s: `0x${sig.slice(66, 130)}`, v: Number.parseInt(sig.slice(130, 132), 16) });
const loadKey = path => {
  const k = readFileSync(path, 'utf8').trim();
  return privateKeyToAccount(k.startsWith('0x') ? k : `0x${k}`);
};

/** Buyer's EIP-3009 authorization paying `t.value` into the escrow, nonce = escrow id. */
export async function authorize({ buyer, t, escrow, chainId, validBefore }) {
  return { validAfter: 0n, validBefore, ...split(await buyer.signTypedData({
    domain: { name: 'SilkBroad Test Dollar', version: '2', chainId, verifyingContract: t.token },
    types: { TransferWithAuthorization: [
      { name: 'from', type: 'address' }, { name: 'to', type: 'address' }, { name: 'value', type: 'uint256' },
      { name: 'validAfter', type: 'uint256' }, { name: 'validBefore', type: 'uint256' }, { name: 'nonce', type: 'bytes32' }] },
    primaryType: 'TransferWithAuthorization',
    message: { from: t.buyer, to: escrow, value: t.value, validAfter: 0n, validBefore, nonce: escrowIdOf(t) },
  })) };
}

/** Reviewer's EIP-712 verdict on an escrow. */
export async function verdict({ reviewer, escrowId, pass, escrow, chainId }) {
  return split(await reviewer.signTypedData({
    domain: { name: 'SilkBroad ReviewEscrow', version: '1', chainId, verifyingContract: escrow },
    types: { Verdict: [{ name: 'escrowId', type: 'bytes32' }, { name: 'pass', type: 'bool' }] },
    primaryType: 'Verdict', message: { escrowId, pass },
  }));
}

async function main() {
  const { values: o } = parseArgs({ options: {
    rpc: { type: 'string' }, relayer: { type: 'string' }, buyer: { type: 'string' }, reviewer: { type: 'string' },
    'seller-address': { type: 'string' }, token: { type: 'string' }, escrow: { type: 'string' },
    value: { type: 'string', default: '3000' }, 'timeout-secs': { type: 'string', default: '90' },
  } });
  for (const k of ['rpc', 'relayer', 'buyer', 'reviewer', 'seller-address']) if (!o[k]) throw new Error(`--${k} is required`);
  const transport = http(o.rpc);
  const pub = createPublicClient({ transport });
  const chainId = await pub.getChainId();
  if (MAINNETS.has(chainId)) throw new Error(`refusing to run on mainnet chain ${chainId}`);
  const relayer = loadKey(o.relayer);
  const buyer = loadKey(o.buyer);
  const reviewer = loadKey(o.reviewer);
  const seller = o['seller-address'];
  const chain = { id: chainId, name: `chain-${chainId}`, nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [o.rpc] } } };
  const wallet = createWalletClient({ account: relayer, chain, transport });
  const log = (step, extra = {}) => console.log(JSON.stringify({ step, ...extra }, (_, v) => typeof v === 'bigint' ? v.toString() : v));
  const mined = async hash => {
    const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (r.status !== 'success') throw new Error(`tx ${hash} reverted`);
    return r;
  };
  const deploy = async (name, args = '') => {
    const bytecode = `0x${readFileSync(new URL(`../build/${name}.bin`, import.meta.url), 'utf8').trim().replace(/^0x/, '')}${args}`;
    const hash = await wallet.sendTransaction({ data: bytecode });
    const r = await mined(hash);
    log('deployed', { name, address: r.contractAddress, tx: hash, block: r.blockNumber });
    return r.contractAddress;
  };

  const value = BigInt(o.value);
  const token = o.token ?? await deploy('MockUSDC',
    encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [buyer.address, 1_000_000n]).slice(2));
  const escrow = o.escrow ?? await deploy('ReviewEscrow');
  const balance = who => pub.readContract({ address: token, abi: tokenAbi, functionName: 'balanceOf', args: [who] });
  const send = async (functionName, args) => {
    const hash = await wallet.writeContract({ address: escrow, abi: escrowAbi, functionName, args });
    const r = await mined(hash);
    const events = r.logs.filter(l => l.address.toLowerCase() === escrow.toLowerCase())
      .map(l => decodeEventLog({ abi: escrowAbi, ...l }).eventName);
    return { tx: hash, block: r.blockNumber, events };
  };
  const now = async () => (await pub.getBlock()).timestamp;

  async function openEscrow(label, deadline) {
    const t = { token, buyer: buyer.address, seller, reviewer: reviewer.address, value, deadline,
      jobId: keccak256(new TextEncoder().encode(`silkbroad#48 live ${label} ${Date.now()}`)) };
    const id = escrowIdOf(t);
    const onChainId = await pub.readContract({ address: escrow, abi: escrowAbi, functionName: 'escrowIdOf', args: [t] });
    if (onChainId !== id) throw new Error('escrow id mismatch');
    const a = await authorize({ buyer, t, escrow, chainId, validBefore: (await now()) + 600n });
    const r = await send('open', [t, a]);
    log('opened', { case: label, escrowId: id, ...r });
    return id;
  }

  const results = [];
  const check = async (label, fn, expect) => {
    const before = { buyer: await balance(buyer.address), seller: await balance(seller), escrow: await balance(escrow) };
    const settled = await fn();
    const after = { buyer: await balance(buyer.address), seller: await balance(seller), escrow: await balance(escrow) };
    const delta = { buyer: after.buyer - before.buyer, seller: after.seller - before.seller, escrow: after.escrow - before.escrow };
    const ok = delta.buyer === expect.buyer && delta.seller === expect.seller && delta.escrow === 0n;
    log('result', { case: label, ok, delta, ...settled });
    results.push({ label, ok });
  };

  await check('pass', async () => {
    const id = await openEscrow('pass', (await now()) + 3600n);
    const { v, r, s } = await verdict({ reviewer, escrowId: id, pass: true, escrow, chainId });
    return send('settle', [id, true, v, r, s]);
  }, { buyer: -value, seller: value });

  await check('fail', async () => {
    const id = await openEscrow('fail', (await now()) + 3600n);
    const { v, r, s } = await verdict({ reviewer, escrowId: id, pass: false, escrow, chainId });
    return send('settle', [id, false, v, r, s]);
  }, { buyer: 0n, seller: 0n });

  await check('timeout', async () => {
    const deadline = (await now()) + BigInt(o['timeout-secs']);
    const id = await openEscrow('timeout', deadline);
    while (await now() < deadline) await new Promise(res => setTimeout(res, 5_000));
    return send('refundExpired', [id]);
  }, { buyer: 0n, seller: 0n });

  log('done', { chainId, token, escrow, relayer: relayer.address, buyer: buyer.address, seller, reviewer: reviewer.address,
    ok: results.every(r => r.ok) });
  if (!results.every(r => r.ok)) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); process.exit(1); });
