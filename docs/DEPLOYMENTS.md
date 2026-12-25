# Deployments

Only testnet deployments exist. Nothing here holds or moves real money.

| Contract | Network | Address | Notes |
| --- | --- | --- | --- |
| MockUSDC ("SilkBroad Test Dollar", 6 decimals) | Base Sepolia (84532) | `0x4ed1ff679e295d36af42a40087878bce203062ac` | Valueless test token. Deployed from `build/MockUSDC.bin` on 2026-12-10; used by every live test payment so far. |
| MockUSDC (with `transfer`) | Base Sepolia (84532) | `0x7c2c473fe8587491e8c1acb74c30bb9ed022e620` | Valueless test token for escrow runs. Built at `c5bf666`, deployed 2026-12-16 by `scripts/live-run.mjs`. |
| MockUSDC (with `approve`/`transferFrom`) | Base Sepolia (84532) | `0xb609e99255dfebefcc68ef19c065c027d5cc9183` | Valueless test token for contracts that pull tokens, such as 0xSplits. Deployed 2026-12-25 in `0xbf96754222e3ede45a7beb480ba34ffec99e3baea0078f446f98e4455cdd0fda`. |
| ReviewEscrow | Base Sepolia (84532) | `0xda51d1d69e7b6d53ec3d93889e0d71a05c95fc43` | Built at `c5bf666`, deployed 2026-12-16. Not audited. |

## ReviewEscrow live run (2026-12-16, Base Sepolia)

`node scripts/live-run.mjs --rpc https://sepolia.base.org --relayer … --buyer … --reviewer … --seller-address …`
(the relayer pays gas; buyer and reviewer only sign). Each case checks the balance change and an empty escrow:

| Case | Open tx | Settle tx | Result |
| --- | --- | --- | --- |
| pass | `0x10179a54232b28e046956bbdde1d2eb8bc85d5ca366f6ffd2a27b898eddec881` | `0x1b91cc45fc1a95f8efc147b38900fe4d35e7cd497ec98ce61c29ee945fc56bab` | `Released`: seller +3000, buyer -3000 |
| fail | `0x5a99f910d8f29e93603cfe1cbc065853e444bf4578dfcb03c1affb1b82be351d` | `0xbb275d6ee065c60f8691c597d57a732f67cfb4447fad3292ef8817c28aae4b7b` | `Refunded(false)`: buyer whole |
| timeout (90 s) | `0x2e9cf7c382a486e2350bf7a78202d40943a13d96a6c827164516b9934a682d0d` | `0xf0589b5e179ef4ed0c6e97d81e0a6dd00c4598037c80ad0749345dbd85fd37a5` (`refundExpired`) | `Refunded(true)`: buyer whole |

A mainnet deployment of any contract needs an audit and an explicit decision first (see README).
