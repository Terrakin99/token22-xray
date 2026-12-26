import type { SolanaCluster } from './rpc.ts';

export interface MintPreset {
  id: string;
  label: string;
  ticker: string;
  cluster: SolanaCluster;
  address: string;
  note: string;
}

export const MAINNET_PRESETS: MintPreset[] = [
  {
    id: 'usdg',
    label: 'USDG',
    ticker: 'USDG',
    cluster: 'mainnet',
    address: '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH',
    note: 'Paxos Global Dollar, 8 extensions, dormant transfer hook',
  },
  {
    id: 'pyusd',
    label: 'PYUSD',
    ticker: 'PYUSD',
    cluster: 'mainnet',
    address: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
    note: 'PayPal USD, 8 extensions, dormant transfer hook',
  },
  {
    id: 'buidl',
    label: 'BUIDL (Transfer Hook)',
    ticker: 'BUIDL',
    cluster: 'mainnet',
    address: 'GyWgeqpy5GueU2YbkE8xqUeVEokCMMCEeUrfbtMw6phr',
    note: 'BlackRock BUIDL, active Transfer Hook + ExtraAccountMetaList PDA',
  },
  {
    id: 'bern',
    label: 'BERN (Transfer Fee)',
    ticker: 'BERN',
    cluster: 'mainnet',
    address: 'CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo',
    note: 'BonkEarn, active non-zero Transfer Fee',
  },
  {
    id: 'ondo',
    label: 'Ondo RWA',
    ticker: 'LUNRon',
    cluster: 'mainnet',
    address: 'DiDWPZ7vQXfpaeQ8BX68XuDYeiQLv7diDxdeUpaondo',
    note: 'Ondo tokenized equity, Pausable + ScaledUiAmount + DefaultAccountState',
  },
];
