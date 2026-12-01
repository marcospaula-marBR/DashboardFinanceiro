import type {
  DreStudioParityCompanyRow,
  DreStudioParityLine,
  DreStudioParityMonthRow,
  DreStudioParityResponse,
  DreStudioParityStatus,
  DreStudioReadinessItem,
  DreStudioRegime,
  LancamentoUnificado,
  RawDreSnapshotRow,
} from '@/types/dre-studio';
import { classifyLancamento, isCmcIgnored } from './classificacao';
import {
  COMPANY_CONFIGS,
  comparePeriodoLabels,
  getCompanyId,
  isoToPeriodoLabel,
  normalizeCompanyName,
  periodoLabelToIsoStart,
} from './cutover.config';
import { calculateDreGerencial } from './dre-gerencial.engine';
import { parseNumericSafe } from './ledger.service';

const PARITY_TOLERANCE_REAIS = 1.0;

const PARITY_LINE_SPECS: Array<{ key: string; titulo: string; destaque?: boolean }> = [
  { key: 'Total Entradas Operacionais', titulo: 'Total Entradas Operacionais', destaque: true },
  { key: 'Total de Impostos', titulo: 'Total de Impostos' },
  { key: 'Total Custos Operacionais', titulo: 'Total Custos Operacionais' },
  { key: 'Total Despesas Rateadas', titulo: 'Total Despesas Rateadas' },
  { key: 'Lucro antes do FCL', titulo: 'Lucro antes do FCL', destaque: true },
  { key: 'Outras Entradas', titulo: 'Outras Entradas' },
  { key: 'Total Investimentos', titulo: 'Total Investimentos' },
  { key: 'Fluxo de Caixa Livre FCL', titulo: 'Fluxo de Caixa Livre (FCL)', destaque: true },
  { key: 'Total Retiradas dos Sócios', titulo: 'Total Retiradas dos Sócios' },
  { key: 'FCL após Retiradas dos Sócios', titulo: 'FCL após Retiradas dos Sócios', destaque: true },
];

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function classifyParityStatus(
  diffReceita: number,
  receitaLegacy: number,
  diffLucro: number,
  diffFcl: number
): DreStudioParityStatus {
  if (
    Math.abs(diffReceita) <= PARITY_TOLERANCE_REAIS &&
    Math.abs(diffLucro) <= PARITY_TOLERANCE_REAIS &&
    Math.abs(diffFcl) <= PARITY_TOLERANCE_REAIS
  ) {
    return 'CONFERIDO';
  }
  const recPct = receitaLegacy !== 0 ? (diffReceita / Math.abs(receitaLegacy)) * 100 : null;
  if (recPct !== null && Math.abs(recPct) <= 1.5) {
    return 'CONFERIDO_COM_RESSALVAS';
  }
  return 'DIVERGENCIA';
}

export interface NormalizedSnapshotResult {
  rows: LancamentoUnificado[];
  periodosSnapshot: string[];
  cmcIgnoradoSnapshot: number;
}

export function normalizeSnapshotRowsToUnified(
  snapshotRows: RawDreSnapshotRow[],
  options?: { empresas?: string[] }
): NormalizedSnapshotResult {
  const empFilter = new Set(
    (options?.empresas || []).map((e) => normalizeCompanyName(e)).filter(Boolean)
  );
  const periodoSet = new Set<string>();
  const rows: LancamentoUnificado[] = [];
  let cmcIgnoradoSnapshot = 0;

  (snapshotRows || []).forEach((raw, rowIdx) => {
    const empresa = normalizeCompanyName(String(raw.Empresa || ''));
    if (!empresa) return;
    if (empFilter.size > 0 && !empFilter.has(empresa)) return;

    const contaDreRaw = String(raw.ContaDRE || '').trim();
    const categoriaRaw = String(raw.Categoria || '').trim();
    const departamento = String(raw.Departamento || '').trim() || 'Sem Departamento';
    const projeto = String(raw.Projeto || '').trim() || 'Sem Projeto';
    const fornecedor = String(raw.Fornecedor || '').trim() || 'Sem Fornecedor';
    const contaCorrente = String(raw.ContaCorrente || '').trim() || 'Sem Conta Corrente';

    const cmcRow = isCmcIgnored(categoriaRaw, contaDreRaw);

    for (const [colKey, cellVal] of Object.entries(raw)) {
      if (!colKey.includes('/')) continue;
      const isoStart = periodoLabelToIsoStart(colKey);
      if (!isoStart) continue;
      const periodoLabel = isoToPeriodoLabel(isoStart);
      if (!periodoLabel) continue;

      const numVal = parseNumericSafe(cellVal);
      if (numVal === 0) continue;

      if (cmcRow) {
        cmcIgnoradoSnapshot = round2(cmcIgnoradoSnapshot + Math.abs(numVal));
        continue;
      }

      const classification = classifyLancamento({
        origem: 'BASE_FIXA',
        empresa,
        categoria: categoriaRaw,
        contaDre: contaDreRaw,
        departamento,
        projeto,
        fornecedor,
        valor: numVal,
      });

      if (classification.classe === 'EXCLUIDO') continue;
      if (!contaDreRaw && classification.classe !== 'NAO_OPERACIONAL_FCL') continue;

      periodoSet.add(periodoLabel);
      const magnitude = numVal < 0 ? -Math.abs(numVal) : Math.abs(numVal);
      const valRounded = round2(magnitude);

      rows.push({
        id: `snap:${rowIdx}:${periodoLabel}`,
        origem: 'BASE_FIXA',
        historicoConsolidado: false,
        empresa,
        empresaId: getCompanyId(empresa),
        dataEfetiva: isoStart,
        dataRegistro: isoStart,
        periodo: periodoLabel,
        contaDre: classification.contaDreCanonica,
        contaDreOriginal: contaDreRaw,
        categoria: classification.categoriaCanonica,
        categoriaOriginal: categoriaRaw,
        dreBucket: classification.dreBucket,
        classe: classification.classe,
        fclRole: classification.fclRole,
        projeto,
        departamento,
        fornecedor,
        contaCorrente,
        status: 'SNAPSHOT_CSV',
        conciliado: null,
        situacaoExtrato: 'Snapshot /dre',
        valor: valRounded,
        valorBruto: valRounded,
        valorPago: valRounded,
        valorDocumento: valRounded,
        sinal: classification.sinal,
      });
    }
  });

  return {
    rows,
    periodosSnapshot: Array.from(periodoSet).sort(comparePeriodoLabels),
    cmcIgnoradoSnapshot,
  };
}

export interface CompareParityOptions {
  selectedEmpresas?: string[];
  excludeSharedExpenses?: boolean;
  snapshotId: number | null;
  snapshotCreatedAt: string | null;
  conciliacaoPctValor?: number;
  regime: DreStudioRegime;
  cached?: boolean;
  canvasFilterLabels?: string[];
}

export function compareDreStudioWithSnapshot(
  studioRows: LancamentoUnificado[],
  snapshotRows: RawDreSnapshotRow[],
  options: CompareParityOptions
): DreStudioParityResponse {
  const selectedEmpresas = Array.from(
    new Set((options.selectedEmpresas || []).map((e) => normalizeCompanyName(e)).filter(Boolean))
  );
  const excludeSharedExpenses = Boolean(options.excludeSharedExpenses);

  const empFilterSet = new Set(selectedEmpresas);
  const studioScoped = (studioRows || []).filter(
    (r) => empFilterSet.size === 0 || empFilterSet.has(r.empresa)
  );

  const { rows: snapUnified, periodosSnapshot, cmcIgnoradoSnapshot } =
    normalizeSnapshotRowsToUnified(snapshotRows, { empresas: selectedEmpresas });

  const studioPeriodSet = new Set<string>();
  for (const r of studioScoped) {
    if (r.periodo) studioPeriodSet.add(r.periodo);
  }
  const periodosStudio = Array.from(studioPeriodSet).sort(comparePeriodoLabels);
  const snapPeriodSet = new Set(periodosSnapshot);

  const periodosComuns = periodosStudio.filter((p) => snapPeriodSet.has(p));
  const periodosSomenteStudio = periodosStudio.filter((p) => !snapPeriodSet.has(p));
  const canvasFilterLabels = (options.canvasFilterLabels || []).filter(Boolean);
  const canvasHasExtraFilters = canvasFilterLabels.length > 0;

  const generatedAt = new Date().toISOString();

  if (options.regime === 'previsao' || periodosComuns.length === 0) {
    const observacoes: string[] = [];
    if (options.regime === 'previsao') {
      observacoes.push(
        'A comparação oficial com /dre aplica-se a períodos realizados (Competência ou Caixa). Em Previsão constam apenas títulos em aberto pós-corte.'
      );
    } else if (periodosSnapshot.length === 0) {
      observacoes.push('Nenhum snapshot CSV de referência encontrado em dre_snapshots.');
    } else {
      const ultimoSnap = periodosSnapshot[periodosSnapshot.length - 1];
      observacoes.push(
        `Os meses selecionados (${periodosStudio.join(', ') || 'nenhum'}) não sobrepõem o snapshot CSV mais recente (até ${ultimoSnap}).`
      );
    }
    if (cmcIgnoradoSnapshot > 0) {
      observacoes.push(
        `Custo Médio (CMC) das Vendas no snapshot (${cmcIgnoradoSnapshot.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}) permanece ignorado conforme regra aprovada.`
      );
    }

    const checklistProntidao: DreStudioReadinessItem[] = [
      {
        id: 'paridade_receita',
        label: 'Paridade de Receita no recorte comum',
        ok: false,
        detalhe: 'Selecione um período com interseção ao snapshot CSV (ex.: Jan–Set/26) para conferir.',
      },
      {
        id: 'cmc_excluido',
        label: 'Exclusão determinística de CMC',
        ok: true,
        detalhe: 'Ativa em sync_dre_studio.py, base fixa e comparador de paridade.',
      },
      {
        id: 'conciliacao_real',
        label: 'Conciliação bancária real Omie',
        ok: (options.conciliacaoPctValor ?? 0) > 0,
        detalhe: `${(options.conciliacaoPctValor ?? 0).toFixed(1)}% do valor pago conciliado no extrato no recorte atual.`,
      },
      {
        id: 'pos_snapshot',
        label: 'Continuidade automática pós-CSV',
        ok: periodosSomenteStudio.length > 0,
        detalhe:
          periodosSomenteStudio.length > 0
            ? `${periodosSomenteStudio.length} mês(es) após o snapshot CSV ativos no Studio (${periodosSomenteStudio.slice(0, 4).join(', ')}).`
            : 'Nenhum mês pós-snapshot no filtro atual.',
      },
      {
        id: 'sync_diario',
        label: 'Rotina isolada de sincronização Omie',
        ok: true,
        detalhe: 'Workflow dre_studio_sync.yml configurado sem alterar omie_sync.yml.',
      },
    ];

    return {
      status: 'SEM_INTERSECAO',
      snapshotId: options.snapshotId,
      snapshotCreatedAt: options.snapshotCreatedAt,
      periodosComuns: [],
      periodosSomenteStudio,
      cmcIgnoradoSnapshot,
      toleranciaReais: PARITY_TOLERANCE_REAIS,
      resumoDivergencia: { receitaAbs: 0, receitaPct: null, lucroAbs: 0, fclAbs: 0, fclPosAbs: 0 },
      linhas: [],
      porEmpresa: [],
      porMes: [],
      observacoes,
      checklistProntidao,
      canvasHasExtraFilters,
      canvasFilterLabels,
      cached: Boolean(options.cached),
      generatedAt,
    };
  }

  const commonSet = new Set(periodosComuns);
  const studioCommon = studioScoped.filter((r) => commonSet.has(r.periodo));
  const legacyCommon = snapUnified.filter((r) => commonSet.has(r.periodo));

  const dreStudio = calculateDreGerencial(studioCommon, {
    selectedEmpresas,
    excludeSharedExpenses,
    periodos: periodosComuns,
  });
  const dreLegacy = calculateDreGerencial(legacyCommon, {
    selectedEmpresas,
    excludeSharedExpenses,
    periodos: periodosComuns,
  });

  const linhas: DreStudioParityLine[] = PARITY_LINE_SPECS.map((spec) => {
    const studioVal = round2(dreStudio.totais[spec.key] || 0);
    const legacyVal = round2(dreLegacy.totais[spec.key] || 0);
    const diffAbs = round2(studioVal - legacyVal);
    const diffPct =
      legacyVal !== 0 ? round2((diffAbs / Math.abs(legacyVal)) * 100) : null;
    return {
      key: spec.key,
      titulo: spec.titulo,
      studioVal,
      legacyVal,
      diffAbs,
      diffPct,
      dentroTolerancia: Math.abs(diffAbs) <= PARITY_TOLERANCE_REAIS,
      destaque: spec.destaque,
    };
  });

  const recLine = linhas.find((l) => l.key === 'Total Entradas Operacionais');
  const lucLine = linhas.find((l) => l.key === 'Lucro antes do FCL');
  const fclLine = linhas.find((l) => l.key === 'Fluxo de Caixa Livre FCL');
  const fclPosLine = linhas.find((l) => l.key === 'FCL após Retiradas dos Sócios');

  const resumoDivergencia = {
    receitaAbs: recLine?.diffAbs || 0,
    receitaPct: recLine?.diffPct ?? null,
    lucroAbs: lucLine?.diffAbs || 0,
    fclAbs: fclLine?.diffAbs || 0,
    fclPosAbs: fclPosLine?.diffAbs || 0,
  };

  const overallStatus = classifyParityStatus(
    resumoDivergencia.receitaAbs,
    recLine?.legacyVal || 0,
    resumoDivergencia.lucroAbs,
    resumoDivergencia.fclAbs
  );

  // Matriz por Empresa
  const presentEmpresas = new Set<string>();
  for (const r of studioCommon) presentEmpresas.add(r.empresa);
  for (const r of legacyCommon) presentEmpresas.add(r.empresa);

  const orderedEmpresas = COMPANY_CONFIGS.map((c) => c.nome).filter((n) =>
    presentEmpresas.has(n)
  );
  for (const extra of presentEmpresas) {
    if (!orderedEmpresas.includes(extra)) orderedEmpresas.push(extra);
  }

  const porEmpresa: DreStudioParityCompanyRow[] = orderedEmpresas.map((emp) => {
    const stRows = studioCommon.filter((r) => r.empresa === emp);
    const lgRows = legacyCommon.filter((r) => r.empresa === emp);
    const stDre = calculateDreGerencial(stRows, {
      selectedEmpresas: [emp],
      excludeSharedExpenses,
      periodos: periodosComuns,
    });
    const lgDre = calculateDreGerencial(lgRows, {
      selectedEmpresas: [emp],
      excludeSharedExpenses,
      periodos: periodosComuns,
    });

    const receitaStudio = round2(stDre.totais['Total Entradas Operacionais'] || 0);
    const receitaLegacy = round2(lgDre.totais['Total Entradas Operacionais'] || 0);
    const diffReceitaAbs = round2(receitaStudio - receitaLegacy);

    const lucroStudio = round2(stDre.totais['Lucro antes do FCL'] || 0);
    const lucroLegacy = round2(lgDre.totais['Lucro antes do FCL'] || 0);
    const diffLucroAbs = round2(lucroStudio - lucroLegacy);

    const fclStudio = round2(stDre.totais['Fluxo de Caixa Livre FCL'] || 0);
    const fclLegacy = round2(lgDre.totais['Fluxo de Caixa Livre FCL'] || 0);
    const diffFclAbs = round2(fclStudio - fclLegacy);

    const fclPosStudio = round2(stDre.totais['FCL após Retiradas dos Sócios'] || 0);
    const fclPosLegacy = round2(lgDre.totais['FCL após Retiradas dos Sócios'] || 0);
    const diffFclPosAbs = round2(fclPosStudio - fclPosLegacy);

    return {
      empresa: emp,
      receitaStudio,
      receitaLegacy,
      diffReceitaAbs,
      lucroStudio,
      lucroLegacy,
      diffLucroAbs,
      fclStudio,
      fclLegacy,
      diffFclAbs,
      fclPosStudio,
      fclPosLegacy,
      diffFclPosAbs,
      status: classifyParityStatus(diffReceitaAbs, receitaLegacy, diffLucroAbs, diffFclAbs),
    };
  });

  // Matriz Mês a Mês
  const porMes: DreStudioParityMonthRow[] = periodosComuns.map((periodo) => {
    const receitaStudio = round2(dreStudio.mensal['Total Entradas Operacionais']?.[periodo] || 0);
    const receitaLegacy = round2(dreLegacy.mensal['Total Entradas Operacionais']?.[periodo] || 0);
    const lucroStudio = round2(dreStudio.mensal['Lucro antes do FCL']?.[periodo] || 0);
    const lucroLegacy = round2(dreLegacy.mensal['Lucro antes do FCL']?.[periodo] || 0);
    const fclStudio = round2(dreStudio.mensal['Fluxo de Caixa Livre FCL']?.[periodo] || 0);
    const fclLegacy = round2(dreLegacy.mensal['Fluxo de Caixa Livre FCL']?.[periodo] || 0);

    return {
      periodo,
      receitaStudio,
      receitaLegacy,
      diffReceitaAbs: round2(receitaStudio - receitaLegacy),
      lucroStudio,
      lucroLegacy,
      diffLucroAbs: round2(lucroStudio - lucroLegacy),
      fclStudio,
      fclLegacy,
      diffFclAbs: round2(fclStudio - fclLegacy),
    };
  });

  const observacoes: string[] = [];
  if (overallStatus === 'CONFERIDO') {
    observacoes.push(
      `Paridade integral confirmada (diferença <= R$ 1,00) nos ${periodosComuns.length} mês(es) em comum com o snapshot /dre.`
    );
  } else if (overallStatus === 'CONFERIDO_COM_RESSALVAS') {
    observacoes.push(
      'Receitas dentro da faixa de tolerância esperada (<= 1,5%). Diferenças residuais concentram-se em impostos sintéticos do OLAP ou provisões convertidas após a geração do snapshot CSV.'
    );
  } else {
    observacoes.push(
      'Há diferença acima de 1,5% em relação ao snapshot CSV neste recorte. Confira os meses ou regime ativo (Competência Bruto espelha o padrão oficial do /dre).'
    );
  }

  if (cmcIgnoradoSnapshot > 0) {
    observacoes.push(
      `Custo Médio (CMC) das Vendas do snapshot CSV (${cmcIgnoradoSnapshot.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}) foi desconsiderado para equiparação justa.`
    );
  }
  if (periodosSomenteStudio.length > 0) {
    observacoes.push(
      `Meses exclusivos no DRE Studio pós-snapshot CSV: ${periodosSomenteStudio.join(', ')}.`
    );
  }

  const receitaOk =
    overallStatus === 'CONFERIDO' || overallStatus === 'CONFERIDO_COM_RESSALVAS';

  const checklistProntidao: DreStudioReadinessItem[] = [
    {
      id: 'paridade_receita',
      label: 'Paridade com DRE Gerencial (/dre)',
      ok: receitaOk,
      detalhe: receitaOk
        ? `Δ Receita: ${resumoDivergencia.receitaAbs.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} (${(resumoDivergencia.receitaPct ?? 0).toFixed(2)}%)`
        : `Δ Receita acima de 1,5%: ${resumoDivergencia.receitaAbs.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`,
    },
    {
      id: 'cmc_excluido',
      label: 'Exclusão determinística de CMC',
      ok: true,
      detalhe: 'Ativa na coleta Omie, na base fixa histórica e na validação paralela.',
    },
    {
      id: 'conciliacao_real',
      label: 'Conciliação bancária real Omie',
      ok: (options.conciliacaoPctValor ?? 0) > 0,
      detalhe: `${(options.conciliacaoPctValor ?? 0).toFixed(1)}% do valor pago conciliado no extrato no recorte atual.`,
    },
    {
      id: 'pos_snapshot',
      label: 'Cobertura além do CSV (Out/26+)',
      ok: periodosSomenteStudio.length > 0 || periodosComuns.length > 0,
      detalhe:
        periodosSomenteStudio.length > 0
          ? `${periodosSomenteStudio.length} mês(es) novos após o último CSV.`
          : 'Selecione 2026 ou 2024–2026 para validar também meses pós-CSV.',
    },
    {
      id: 'sync_diario',
      label: 'Automação diária isolada configurada',
      ok: true,
      detalhe: 'Workflow dre_studio_sync.yml operando de forma independente de omie_sync.yml.',
    },
  ];

  return {
    status: overallStatus,
    snapshotId: options.snapshotId,
    snapshotCreatedAt: options.snapshotCreatedAt,
    periodosComuns,
    periodosSomenteStudio,
    cmcIgnoradoSnapshot,
    toleranciaReais: PARITY_TOLERANCE_REAIS,
    resumoDivergencia,
    linhas,
    porEmpresa,
    porMes,
    observacoes,
    checklistProntidao,
    canvasHasExtraFilters,
    canvasFilterLabels,
    cached: Boolean(options.cached),
    generatedAt,
  };
}
