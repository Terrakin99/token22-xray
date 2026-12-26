import type { GeneratedCode } from '../core/codegen.ts';
import type { ExtraAccountMetaInspection, RiskReport } from '../core/risks.ts';
import {
  formatTokenAmount,
  getExtension,
  type DecodedExtension,
  type DecodedMint,
} from '../core/tlv.ts';

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortenAddress(addr: string, head = 6, tail = 6): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

function renderCopyableAddress(addr: string | null, labelNone = 'None (revoked)'): string {
  if (!addr) {
    return `<span class="muted">${escapeHtml(labelNone)}</span>`;
  }
  return `<span class="copy-inline">
    <span class="mono" title="${escapeHtml(addr)}">${escapeHtml(addr)}</span>
    <button type="button" class="copy-btn" data-copy="${escapeHtml(addr)}">Copy</button>
  </span>`;
}

function highlightTypeScript(code: string): string {
  // Single-pass token highlighting on escaped text so HTML tags are never corrupted.
  const escaped = escapeHtml(code);
  return escaped.replace(
    /(\/\/[^\n]*)|('[^'\n]*')|\b(import|from|export|async|function|const|return|await|type)\b|\b(\d+n?)\b|\b(findAssociatedTokenPda|getTransferCheckedWithFeeInstruction|getTransferCheckedInstruction|createSolanaRpc|fetchMint|address)\b/g,
    (match, com, str, kw, num, fn) => {
      if (com) return `<span class="tok-com">${com}</span>`;
      if (str) return `<span class="tok-str">${str}</span>`;
      if (kw) return `<span class="tok-kw">${kw}</span>`;
      if (num) return `<span class="tok-num">${num}</span>`;
      if (fn) return `<span class="tok-fn">${fn}</span>`;
      return match;
    }
  );
}

function renderExtensionRows(ext: DecodedExtension): Array<[string, string]> {
  const p = ext.payload;
  switch (p.kind) {
    case 'transferFeeConfig': {
      const d = p.data;
      return [
        ['Config Authority', renderCopyableAddress(d.transferFeeConfigAuthority)],
        ['Withdraw Withheld Authority', renderCopyableAddress(d.withdrawWithheldAuthority)],
        ['Withheld Amount (Mint)', escapeHtml(d.withheldAmount.toString())],
        [
          'Active Fee',
          `${d.activeFee.transferFeeBasisPoints} bps (${(d.activeFee.transferFeeBasisPoints / 100).toFixed(2)}%), max ${d.activeFee.maximumFee.toString()}`,
        ],
        [
          'Older Epoch Fee',
          `epoch ${d.olderTransferFee.epoch.toString()}: ${d.olderTransferFee.transferFeeBasisPoints} bps, max ${d.olderTransferFee.maximumFee.toString()}`,
        ],
        [
          'Newer Epoch Fee',
          `epoch ${d.newerTransferFee.epoch.toString()}: ${d.newerTransferFee.transferFeeBasisPoints} bps, max ${d.newerTransferFee.maximumFee.toString()}`,
        ],
      ];
    }
    case 'mintCloseAuthority':
      return [['Close Authority', renderCopyableAddress(p.data.closeAuthority)]];
    case 'permanentDelegate':
      return [['Permanent Delegate', renderCopyableAddress(p.data.delegate)]];
    case 'transferHook':
      return [
        ['Hook Authority', renderCopyableAddress(p.data.authority)],
        ['Hook Program ID', renderCopyableAddress(p.data.programId, 'Null (dormant)')],
      ];
    case 'defaultAccountState':
      return [['Default Account State', escapeHtml(p.data.accountState)]];
    case 'nonTransferable':
      return [['Transferable', 'Disabled (soulbound)']];
    case 'interestBearingConfig':
      return [
        ['Rate Authority', renderCopyableAddress(p.data.rateAuthority)],
        ['Current Rate', `${p.data.currentRateBps} bps`],
        ['Pre-update Average Rate', `${p.data.preUpdateAverageRateBps} bps`],
        ['Init Timestamp', escapeHtml(p.data.initializationTimestamp.toString())],
        ['Last Update Timestamp', escapeHtml(p.data.lastUpdateTimestamp.toString())],
      ];
    case 'confidentialTransferMint':
      return [
        ['Authority', renderCopyableAddress(p.data.authority)],
        ['Auto-approve New Accounts', String(p.data.autoApproveNewAccounts)],
        [
          'Auditor ElGamal Pubkey',
          p.data.auditorElgamalPubkeyHex
            ? escapeHtml(`0x${p.data.auditorElgamalPubkeyHex}`)
            : 'None',
        ],
      ];
    case 'confidentialTransferFeeConfig':
      return [
        ['Authority', renderCopyableAddress(p.data.authority)],
        ['Harvest to Mint Enabled', String(p.data.harvestToMintEnabled)],
        [
          'Withdraw ElGamal Pubkey',
          p.data.withdrawWithheldAuthorityElgamalPubkeyHex
            ? escapeHtml(`0x${p.data.withdrawWithheldAuthorityElgamalPubkeyHex}`)
            : 'None',
        ],
      ];
    case 'metadataPointer':
      return [
        ['Authority', renderCopyableAddress(p.data.authority)],
        ['Metadata Address', renderCopyableAddress(p.data.metadataAddress)],
      ];
    case 'tokenMetadata': {
      const rows: Array<[string, string]> = [
        ['Name', escapeHtml(p.data.name)],
        ['Symbol', escapeHtml(p.data.symbol)],
        ['URI', escapeHtml(p.data.uri)],
        ['Update Authority', renderCopyableAddress(p.data.updateAuthority)],
        ['Mint', renderCopyableAddress(p.data.mint)],
      ];
      for (const [k, v] of p.data.additionalMetadata) {
        rows.push([`Extra: ${escapeHtml(k)}`, escapeHtml(v)]);
      }
      return rows;
    }
    case 'groupPointer':
      return [
        ['Authority', renderCopyableAddress(p.data.authority)],
        ['Group Address', renderCopyableAddress(p.data.groupAddress)],
      ];
    case 'groupMemberPointer':
      return [
        ['Authority', renderCopyableAddress(p.data.authority)],
        ['Member Address', renderCopyableAddress(p.data.memberAddress)],
      ];
    case 'confidentialMintBurn':
      return [
        [
          'Supply ElGamal Pubkey',
          p.data.supplyElgamalPubkeyHex
            ? `<code class="mono">${escapeHtml(p.data.supplyElgamalPubkeyHex.slice(0, 24))}...</code>`
            : '<span class="muted">None</span>',
        ],
        [
          'Confidential Supply (64B)',
          `<code class="mono">${escapeHtml(p.data.confidentialSupplyHex.slice(0, 24))}...</code>`,
        ],
        [
          'Pending Burn (64B)',
          p.data.pendingBurnHex
            ? `<code class="mono">${escapeHtml(p.data.pendingBurnHex.slice(0, 24))}...</code>`
            : '<span class="muted">Empty</span>',
        ],
      ];
    case 'scaledUiAmountConfig':
      return [
        ['Authority', renderCopyableAddress(p.data.authority)],
        ['Effective Multiplier', String(p.data.effectiveMultiplier)],
        ['Base Multiplier', String(p.data.multiplier)],
        ['New Multiplier', String(p.data.newMultiplier)],
        [
          'Effective Timestamp',
          escapeHtml(p.data.newMultiplierEffectiveTimestamp.toString()),
        ],
      ];
    case 'pausableConfig':
      return [
        ['Pause Authority', renderCopyableAddress(p.data.authority)],
        ['Currently Paused', String(p.data.paused)],
      ];
    case 'permissionedBurn':
      return [['Burn Authority', renderCopyableAddress(p.data.authority)]];
    case 'unknown':
      return [['Note', escapeHtml(p.data.note)]];
  }
}

function renderByteMap(mint: DecodedMint): string {
  const total = Math.max(mint.byteLength, 1);
  const segs: string[] = [];

  const baseBytes = Math.min(82, mint.byteLength);
  segs.push(
    `<button type="button" class="byte-seg base" style="width:${((baseBytes / total) * 100).toFixed(2)}%" title="Base Mint (bytes 0..82)">Base 82B</button>`
  );

  if (mint.byteLength > 82) {
    const padEnd = Math.min(166, mint.byteLength);
    const padBytes = padEnd - 82;
    segs.push(
      `<button type="button" class="byte-seg padding" style="width:${((padBytes / total) * 100).toFixed(2)}%" title="SPL Account padding + AccountType byte 165 (84 bytes)">Pad 84B</button>`
    );
  }

  const palette = ['ext-a', 'ext-b', 'ext-c', 'ext-d'];
  mint.extensions.forEach((ext, idx) => {
    const pct = ((ext.totalLength / total) * 100).toFixed(2);
    const cls = palette[idx % palette.length];
    segs.push(
      `<button type="button" class="byte-seg ${cls}" data-scroll-ext="${ext.typeId}" style="width:${pct}%" title="${escapeHtml(ext.name)} (${ext.totalLength} bytes at offset ${ext.byteOffset})">${escapeHtml(ext.name)}</button>`
    );
  });

  return `<div class="byte-map-bar" role="region" aria-label="Mint TLV byte layout">${segs.join('')}</div>`;
}

function renderHookSection(
  mint: DecodedMint,
  hookInspection: ExtraAccountMetaInspection | null
): string {
  const hookExt = getExtension(mint, 'transferHook');
  if (!hookExt) return '';

  if (!hookExt.programId) {
    return `
      <section class="section-card">
        <div class="section-header">
          <h2 class="section-title">Transfer Hook &amp; ExtraAccountMetaList Resolver</h2>
          <span class="section-meta">Dormant hook configuration</span>
        </div>
        <p class="page-subtitle">
          This mint includes a TransferHook TLV slot with <code>programId = null</code>, so no hook CPI runs today. However, authority ${renderCopyableAddress(hookExt.authority)} can set a live hook program later without changing the mint address.
        </p>
      </section>
    `;
  }

  const pdaAddr = hookInspection?.pdaAddress ?? '';
  const bumpText = hookInspection ? `bump ${hookInspection.pdaBump}` : '';
  const decoded = hookInspection?.decoded ?? null;

  let bodyHtml = '';
  if (hookInspection?.status === 'missing-pda') {
    bodyHtml = `<p class="status-bar error">No ExtraAccountMetaList account exists on-chain at ${escapeHtml(pdaAddr)}.</p>`;
  } else if (hookInspection?.status === 'decode-error') {
    bodyHtml = `<p class="status-bar error">Failed to decode ExtraAccountMetaList: ${escapeHtml(hookInspection.errorMessage ?? 'Unknown error')}</p>`;
  } else if (decoded) {
    const rows = decoded.entries
      .map((entry) => {
        const access = [
          entry.isWritable ? 'Writable' : 'Readonly',
          entry.isSigner ? 'Signer' : null,
        ]
          .filter(Boolean)
          .join(' + ');

        const resolvedCell = entry.resolvedAddress
          ? renderCopyableAddress(entry.resolvedAddress) +
            (entry.resolvedBump !== null ? ` <span class="section-meta">(bump ${entry.resolvedBump})</span>` : '')
          : `<span class="section-meta">Resolved at transfer runtime</span>`;

        return `
          <tr>
            <td class="mono">#${entry.txAccountIndex}</td>
            <td>${escapeHtml(access)}</td>
            <td>${escapeHtml(entry.kindLabel)}</td>
            <td class="mono">${escapeHtml(entry.ruleSummary)}</td>
            <td>${resolvedCell}</td>
          </tr>
        `;
      })
      .join('');

    bodyHtml = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Tx slot</th>
              <th>Access</th>
              <th>Resolution kind</th>
              <th>Seed / data rule</th>
              <th>Resolved address</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  return `
    <section class="section-card">
      <div class="section-header">
        <h2 class="section-title">Transfer Hook &amp; ExtraAccountMetaList Resolver</h2>
        <span class="section-meta">${decoded ? `${decoded.count} extra account(s) decoded` : bumpText}</span>
      </div>

      <div class="hook-meta-grid">
        <div class="stat-cell">
          <div class="stat-label">Hook program ID</div>
          <div class="stat-value">${renderCopyableAddress(hookExt.programId)}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">ExtraAccountMetaList PDA (${escapeHtml(bumpText)})</div>
          <div class="stat-value">${renderCopyableAddress(pdaAddr)}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">Execute discriminator</div>
          <div class="stat-value mono">${
            decoded
              ? `${escapeHtml(decoded.discriminatorHex)} (${decoded.discriminatorValid ? 'valid' : 'mismatch'})`
              : 'Pending'
          }</div>
        </div>
      </div>

      ${bodyHtml}
    </section>
  `;
}

export function renderInspectionWorkspace(params: {
  mint: DecodedMint;
  hookInspection: ExtraAccountMetaInspection | null;
  risks: RiskReport;
  code: GeneratedCode;
  activeCodeTab: 'transfer' | 'inspect';
}): string {
  const { mint, hookInspection, risks, code, activeCodeTab } = params;
  const meta = getExtension(mint, 'tokenMetadata');
  const titleName = meta?.name ? `${meta.name} (${meta.symbol})` : shortenAddress(mint.address);
  const formattedSupply = formatTokenAmount(mint.base.supply, mint.base.decimals);
  const programLabel =
    mint.programKind === 'token-2022'
      ? 'Token-2022 (Extensions)'
      : 'Legacy SPL Token';

  const findingsRows = risks.findings
    .map(
      (f) => `
      <tr>
        <td><span class="severity-cell ${f.severity}">${f.severity}</span></td>
        <td><strong>${escapeHtml(f.title)}</strong></td>
        <td>${escapeHtml(f.detail)}</td>
        <td>${escapeHtml(f.mitigation)}</td>
      </tr>
    `
    )
    .join('');

  const extensionsHtml =
    mint.extensions.length === 0
      ? `<p class="page-subtitle">No TLV extensions attached to this mint.</p>`
      : `<div class="ext-list">
          ${mint.extensions
            .map((ext, idx) => {
              const kvRows = renderExtensionRows(ext)
                .map(
                  ([k, v]) => `
                  <tr>
                    <td class="kv-key">${escapeHtml(k)}</td>
                    <td class="kv-val">${v}</td>
                  </tr>
                `
                )
                .join('');
              return `
                <details class="ext-item" id="ext-${ext.typeId}" ${idx < 3 ? 'open' : ''}>
                  <summary class="ext-summary">
                    <span>${escapeHtml(ext.name)} (Type ${ext.typeId})</span>
                    <span class="ext-bytes-meta">offset ${ext.byteOffset} | ${ext.valueLength}B payload</span>
                  </summary>
                  <div class="ext-body">
                    <table class="kv-table"><tbody>${kvRows}</tbody></table>
                    <div class="raw-hex-box">Raw TLV value (${ext.valueLength} bytes): ${escapeHtml(ext.rawHex || '(empty)')}</div>
                  </div>
                </details>
              `;
            })
            .join('')}
        </div>`;

  const shownCode = activeCodeTab === 'transfer' ? code.transferCode : code.inspectCode;

  return `
    <section class="section-card">
      <div class="section-header">
        <h2 class="section-title">${escapeHtml(titleName)}</h2>
        <span class="section-meta">${mint.byteLength} bytes | ${mint.extensions.length} TLV extension(s)</span>
      </div>

      <div class="overview-grid">
        <div class="stat-cell">
          <div class="stat-label">Mint address</div>
          <div class="stat-value">${renderCopyableAddress(mint.address)}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">Token program</div>
          <div class="stat-value">${escapeHtml(programLabel)}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">Supply and decimals</div>
          <div class="stat-value">${escapeHtml(formattedSupply)} (${mint.base.decimals} decimals)</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">Authorities</div>
          <div class="stat-value">
            Mint: ${mint.base.mintAuthority ? escapeHtml(shortenAddress(mint.base.mintAuthority)) : 'Revoked'}<br />
            Freeze: ${mint.base.freezeAuthority ? escapeHtml(shortenAddress(mint.base.freezeAuthority)) : 'Revoked'}
          </div>
        </div>
      </div>
    </section>

    <section class="section-card">
      <div class="section-header">
        <h2 class="section-title">Silent Failure &amp; Security Risk Scorecard</h2>
        <span class="section-meta">${risks.findings.length} check(s) flagged</span>
      </div>

      <div class="risk-banner ${risks.overallLevel}">
        <span class="risk-banner-title">${escapeHtml(risks.scoreLabel)}</span>
        <span class="risk-banner-summary">${escapeHtml(risks.summary)}</span>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Severity</th>
              <th>Finding</th>
              <th>What happens on-chain</th>
              <th>Required mitigation</th>
            </tr>
          </thead>
          <tbody>${findingsRows}</tbody>
        </table>
      </div>

      <ul class="checklist">
        ${risks.compatibilityChecklist.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
      </ul>
    </section>

    ${renderHookSection(mint, hookInspection)}

    <section class="section-card">
      <div class="section-header">
        <h2 class="section-title">Mint TLV Byte Map &amp; Decoded Extensions</h2>
        <span class="section-meta">Account size ${mint.byteLength} bytes</span>
      </div>
      ${renderByteMap(mint)}
      ${extensionsHtml}
    </section>

    <section class="section-card">
      <div class="code-toolbar">
        <h2 class="section-title">@solana/kit (v2) TypeScript</h2>
        <div class="topbar-controls">
          <div class="segmented" role="group" aria-label="Code snippet mode">
            <button type="button" class="seg-btn ${activeCodeTab === 'transfer' ? 'active' : ''}" data-code-tab="transfer">Transfer code</button>
            <button type="button" class="seg-btn ${activeCodeTab === 'inspect' ? 'active' : ''}" data-code-tab="inspect">Mint fetch code</button>
          </div>
          <button type="button" id="copy-code-btn" class="ghost-btn">Copy TypeScript</button>
        </div>
      </div>
      <pre class="code-block"><code>${highlightTypeScript(shownCode)}</code></pre>
    </section>
  `;
}
