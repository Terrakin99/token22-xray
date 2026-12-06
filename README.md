# Token22 X-Ray

Token22 X-Ray inspects Solana Token-2022 mints (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) directly in your browser. Paste any Mainnet or Devnet mint address to decode its raw TLV extension bytes, resolve Transfer Hook `ExtraAccountMetaList` PDAs on-chain, review custody and compatibility risks, and copy `@solana/kit` (v2) TypeScript transfer code.

Live demo: [https://terrakin99.github.io/token22-xray/](https://terrakin99.github.io/token22-xray/)

## Features

Token22 X-Ray runs locally with zero backend server, using CORS-ready Solana JSON-RPC endpoints (with Mainnet fallback and a custom RPC field):

- **Raw TLV decoder & byte map:** Parses the 82-byte base Mint and every Token-2022 TLV block, drawing a proportional byte layout from offset `0` to the end of the account.
- **Live `ExtraAccountMetaList` PDA resolver:** When `TransferHook` is present, derives the `["extra-account-metas", mint]` PDA in the browser using Web Crypto SHA-256 and an Ed25519 off-curve check, verifies the `692565c54bfb661a` Execute discriminator, and decodes each `ExtraAccountMeta` slot.
- **Risk scorecard:** Flags custody and integration traps in plain English, including Permanent Delegate, Freeze Authority, dormant Transfer Hook authorities (`programId = null`), non-zero Transfer Fees, Pausable switches, Default Frozen accounts, and Scaled UI multipliers.
- **`@solana/kit` (v2) code generator:** Outputs TypeScript using `@solana/kit` and `@solana-program/token-2022` (or `@solana-program/token` for legacy SPL), pre-wired with decimals, ATA derivation, fee calculation (`getTransferCheckedWithFeeInstruction`), or resolved Transfer Hook accounts.

## Verified Mainnet Presets

| Asset | Mint Address | What Token22 X-Ray Surfaces Live |
| :--- | :--- | :--- |
| **USDG (Global Dollar)** | `2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH` | 866 bytes, 8 TLV extensions, active Permanent Delegate, Freeze Authority, and dormant Transfer Hook authority (`programId = null`) |
| **PYUSD (PayPal USD)** | `2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo` | 866 bytes, 8 TLV extensions, Permanent Delegate, Freeze Authority, and dormant Transfer Hook authority |
| **BUIDL (BlackRock)** | `GyWgeqpy5GueU2YbkE8xqUeVEokCMMCEeUrfbtMw6phr` | 554 bytes, 5 extensions, active Transfer Hook (`FsE8mCJyvgMzqJbfHbJQm3iuf3cRZC6n2vZi1Q8rQCy2`), live `ExtraAccountMetaList` PDA `GvEzD8fUqm65Bdzra3wS4w5KiA8sDpgiku9pNmRopajq` (bump 253, 9 extra accounts decoded) |
| **BERN (BonkEarn)** | `CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo` | 278 bytes, active `TransferFeeConfig` (269 bps / 2.69% fee) |
| **Ondo RWA (LUNRon)** | `DiDWPZ7vQXfpaeQ8BX68XuDYeiQLv7diDxdeUpaondo` | 661 bytes, `ScaledUiAmountConfig`, `PausableConfig`, `DefaultAccountState`, `ConfidentialTransferMint`, `TokenMetadata` |

## Supported Extensions & Hook Resolution Modes

### Token-2022 TLV Extensions
`TransferFeeConfig` (type 1), `MintCloseAuthority` (3), `ConfidentialTransferMint` (4), `DefaultAccountState` (6), `NonTransferable` (9), `InterestBearingConfig` (10), `PermanentDelegate` (12), `TransferHook` (14), `ConfidentialTransferFeeConfig` (16), `MetadataPointer` (18), `TokenMetadata` (19, including Borsh extra key-value pairs), `GroupPointer` (20), `GroupMemberPointer` (22), `ConfidentialMintBurn` (24), `ScaledUiAmountConfig` (25), `PausableConfig` (26), plus raw hex inspection for unrecognized future TLV types.

### `ExtraAccountMetaList` Discriminators
- `0`: Static `Pubkey`
- `1`: Hook-owned PDA (`Seed::Literal`, `Seed::InstructionData`, `Seed::AccountKey`, `Seed::AccountData`)
- `2`: `PubkeyData` extracted from `InstructionData` or `AccountData`
- `128..255`: External program PDA owned by an account at index `discriminator - 128`

When a PDA entry depends only on literals and known keys (such as `mint`, the `ExtraAccountMetaList` PDA, or earlier resolved static entries), Token22 X-Ray derives and prints the concrete Base58 PDA address directly in the table.

## Local Development & Tests

```bash
npm install
npm test        # Runs Vitest suite against real Mainnet account fixtures
npm run dev     # Starts local Vite dev server
npm run build   # Type-checks and builds static ./dist bundle
```

To refresh the saved Mainnet binary fixtures in `tests/fixtures/`:

```bash
npm run fetch-fixtures
```

## Architecture

- `src/core/base58.ts`: Browser-native Base58, Base64, and optional pubkey decoders (zero Node polyfills).
- `src/core/pda.ts`: Web Crypto SHA-256 + BigInt Ed25519 off-curve check for `findProgramAddress`.
- `src/core/rpc.ts`: Browser JSON-RPC client with Mainnet fallback pool (`solana-rpc.publicnode.com`, `solana.leorpc.com`, `solana.publicnode.com`) and Devnet support.
- `src/core/tlv.ts`: Token-2022 Mint and TLV extension parser.
- `src/core/extraAccountMetas.ts`: `ExtraAccountMetaList` TLV decoder and deterministic PDA resolver.
- `src/core/risks.ts`: Plain-English security and integration risk analyzer.
- `src/core/codegen.ts`: `@solana/kit` v2 TypeScript snippet generator.
- `tests/`: Unit tests verified against real Mainnet account dumps (`usdg.json`, `pyusd.json`, `buidl.json`, `buidl_extra_metas.json`, `bern.json`, `ondo.json`, `usdc_legacy.json`).

Built by **Terrakin** ([@Terrakin9](https://x.com/Terrakin9), [@Terrakin99](https://github.com/Terrakin99)). Released under the [MIT License](./LICENSE).
