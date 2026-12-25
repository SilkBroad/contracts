# SilkBroad contracts

On-chain pieces of [SilkBroad](https://github.com/SilkBroad/silkbroad), the permissionless peer-to-peer
market. Kept apart from the node because contracts change rarely, need audits, and are deployed once.

The protocol itself does not need a SilkBroad contract: today a buyer pays a seller with a single EIP-3009
`transferWithAuthorization` on an existing token, bound to the signed job (see
[spec: payment](https://github.com/SilkBroad/spec/blob/main/spec/payment.md)). This repo holds what goes
beyond that.

| Path | What it is | Status |
| --- | --- | --- |
| `src/MockUSDC.sol` | Valueless EIP-3009 test token ("SilkBroad Test Dollar") for local chains and testnets | Deployed on Base Sepolia, see [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md) |
| `build/MockUSDC.bin` | Its creation bytecode (solc 0.8.28, optimizer on). The node's testnet tools deploy this file | CI checks it matches the source. Has `transfer` since 2026-12-16 and `approve`/`transferFrom` since 2026-12-25; earlier deployed tokens predate them |
| `src/ReviewEscrow.sol`, `build/ReviewEscrow.bin` | Optional pay-only-if-review-passes escrow ([silkbroad#48](https://github.com/SilkBroad/silkbroad/issues/48)): the buyer pays in with one EIP-3009 authorization whose nonce is the hash of the terms; the reviewer's signed verdict pays the seller or refunds the buyer; after the deadline anyone can refund. No owner, no fees | Tested on a local EVM (`npm test`) and live on Base Sepolia (`scripts/live-run.mjs`, see [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md)). Testnet only, not audited |
| `test/SilkBroadSettlement.t.sol` | Foundry fixture replaying a SilkBroad receipt against the upstream x402 batch-settlement contract | Research only, runs inside the x402 repo, see [docs/SETTLEMENT-REPLAY.md](docs/SETTLEMENT-REPLAY.md) |
| `docs/` | Settlement research notes carried over from the main repo | Historical |

## Check

```sh
npm install
npm run check   # recompiles src/*.sol and compares with build/*.bin
npm test        # runs the contracts on an in-process EVM
```

## Rules

- No contract holds real funds without an external audit and an explicit decision by the project owner.
- No admin keys, upgrade proxies or fees in contracts unless a decision says so.
- Every deployment is listed in [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md) with network, address and the commit it was built from.

## History

Split from `SilkBroad/silkbroad` on 2026-12-14 with `git filter-repo`, so the commits that touched these files
keep their original authors and dates. Paths were renamed: `integration/testnet-payment/MockUSDC.*` to
`src/` and `build/`, `test/settlement/SilkBroadSettlement.t.sol` to `test/`, `docs/archive/SETTLEMENT-*.md` to `docs/`.

## License

Apache-2.0
