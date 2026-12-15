import type { PendingDivergenceItem } from '@/services/people-clt-reconciliation.service';

export interface DivergenceReportMeta {
  title?: string;
  generatedAt?: string;
  fileNames?: string[];
  competencias?: string[];
  filterLabel?: string;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBrl(val: number): string {
  const n = Number(val) || 0;
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatCompLabel(comp: string): string {
  if (!comp) return '-';
  const parts = String(comp).split('-');
  if (parts.length >= 2) return `${parts[1]}/${parts[0]}`;
  return comp;
}

function statusBadgeHtml(status: PendingDivergenceItem['status']): string {
  if (status === 'RESOLVIDA') {
    return '<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;background:#d1fae5;color:#065f46;border:1px solid #a7f3d0;">Resolvida</span>';
  }
  if (status === 'DESCARTADA') {
    return '<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;">Descartada</span>';
  }
  return '<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;background:#fef3c7;color:#92400e;border:1px solid #fde68a;">Pendente</span>';
}

/**
 * Gera relatório HTML executivo para impressão/PDF das divergências CLT pendentes para tratativas.
 * Segue estritamente paleta sóbria slate / amber / emerald / sky (zero roxo/violeta) e proteção XSS.
 */
export function generateDivergenceReportHtml(
  items: PendingDivergenceItem[],
  meta: DivergenceReportMeta = {}
): string {
  const title = meta.title || 'Relatório Final de Divergências CLT — Tratativas RH & Contabilidade';
  const generatedAt = meta.generatedAt || new Date().toLocaleString('pt-BR');

  const pendingItems = items.filter((i) => i.status === 'PENDENTE');
  const resolvedItems = items.filter((i) => i.status === 'RESOLVIDA');
  const totalDeltaAbs = items.reduce((s, i) => s + Math.abs(Number(i.deltaAbs || 0)), 0);
  const netDelta = items.reduce((s, i) => s + Number(i.deltaAbs || 0), 0);
  const distinctComps = Array.from(new Set(items.map((i) => i.competencia).filter(Boolean))).sort();

  const rowsHtml =
    items.length === 0
      ? `<tr><td colspan="9" style="text-align:center;padding:24px;color:#64748b;">Nenhuma divergência registrada para o filtro selecionado.</td></tr>`
      : items
          .map((item, idx) => {
            const deltaPctText =
              item.deltaPct !== null && item.deltaPct !== undefined
                ? ` (${item.deltaPct > 0 ? '+' : ''}${item.deltaPct.toFixed(1)}%)`
                : '';
            const deltaColor =
              item.deltaAbs > 0 ? '#0369a1' : item.deltaAbs < 0 ? '#b91c1c' : '#475569';
            const noteLine = [item.reason, item.auditorNote ? `Obs. Auditor: ${item.auditorNote}` : '', item.resolutionNote ? `Tratativa: ${item.resolutionNote}` : '']
              .filter(Boolean)
              .join(' • ');

            return `
            <tr style="border-bottom:1px solid #e2e8f0;background:${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
              <td style="padding:8px 10px;font-weight:700;color:#0f172a;">${escapeHtml(item.employeeName)}${item.cpf ? `<div style="font-size:10px;color:#64748b;font-weight:500;">${escapeHtml(item.cpf)}</div>` : ''}</td>
              <td style="padding:8px 10px;color:#334155;white-space:nowrap;">${escapeHtml(item.empresa || '-')}</td>
              <td style="padding:8px 10px;color:#0f172a;font-weight:600;white-space:nowrap;">${escapeHtml(formatCompLabel(item.competencia))}</td>
              <td style="padding:8px 10px;color:#0f172a;font-weight:600;">${escapeHtml(item.categoryLabel)}</td>
              <td style="padding:8px 10px;text-align:right;font-variant-numeric:tabular-nums;color:#334155;">${escapeHtml(formatBrl(item.currentValue))}</td>
              <td style="padding:8px 10px;text-align:right;font-variant-numeric:tabular-nums;font-weight:700;color:#0f172a;">${escapeHtml(formatBrl(item.reportedValue))}</td>
              <td style="padding:8px 10px;text-align:right;font-variant-numeric:tabular-nums;font-weight:700;color:${deltaColor};white-space:nowrap;">${escapeHtml(formatBrl(item.deltaAbs))}${escapeHtml(deltaPctText)}</td>
              <td style="padding:8px 10px;font-size:11px;color:#334155;">
                <div style="font-weight:600;color:#1e293b;">${escapeHtml(noteLine)}</div>
                <div style="font-size:10px;color:#64748b;margin-top:2px;">Origem: ${escapeHtml(item.sourceSummary)}</div>
              </td>
              <td style="padding:8px 10px;text-align:center;">${statusBadgeHtml(item.status)}</td>
            </tr>`;
          })
          .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 16px; background: #ffffff; }
    .header { border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
    .title { font-size: 18px; font-weight: 800; margin: 0; color: #0f172a; }
    .sub { font-size: 11px; color: #475569; margin-top: 4px; }
    .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi-label { font-size: 10px; text-transform: uppercase; font-weight: 700; color: #64748b; letter-spacing: 0.04em; }
    .kpi-value { font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 3px; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th { background: #0f172a; color: #ffffff; padding: 8px 10px; text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.03em; }
    th.num { text-align: right; }
    th.center { text-align: center; }
    .footer { margin-top: 18px; padding-top: 10px; border-top: 1px dashed #cbd5e1; font-size: 10px; color: #64748b; display: flex; justify-content: space-between; }
    @media print {
      body { padding: 0; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">${escapeHtml(title)}</h1>
      <div class="sub">
        Gerado em: ${escapeHtml(generatedAt)}
        ${meta.filterLabel ? ` • Filtro: ${escapeHtml(meta.filterLabel)}` : ''}
        ${meta.fileNames?.length ? ` • Arquivos: ${escapeHtml(meta.fileNames.join(', '))}` : ''}
      </div>
    </div>
    <div style="text-align:right;font-size:11px;color:#334155;">
      <strong>Competências:</strong> ${escapeHtml(distinctComps.map(formatCompLabel).join(', ') || 'Todas')}
    </div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">Divergências Listadas</div>
      <div class="kpi-value">${items.length} <span style="font-size:11px;font-weight:600;color:#92400e;">(${pendingItems.length} pendentes / ${resolvedItems.length} resolvidas)</span></div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Soma Absoluta das Diferenças</div>
      <div class="kpi-value">${escapeHtml(formatBrl(totalDeltaAbs))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Diferença Líquida (Relatório - Banco)</div>
      <div class="kpi-value">${escapeHtml(formatBrl(netDelta))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Competências Impactadas</div>
      <div class="kpi-value">${distinctComps.length}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Colaborador</th>
        <th>Empresa</th>
        <th>Competência</th>
        <th>Categoria RH</th>
        <th class="num">Valor no Banco</th>
        <th class="num">Valor Relatório</th>
        <th class="num">Diferença</th>
        <th>Motivo / Origem / Tratativa</th>
        <th class="center">Status</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="footer">
    <span>Sistema Executivo People & Custos CLT • Documento para conferência e tratativa contábil/RH</span>
    <span>Responsável pela tratativa: _______________________________________ Data: ____/____/______</span>
  </div>
</body>
</html>`;
}

/**
 * Exporta divergências em CSV padrão Excel Brasil (UTF-8 com BOM, separador `;`).
 */
export function generateDivergenceReportCsv(items: PendingDivergenceItem[]): string {
  const headers = [
    'Status',
    'Colaborador',
    'CPF',
    'Empresa',
    'Competencia',
    'Categoria_RH',
    'Valor_Banco',
    'Valor_Relatorio',
    'Diferenca_R$',
    'Diferenca_%',
    'Decisao',
    'Motivo',
    'Observacao_Auditor',
    'Nota_Tratativa',
    'Origem',
  ];

  const escapeCsv = (val: unknown) => {
    const s = String(val ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""');
    return `"${s}"`;
  };

  const formatNumBr = (val: number | null | undefined) => {
    if (val === null || val === undefined) return '';
    return Number(val).toFixed(2).replace('.', ',');
  };

  const lines = [headers.map(escapeCsv).join(';')];
  for (const it of items) {
    lines.push(
      [
        it.status,
        it.employeeName,
        it.cpf,
        it.empresa,
        formatCompLabel(it.competencia),
        it.categoryLabel,
        formatNumBr(it.currentValue),
        formatNumBr(it.reportedValue),
        formatNumBr(it.deltaAbs),
        it.deltaPct !== null && it.deltaPct !== undefined ? formatNumBr(it.deltaPct) + '%' : '',
        it.decisionTaken,
        it.reason,
        it.auditorNote || '',
        it.resolutionNote || '',
        it.sourceSummary,
      ]
        .map(escapeCsv)
        .join(';')
    );
  }

  return '\uFEFF' + lines.join('\r\n');
}
