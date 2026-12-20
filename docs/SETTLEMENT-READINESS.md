# Settlement readiness at the pinned prototype

**Decision: implicit replacement-journal approval is closed for the lab;
production signer integration and public testnet execution remain blocked.**
This successor is based on settlement-readiness commit
`93cae1284421e712e6bc49bfb8d3e81fbcd90eb2`, whose prototype parent is pinned
at `45d82517d7cff977b1de25f7a1fdbcd4bad8fbbd`. Changes are confined to the
settlement journal, preview CLI, mock smoke initialization and relevant tests
and documentation. Explicit lab binding is a caller assertion, not proof that
no voucher exists.

## Evidence reproduced on December 4, 2026

The predecessor source copy was checked against all 54 Git blob hashes from
the pinned prototype. This continuation uses a separate task-owned copy of the
reviewed tree `8f055cf445778a428a7f422a0d5a7b64758e0c58`. Shared project files
and other workstreams were not edited.

| Check | Observed result | What it establishes |
| --- | --- | --- |
| `npm test` before this binding change | 40 passed | Predecessor evidence for existing peers, receipts, restart, journal, snapshot and transport tests |
| `npm run demo` | Passed | Separate loopback peers, streamed mock result, verified 3-credit simulated receipt |
| `node --test --test-concurrency=1 test/settlement-preview.test.mjs test/settlement/readiness-*.test.mjs` | 16 passed | Explicit binding, replacement refusal, legacy refusal, restart, rollback, claim boundaries and read-only snapshots |
| `npm test` with binding change | 43 passed, no skips | Normal entry point covers the new binding and replacement regressions |
| Nine upstream checks from [SETTLEMENT-REPLAY.md](SETTLEMENT-REPLAY.md) | Exactly 9 passed | Pinned contract claim, settlement, cap and timed-withdraw behavior |
| Combined `test_silkbroad_` replay | Exactly 2 passed | Independent receiver claim/settle and payer exit; unclaimed voucher loses backing after withdrawal |
| `bash scripts/anvil-trade-smoke.sh` | Passed: seller 3,000; buyer 7,000 mock atomic units | Explicit fresh lab binding, CLI receipt/journal, local EIP-712 voucher, coherent snapshot, claim, settlement and withdrawal on an unforked private chain |

Node was `v24.22.3`; OpenSSL was `3.5.9`. The upstream checkout was
`a7aee5c8a514e940048e68bf084edaa8eb77f569` with clean tracked files and the
three initialized top-level EVM gitlinks at their recorded commits.
The Foundry release archive matched SHA-256
`577ba5548f74748c7e75bd324a98084b8812b1a34001b5c9527c832975ad06bc`.
Each installed `forge`, `cast`, and `anvil` binary matched its member in that
archive. Solidity matched SHA-256
`9a0fb7e0db2c0641dbae1c5cc645dc686820c83af516226abb1c0a2f76636f25`.
No download, package install, public listener, fork RPC, public transaction,
production deployment or real asset was needed.

## Defensive findings

- **Restarts with the original journal:** the real preview CLI is killed at
  its first stdout write, after its SQLite commit. A separate invocation returns
  `replay: true` and the same 3,000 ceiling; a distinct approval advances to
  6,000. A second fault injection kills a writer with an open transaction; the
  subsequent CLI sees the rollback and advances from 3,000 to 6,000. These prove
  process-crash behavior on this filesystem, not power-loss durability or a
  production sign/broadcast transaction.
- **An empty journal now refuses an old channel:** approval requires an
  existing explicit lab binding for the exact channel and budget. The restart
  regression keeps `totalClaimed == 0` and confirms that a new empty journal
  refuses both the prior request and a distinct request, repeatedly. The
  original bound journal still replays 3,000 and advances correctly to 6,000.
  A different fresh channel must be explicitly bound before it can approve.
- **One-time lab binding:** `bind-lab-channel` requires
  `assertFreshChannel: true`, zero observed claims, no withdrawal, a fresh
  matching observation and full backing for its positive uint128 budget.
  Binding and a zero cumulative limit commit atomically. Concurrent binds have
  one winner. Rebinding cannot reset a ceiling or change the budget. Legacy
  history without a binding refuses approval and cannot be overwritten through
  binding. No automatic history migration is offered.
- **Freshness remains trusted:** `totalClaimed == 0` cannot prove absent
  off-chain vouchers. Explicit binding can still be misused by falsely
  asserting freshness in another empty database; it is not a cross-journal
  registry or a production recovery protocol. The lab trusts its launcher to
  create an unforked chain, deploy the pinned source, choose a new random
  256-bit salt, exclusively control disposable accounts and bind before any
  voucher is issued. It also trusts OS entropy and the supplied local snapshot
  and clock. An untrusted caller, reused signing domain or hidden voucher
  invalidates this provenance. See [the lab trust boundary](SETTLEMENT-PREVIEW.md#what-the-lab-still-trusts).
- **Refusals do not reserve new value:** stale/future samples, withdrawal in
  progress, channel mismatch, insufficient escrow and a receipt for a different
  request emit no approval. A corrupt database fails without replacing its
  bytes. A valid retry retains the expected ceiling.
- **A replay is informational:** a known receipt can return its stored ceiling
  even with a stale withdrawal observation. This creates no new journal delta;
  it is not permission to issue another signature or broadcast. An eventual
  signer must distinguish recovery of an existing authorization from a fresh
  purchase and reconcile chain state first.
- **Narrow claim windows:** with the default 60-second safety margin, 61 seconds
  remaining yields `claim-now`; exactly 60 yields `claim-critical`. Cached
  observations age the chain estimate. Age 15 seconds is accepted; 16 requires
  a refresh under defaults. A past-deadline voucher with backing still yields
  `claim-critical`, because claim and withdrawal can race. Neither action
  promises inclusion, finality, or payment. Missing backing yields
  `insufficient-backing`. `already-claimed` does not mean tokens have been
  transferred: settlement and its confirmation remain separate.
- **Read-only snapshots:** the CLI discards a caller-supplied sampling clock.
  Tests require only the five read RPC methods, one canonical block hash for
  contract calls, and empty stdout on wrong chain, unknown client, wrong code,
  reorg or inconsistent withdrawal state. Existing tests also reject an
  incorrect derived channel and an external origin. A coherent local snapshot
  is not a public deployment provenance or finality check.
- **Keys and amounts:** new journal tests use ephemeral in-memory Ed25519
  fixture identities, never EVM keys. Snapshot tests need no keys. Child
  processes receive a small environment whitelist. The Anvil smoke starts
  under an empty inherited environment and signs only through its
  disposable unlocked local accounts. No real key store or credentials were
  supplied. Test quantities use exact decimal uint128 atoms, including values
  above JavaScript's safe integer range; ambiguous encodings are refused.
  Existing SQLite files and parent-directory permissions still need an
  operational policy; the CLI's umask only protects newly created files.

## Release gates

All gates below must have recorded evidence before attaching a wallet signer outside the disposable lab.
They are not satisfied by a green `npm test`.

| Gate | Current status | Required acceptance evidence |
| --- | --- | --- |
| Fresh-channel ownership and journal identity | **Lab guard passed; production provenance blocked** | Empty/unbound journals now refuse approval and one-time lab binding fixes the channel budget. Still require independently established freshness and durable wallet/chain/contract/configuration identity, coordination of every signer for the channel and a never-reused channel salt. A caller assertion is not evidence of absent vouchers. Restore only verified complete history or use a provably new channel. |
| Quote and authorization binding | **Blocked** | Independently approve chain, code/domain, token/decimals, payer/authorizer, receiver, exact request/receipt, integer amount, cumulative cap and expiry. Current preview binds only its documented local quote schema; it trusts caller-supplied observations and time. A seller-signed simulated receipt alone is not delivery verification. |
| Durable signing and recovery | **Blocked** | Persist authorization intent, exact voucher and signing/broadcast status; kill buyer before/after commit, signing and broadcast. Reconcile uncertain outcomes without increasing a ceiling or issuing duplicate independent authorizations. Serialize every signer using a channel. |
| Seller restart and claim scheduling | **Blocked** | Durable latest-voucher queue and independent seller recovery; measure scan lag, outage, submission, inclusion and confirmation latency. Choose the claim margin from those measurements. Stop new purchases during withdrawal and refresh stale/unknown state. |
| Race, reorg and settlement finality | **Partial, local only** | Exercise both transaction orderings at the withdrawal deadline, dropped/duplicate transactions, rollback of a claimed block and restart after receipt loss. Verify payer, receiver, escrow, pending withdrawal, cumulative claim and settled balance after reconciliation. |
| Signer isolation and private operation | **Mock only** | Separate discovery and settlement keys; no key in argv, fixtures, Git, advertisements or logs. Keep RPC/peer listeners private. Demonstrate least-privilege signing and refusal of wrong networks/domains without using production credentials. |
| Public testnet deployment and token | **Unverified** | Independently pin current chain, deployed runtime/provenance, token/decimals, voucher domain and contract review status using read-only checks first. Local chain ID 31337 is deliberately the only supported snapshot network today. Obtain separate authorization before any public transaction. |
| Buyer and seller unilateral exits | **Partial, local only** | Repeat with independent actors and persistent state after restart, with coordinating infrastructure unavailable. The current harness coordinates both sides and does not prove unattended recovery. |
| Fee and optional verifier economics | **Unverified** | Actual, separately reviewed fee/payout behavior and accounting. The current single-receiver smoke proves no 3% fee, verifier payout or real USDC transfer. |

No production financial contract is proposed by this review. Upstream contracts
do not verify SilkBroad receipts or delivery, and a voucher authorizes its full
signed cumulative ceiling.

## Reproduce the checked commands

Use a disposable pinned upstream checkout with initialized EVM gitlinks and the
verified tools above. From the SilkBroad repository:

```sh
npm test
npm run demo
node --test --test-concurrency=1 test/settlement-preview.test.mjs test/settlement/readiness-*.test.mjs

export X402_EVM=/absolute/path/to/disposable-x402/contracts/evm
export FORGE=/absolute/path/to/verified/forge
export CAST=/absolute/path/to/verified/cast
export ANVIL=/absolute/path/to/verified/anvil
export SOLC=/absolute/path/to/verified/solc

(
  cd "$X402_EVM"
  "$FORGE" test --offline --use "$SOLC" \
    --match-path 'test/x402BatchSettlement.t.sol' \
    --match-test '^test_(claim_single|claim_success_asReceiver|settle_success|settle_idempotent_nothingToSettle|finalizeWithdraw_success|finalizeWithdraw_revert_delayNotElapsed|finalizeWithdraw_capsIfClaimedDuringDelay|claim_revert_exceedsCeiling|claim_revert_wrongSigner)' -vv
)

node scripts/settlement-fixture.mjs > "$X402_EVM/test/silkbroad-receipt-fixture.json"
cp test/settlement/SilkBroadSettlement.t.sol "$X402_EVM/test/SilkBroadSettlement.t.sol"
(
  cd "$X402_EVM"
  "$FORGE" test --offline --use "$SOLC" \
    --match-path 'test/SilkBroadSettlement.t.sol' --match-test '^test_silkbroad_' -vv
)

env -i PATH="$PATH" X402_EVM="$X402_EVM" FORGE="$FORGE" CAST="$CAST" \
  ANVIL="$ANVIL" SOLC="$SOLC" bash scripts/anvil-trade-smoke.sh
```

The EVM tests must report exactly nine and two tests respectively; zero selected
tests is not a pass. The smoke takes no external RPC argument and cleans up its
own node and disposable account material.

## Smallest next validation step

Extend the existing **private unforked Anvil mock**, with no new financial
contract: persist one seller voucher, stop the seller after the buyer starts
withdrawal, restart it from disk with less than the configured claim margin
remaining, then recover by observing, claiming and settling. Repeat with the
buyer finalizing withdrawal first; record the seller's explicit loss of backing
and prohibit success reporting. Assert the buyer and seller balance deltas,
cumulative claim and pending-withdraw state in both orderings, then restart and
repeat reconciliation to prove idempotency. Keep the founder harness offline
while the recovery actor runs.

This is the next mock validation step, not something the current smoke
demonstrates. Public testnet RPC/bytecode inspection can follow read-only after
the deployment gate is specified. Public testnet transactions, real credentials
and production execution remain outside this task.
