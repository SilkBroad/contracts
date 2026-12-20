# Settlement gate: offline x402 replay

**Passed in a local EVM using mock tokens.** Nine pinned upstream tests and two SilkBroad replay cases passed on December 4, 2026. No external RPC, facilitator, real wallet, real funds or production deployment was used.

## Pinned inputs

- [x402 upstream revision](https://github.com/x402-foundation/x402/tree/a7aee5c8a514e940048e68bf084edaa8eb77f569): `a7aee5c8a514e940048e68bf084edaa8eb77f569`. Check out its three top-level EVM dependency gitlinks using `git submodule update --init`. The upstream Solidity profile targets Cancun.
- [Foundry v1.10.1](https://github.com/foundry-rs/foundry/releases/tag/v1.10.1): Linux amd64 release archive SHA-256 `577ba5548f74748c7e75bd324a98084b8812b1a34001b5c9527c832975ad06bc`.
- [Solidity 0.8.28 release index](https://binaries.soliditylang.org/linux-amd64/list.json): Linux amd64 build `0.8.28+commit.7893614a`, SHA-256 `9a0fb7e0db2c0641dbae1c5cc645dc686820c83af516226abb1c0a2f76636f25`.
- Use Node.js 22 or newer for the synthetic trade. Replay verified on Node 24.22.3.

## Replay the nine upstream checks

From the pinned checkout's `contracts/evm` directory, with the verified binaries at the paths supplied below:

```sh
"$FORGE" test --offline --use "$SOLC" \
  --match-path 'test/x402BatchSettlement.t.sol' \
  --match-test '^test_(claim_single|claim_success_asReceiver|settle_success|settle_idempotent_nothingToSettle|finalizeWithdraw_success|finalizeWithdraw_revert_delayNotElapsed|finalizeWithdraw_capsIfClaimedDuringDelay|claim_revert_exceedsCeiling|claim_revert_wrongSigner)' -vv
```

Expect exactly nine passing tests. The match-path and method-prefix filters are intentional: the originally proposed anchored filter selected zero tests on Forge 1.10.1 and did not validate anything.

## Replay the combined trade and recovery cases

Use a **disposable** upstream checkout. From the SilkBroad repo, with `X402_EVM` set to the absolute path of its `contracts/evm` directory:

```sh
node scripts/settlement-fixture.mjs > "$X402_EVM/test/silkbroad-receipt-fixture.json"
cp test/SilkBroadSettlement.t.sol "$X402_EVM/test/SilkBroadSettlement.t.sol"
(
  cd "$X402_EVM"
  "$FORGE" test --offline --use "$SOLC" \
    --match-path 'test/SilkBroadSettlement.t.sol' --match-test '^test_silkbroad_' -vv
)
```

Expect both `test_silkbroad_sellerAndBuyerRecoverIndependently` and `test_silkbroad_unclaimedVoucherCanLoseBacking` to pass. The replay starts two local inference peers and checks a receipt for 3 simulated credits in the Node harness. The first case uses the resulting fixture price of 3,000 mocked atomic units. The seller's own test wallet claims during a pending withdrawal and settles once despite duplicate calls, and the buyer's own wallet independently recovers the remaining 7,000 mock atoms. In the second case the seller waits until after the buyer finalizes the withdrawal; the unclaimed voucher is no longer backed and the claim fails.

## Limits and next gate

The Node receipt supplies a test input; the Solidity fixture signs the voucher with an ephemeral authorizer. The deployed contract does not verify the receipt or know whether any work was delivered. A valid voucher authorizes its signed cumulative ceiling and does not reserve the escrow before a claim. For an operational test, implement an adapter with exact integer quote binding, separate app and wallet keys, channel state, and a monitored claim-before-withdrawal policy; demonstrate cross-process recovery on an isolated chain before evaluating Base Sepolia. No real USDC movement, live chain readiness, 3% fee collection, or verifier payout has been demonstrated.
