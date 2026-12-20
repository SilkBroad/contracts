// SPDX-License-Identifier: Apache-2.0
// ReviewEscrow (silkbroad#48) on an in-process EVM with the test token: pass pays the seller, fail and timeout
// refund the buyer, and forged verdicts, early refunds, changed terms and double settlement are refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVM } from '@ethereumjs/vm';
import { createAddressFromString, createZeroAddress, hexToBytes, bytesToHex } from '@ethereumjs/util';
import { encodeAbiParameters, encodeFunctionData, decodeFunctionResult, keccak256, parseAbi } from 'viem';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { compile } from '../scripts/compile.mjs';

const CHAIN_ID = 1; // the VM's default chain
const tokenAbi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)',
]);
const TERMS = '(address token,address buyer,address seller,address reviewer,uint256 value,uint64 deadline,bytes32 jobId)';
const AUTH = '(uint256 validAfter,uint256 validBefore,uint8 v,bytes32 r,bytes32 s)';
const escrowAbi = parseAbi([
  `function open(${TERMS} t, ${AUTH} a) returns (bytes32)`,
  'function settle(bytes32,bool,uint8,bytes32,bytes32)',
  'function refundExpired(bytes32)',
  `function escrowIdOf(${TERMS} t) pure returns (bytes32)`,
]);

const buyer = privateKeyToAccount(generatePrivateKey());
const seller = privateKeyToAccount(generatePrivateKey());
const reviewer = privateKeyToAccount(generatePrivateKey());
const stranger = privateKeyToAccount(generatePrivateKey());
const relayer = createAddressFromString(privateKeyToAccount(generatePrivateKey()).address);

async function setup() {
  const vm = await createVM();
  let now = 1_000_000n;
  const block = () => ({ header: { number: 1n, coinbase: createZeroAddress(), timestamp: now, difficulty: 0n,
    prevRandao: new Uint8Array(32), gasLimit: 30_000_000n, baseFeePerGas: 0n, getBlobGasPrice: () => 0n } });
  async function call(to, data, caller = relayer) {
    const r = await vm.evm.runCall({ caller, to, data: hexToBytes(data), gasLimit: 5_000_000n, block: block() });
    if (r.execResult.exceptionError) {
      const ret = bytesToHex(r.execResult.returnValue);
      // Error(string) revert reason, if any
      const reason = ret.startsWith('0x08c379a0') ? Buffer.from(ret.slice(138), 'hex').toString().replace(/\0+$/, '') : ret;
      throw new Error(`revert: ${reason}`);
    }
    return r;
  }
  async function deploy(name, args = '0x') {
    const code = compile(name).evm.bytecode.object + args.slice(2);
    const r = await vm.evm.runCall({ caller: relayer, data: hexToBytes(`0x${code}`), gasLimit: 10_000_000n, block: block() });
    assert.equal(r.execResult.exceptionError, undefined, `deploy ${name}`);
    return r.createdAddress;
  }
  const tokenAddr = await deploy('MockUSDC', encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [buyer.address, 1_000_000n]));
  const escrowAddr = await deploy('ReviewEscrow');
  const token = tokenAddr.toString();
  const escrow = escrowAddr.toString();

  const balance = async who => decodeFunctionResult({ abi: tokenAbi, functionName: 'balanceOf',
    data: bytesToHex((await call(tokenAddr, encodeFunctionData({ abi: tokenAbi, functionName: 'balanceOf', args: [who.address] }))).execResult.returnValue) });

  function terms(over = {}) {
    return { token, buyer: buyer.address, seller: seller.address, reviewer: reviewer.address, value: 3_000n,
      deadline: now + 3600n, jobId: keccak256('0x01'), ...over };
  }
  const escrowId = t => keccak256(encodeAbiParameters([{ type: 'tuple', components: [
    { name: 'token', type: 'address' }, { name: 'buyer', type: 'address' }, { name: 'seller', type: 'address' },
    { name: 'reviewer', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'deadline', type: 'uint64' },
    { name: 'jobId', type: 'bytes32' }] }], [t]));

  async function authorize(t, signer = buyer, nonce = escrowId(t)) {
    const sig = await signer.signTypedData({
      domain: { name: 'SilkBroad Test Dollar', version: '2', chainId: CHAIN_ID, verifyingContract: token },
      types: { TransferWithAuthorization: [
        { name: 'from', type: 'address' }, { name: 'to', type: 'address' }, { name: 'value', type: 'uint256' },
        { name: 'validAfter', type: 'uint256' }, { name: 'validBefore', type: 'uint256' }, { name: 'nonce', type: 'bytes32' }] },
      primaryType: 'TransferWithAuthorization',
      message: { from: t.buyer, to: escrow, value: t.value, validAfter: 0n, validBefore: now + 600n, nonce },
    });
    return { validAfter: 0n, validBefore: now + 600n, ...split(sig) };
  }
  async function verdict(id, pass, signer = reviewer) {
    return split(await signer.signTypedData({
      domain: { name: 'SilkBroad ReviewEscrow', version: '1', chainId: CHAIN_ID, verifyingContract: escrow },
      types: { Verdict: [{ name: 'escrowId', type: 'bytes32' }, { name: 'pass', type: 'bool' }] },
      primaryType: 'Verdict', message: { escrowId: id, pass },
    }));
  }
  const open = (t, a) => call(escrowAddr, encodeFunctionData({ abi: escrowAbi, functionName: 'open', args: [t, a] }));
  const settle = (id, pass, v) => call(escrowAddr, encodeFunctionData({ abi: escrowAbi, functionName: 'settle', args: [id, pass, v.v, v.r, v.s] }));
  const refundExpired = id => call(escrowAddr, encodeFunctionData({ abi: escrowAbi, functionName: 'refundExpired', args: [id] }));
  const contractId = async t => bytesToHex((await call(escrowAddr, encodeFunctionData({ abi: escrowAbi, functionName: 'escrowIdOf', args: [t] }))).execResult.returnValue);
  return { balance, terms, escrowId, authorize, verdict, open, settle, refundExpired, contractId, escrowAccount: { address: escrow },
    advance: s => { now += s; } };
}

function split(sig) {
  return { r: `0x${sig.slice(2, 66)}`, s: `0x${sig.slice(66, 130)}`, v: Number.parseInt(sig.slice(130, 132), 16) };
}

test('escrow id computed off-chain matches the contract', async () => {
  const e = await setup();
  const t = e.terms();
  assert.equal(await e.contractId(t), e.escrowId(t));
});

test('pass verdict releases the payment to the seller', async () => {
  const e = await setup();
  const t = e.terms();
  await e.open(t, await e.authorize(t));
  assert.equal(await e.balance(buyer), 997_000n);
  assert.equal(await e.balance(e.escrowAccount), 3_000n);
  const id = e.escrowId(t);
  await assert.rejects(e.settle(id, true, await e.verdict(id, true, stranger)), /verdict/);
  await assert.rejects(e.settle(id, true, await e.verdict(id, false)), /verdict/); // a fail signature cannot pass
  await e.settle(id, true, await e.verdict(id, true));
  assert.equal(await e.balance(seller), 3_000n);
  assert.equal(await e.balance(e.escrowAccount), 0n);
  await assert.rejects(e.settle(id, true, await e.verdict(id, true)), /none/);
  await assert.rejects(e.open(t, await e.authorize(t)), /exists/);
});

test('fail verdict refunds the buyer', async () => {
  const e = await setup();
  const t = e.terms();
  await e.open(t, await e.authorize(t));
  const id = e.escrowId(t);
  await e.settle(id, false, await e.verdict(id, false));
  assert.equal(await e.balance(buyer), 1_000_000n);
  assert.equal(await e.balance(seller), 0n);
});

test('timeout refunds the buyer; not before the deadline, and a late verdict then finds nothing', async () => {
  const e = await setup();
  const t = e.terms();
  await e.open(t, await e.authorize(t));
  const id = e.escrowId(t);
  await assert.rejects(e.refundExpired(id), /early/);
  e.advance(3600n);
  await e.refundExpired(id);
  assert.equal(await e.balance(buyer), 1_000_000n);
  await assert.rejects(e.settle(id, true, await e.verdict(id, true)), /none/);
  await assert.rejects(e.refundExpired(id), /none/);
});

test('a relayer cannot change the terms the buyer signed', async () => {
  const e = await setup();
  const t = e.terms();
  const auth = await e.authorize(t);
  await assert.rejects(e.open({ ...t, seller: stranger.address }, auth), /signature/);
  await assert.rejects(e.open({ ...t, reviewer: stranger.address }, auth), /signature/);
  await assert.rejects(e.open({ ...t, deadline: t.deadline + 1n }, auth), /signature/);
  await assert.rejects(e.open({ ...t, value: 1n }, auth), /signature/);
  await assert.rejects(e.open(t, await e.authorize(t, buyer, keccak256('0x02'))), /signature/); // nonce not bound to terms
  assert.equal(await e.balance(buyer), 1_000_000n);
  await e.open(t, auth);
  assert.equal(await e.balance(e.escrowAccount), 3_000n);
});

test('terms are checked', async () => {
  const e = await setup();
  const t = e.terms({ deadline: 999_999n });
  await assert.rejects(e.open(t, await e.authorize(t)), /deadline/);
  const z = e.terms({ value: 0n });
  await assert.rejects(e.open(z, await e.authorize(z)), /terms/);
});

test('live-run signing helpers settle on the EVM (scripts/live-run.mjs)', async () => {
  const live = await import('../scripts/live-run.mjs');
  const e = await setup();
  const t = e.terms();
  assert.equal(live.escrowIdOf(t), await e.contractId(t));
  const escrow = e.escrowAccount.address;
  await e.open(t, await live.authorize({ buyer, t, escrow, chainId: CHAIN_ID, validBefore: 2n ** 40n }));
  await e.settle(live.escrowIdOf(t), true, await live.verdict({ reviewer, escrowId: live.escrowIdOf(t), pass: true, escrow, chainId: CHAIN_ID }));
  assert.equal(await e.balance(seller), 3_000n);
});
