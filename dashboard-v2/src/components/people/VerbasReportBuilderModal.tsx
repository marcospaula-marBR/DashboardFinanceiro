'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  Filter,
  Layers,
  Printer,
  Search,
  Sparkles,
  Table2,
  X,
} from 'lucide-react';
import {
  buildVerbasReportData,
  formatCompetenciaShort,
  generateVerbasReportCsv,
  generateVerbasReportHtml,
  VERBA_CATALOG,
  VERBA_REPORT_PRESETS,
  type VerbaColumnKey,
} from '@/services/people-verbas-report.service';
import { formatCurrency } from '@/services/loans.service';
import { normalizeCompanyName, type Employee, type MonthlyCost } from '@/types/loans';

interface VerbasReportBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  employees: Employee[];
  monthlyCosts: MonthlyCost[];
  defaultCompany?: string;
  defaultVinculo?: 'CLT' | 'ESTAGIO' | 'PJ' | 'ALL';
  defaultCompetencias?: string[];
}

export function VerbasReportBuilderModal({
  isOpen,
  onClose,
  employees,
  monthlyCosts,
  defaultCompany = 'ALL',
  defaultVinculo = 'CLT',
  defaultCompetencias = [],
}: VerbasReportBuilderModalProps) {
  const [selectedVerbas, setSelectedVerbas] = useState<VerbaColumnKey[]>(['vt']);
  const [layout, setLayout] = useState<'matrix' | 'analytical'>('matrix');
  const [empresaFilter, setEmpresaFilter] = useState<string>(defaultCompany || 'ALL');
  const [vinculoFilter, setVinculoFilter] = useState<'CLT' | 'ESTAGIO' | 'PJ' | 'ALL'>(defaultVinculo);
  const [selectedComps, setSelectedComps] = useState<string[]>(defaultCompetencias);
  const [searchQuery, setSearchQuery] = useState('');
  const [hideZeroRows, setHideZeroRows] = useState(true);
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setEmpresaFilter(defaultCompany || 'ALL');
    setVinculoFilter(defaultVinculo || 'CLT');
    setSelectedComps(defaultCompetencias || []);
  }, [isOpen, defaultCompany, defaultVinculo, defaultCompetencias]);

  const availableCompanies = useMemo(() => {
    const set = new Set<string>();
    for (const e of employees) {
      if (e.company) set.add(normalizeCompanyName(e.company));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [employees]);

  const availableCompetencias = useMemo(() => {
    const set = new Set<string>();
    for (const c of monthlyCosts) {
      const comp = String(c.competencia || '').slice(0, 7);
      if (comp) set.add(`${comp}-01`);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [monthlyCosts]);

  const reportData = useMemo(
    () =>
      buildVerbasReportData({
        employees,
        monthlyCosts,
        selectedVerbas,
        layout,
        empresaFilter,
        vinculoFilter,
        competenciasFilter: selectedComps.length > 0 ? selectedComps : undefined,
        searchQuery,
        hideZeroRows,
      }),
    [employees, monthlyCosts, selectedVerbas, layout, empresaFilter, vinculoFilter, selectedComps, searchQuery, hideZeroRows]
  );

  if (!isOpen) return null;

  const toggleVerba = (key: VerbaColumnKey) => {
    setSelectedVerbas((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((k) => k !== key) : prev;
      }
      return [...prev, key];
    });
  };

  const applyPreset = (presetId: string) => {
    const preset = VERBA_REPORT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedVerbas(preset.verbas);
    setLayout(preset.suggestedLayout);
  };

  const toggleCompetenciaChip = (comp: string) => {
    setSelectedComps((prev) =>
      prev.includes(comp) ? prev.filter((c) => c !== comp) : [...prev, comp]
    );
  };

  const handleOpenPrintPdf = () => {
    const html = generateVerbasReportHtml(reportData);
    const w = window.open('', '_blank');
    if (!w) {
      alert('Habilite popups no navegador para visualizar/imprimir o relatório.');
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
  };

  const handleDownloadCsv = () => {
    const csv = generateVerbasReportCsv(reportData);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const tag = selectedVerbas.slice(0, 2).join('_');
    a.download = `relatorio_verbas_${tag}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const groupedCatalog = [
    {
      group: 'beneficios' as const,
      title: 'Benefícios & Variáveis',
      items: VERBA_CATALOG.filter((v) => v.group === 'beneficios'),
    },
    {
      group: 'folha' as const,
      title: 'Folha / Proventos',
      items: VERBA_CATALOG.filter((v) => v.group === 'folha'),
    },
    {
      group: 'blocos_contabeis' as const,
      title: 'Blocos Contábeis & Descontos CLT',
      items: VERBA_CATALOG.filter((v) => v.group === 'blocos_contabeis'),
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[75] bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-6xl h-[96vh] sm:h-[90vh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Mobile-First */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <FileSpreadsheet size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black truncate">
                Gerador de Relatórios por Verbas / Benefícios
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Monte o espelho exato de VT, VR, VA/Flash, Nível, Bônus ou Folha para conferência 1:1.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            aria-label="Fechar gerador de relatórios"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body Scrollable */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* Presets Rápidos */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Sparkles size={12} className="text-emerald-600" /> Modelos Prontos (1 Clique)
              </span>
              <button
                type="button"
                onClick={() => setShowFiltersMobile((v) => !v)}
                className="sm:hidden inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold bg-slate-50 dark:bg-slate-800"
              >
                <Filter size={13} /> {showFiltersMobile ? 'Ocultar Filtros' : 'Filtros'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {VERBA_REPORT_PRESETS.map((preset) => {
                const isSame =
                  preset.verbas.length === selectedVerbas.length &&
                  preset.verbas.every((v) => selectedVerbas.includes(v));
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    title={preset.description}
                    className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      isSame
                        ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Configuração de Layout + Filtros */}
          <div
            className={`${
              showFiltersMobile ? 'grid' : 'hidden sm:grid'
            } grid-cols-1 md:grid-cols-12 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800`}
          >
            {/* Formato */}
            <div className="md:col-span-4 space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                Formato do Relatório
              </label>
              <div className="grid grid-cols-2 gap-1 bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setLayout('matrix')}
                  className={`min-h-[40px] sm:min-h-[34px] px-2.5 rounded-lg text-[11px] font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    layout === 'matrix'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Table2 size={13} /> Matriz (Mês)
                </button>
                <button
                  type="button"
                  onClick={() => setLayout('analytical')}
                  className={`min-h-[40px] sm:min-h-[34px] px-2.5 rounded-lg text-[11px] font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    layout === 'analytical'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Layers size={13} /> Analítico
                </button>
              </div>
            </div>

            {/* Empresa */}
            <div className="md:col-span-2 space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                Empresa
              </label>
              <select
                value={empresaFilter}
                onChange={(e) => setEmpresaFilter(e.target.value)}
                className="w-full min-h-[42px] sm:min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold"
              >
                <option value="ALL">Todas</option>
                {availableCompanies.map((comp) => (
                  <option key={comp} value={comp}>
                    {comp}
                  </option>
                ))}
              </select>
            </div>

            {/* Vínculo */}
            <div className="md:col-span-2 space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                Vínculo
              </label>
              <select
                value={vinculoFilter}
                onChange={(e) => setVinculoFilter(e.target.value as 'CLT' | 'ESTAGIO' | 'PJ' | 'ALL')}
                className="w-full min-h-[42px] sm:min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold"
              >
                <option value="CLT">CLT</option>
                <option value="ESTAGIO">Estágio</option>
                <option value="PJ">PJ / MEI</option>
                <option value="ALL">Todos</option>
              </select>
            </div>

            {/* Busca */}
            <div className="md:col-span-4 space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                Buscar Colaborador / CPF
              </label>
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Nome, CPF ou cargo..."
                  className="w-full min-h-[42px] sm:min-h-[38px] pl-8 pr-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium"
                />
              </div>
            </div>

            {/* Competências Chips + Ocultar zerados */}
            <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-black uppercase text-slate-500 mr-1">
                  Competências:
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedComps([])}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black border cursor-pointer ${
                    selectedComps.length === 0
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Todas ({availableCompetencias.length})
                </button>
                {availableCompetencias.slice(0, 14).map((comp) => {
                  const active = selectedComps.includes(comp);
                  return (
                    <button
                      key={comp}
                      type="button"
                      onClick={() => toggleCompetenciaChip(comp)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                      }`}
                    >
                      {formatCompetenciaShort(comp)}
                    </button>
                  );
                })}
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hideZeroRows}
                  onChange={(e) => setHideZeroRows(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 rounded"
                />
                Ocultar linhas zeradas (R$ 0,00)
              </label>
            </div>
          </div>

          {/* Seleção Customizada de Verbas */}
          <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Verbas / Colunas Incluídas ({selectedVerbas.length})
              </span>
              {layout === 'matrix' && selectedVerbas.length > 1 && (
                <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 px-2.5 py-0.5 rounded-lg">
                  No modo Matriz, cada célula soma as {selectedVerbas.length} verbas marcadas. Para ver separadas em colunas, use Analítico.
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              {groupedCatalog.map((grp) => (
                <div
                  key={grp.group}
                  className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-950/40 border border-slate-200/80 dark:border-slate-800 space-y-1.5"
                >
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                    {grp.title}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {grp.items.map((item) => {
                      const active = selectedVerbas.includes(item.key);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => toggleVerba(item.key)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                          }`}
                        >
                          {active && <Check size={11} />}
                          <span>{item.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* KPIs Prévia */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <span className="text-[10px] font-black uppercase text-slate-500 block">Colaboradores</span>
              <span className="text-lg font-black tabular-nums">{reportData.uniqueEmployeesCount}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <span className="text-[10px] font-black uppercase text-slate-500 block">Lançamentos</span>
              <span className="text-lg font-black tabular-nums">{reportData.totalRecordsCount}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <span className="text-[10px] font-black uppercase text-slate-500 block">Competências</span>
              <span className="text-lg font-black tabular-nums">{reportData.competencias.length}</span>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800">
              <span className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300 block">
                {layout === 'matrix' ? 'Total Matriz' : 'Soma 1ª Verba'}
              </span>
              <span className="text-lg font-black text-emerald-800 dark:text-emerald-200 tabular-nums">
                {formatCurrency(
                  layout === 'matrix'
                    ? reportData.matrixGrandTotal
                    : reportData.analyticalTotalsByVerba[selectedVerbas[0]] || 0
                )}
              </span>
            </div>
          </div>

          {/* Prévia Mobile (Cards) */}
          <div className="sm:hidden space-y-2">
            {layout === 'matrix' ? (
              reportData.matrixRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl">
                  Nenhum valor encontrado para os filtros aplicados.
                </div>
              ) : (
                reportData.matrixRows.slice(0, 60).map((row) => (
                  <div
                    key={row.employeeId}
                    className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-black">{row.name}</p>
                        <p className="text-[10px] text-slate-500">{row.company} · {row.cpf}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-black tabular-nums">
                        {formatCurrency(row.rowTotal)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {reportData.competencias.map((comp) => {
                        const val = row.valuesByComp[comp] || 0;
                        if (val === 0) return null;
                        return (
                          <span
                            key={comp}
                            className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold tabular-nums"
                          >
                            {formatCompetenciaShort(comp)}: {formatCurrency(val)}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))
              )
            ) : reportData.analyticalRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl">
                Nenhum lançamento encontrado para os filtros aplicados.
              </div>
            ) : (
              reportData.analyticalRows.slice(0, 60).map((row) => (
                <div
                  key={row.costId}
                  className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black">{row.name}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                      {formatCompetenciaShort(row.competencia)} · {row.company}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    {reportData.verbaDefs.map((v) => (
                      <div key={v.key} className="text-[11px] flex justify-between gap-1 bg-slate-50 dark:bg-slate-800/50 px-2 py-1 rounded-lg">
                        <span className="text-slate-500 truncate">{v.shortLabel}</span>
                        <span className="font-black tabular-nums">{formatCurrency(row.values[v.key] || 0)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Prévia Desktop (Tabela com Scroll Horizontal Controlado) */}
          <div className="hidden sm:block rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto max-h-[340px]">
              {layout === 'matrix' ? (
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-900 text-slate-100">
                    <tr>
                      <th className="px-3 py-2.5 text-left text-[10px] font-black uppercase sticky left-0 bg-slate-900 z-20">
                        Colaborador
                      </th>
                      <th className="px-2.5 py-2.5 text-left text-[10px] font-black uppercase">Empresa</th>
                      {reportData.competencias.map((c) => (
                        <th key={c} className="px-2.5 py-2.5 text-right text-[10px] font-black uppercase whitespace-nowrap">
                          {formatCompetenciaShort(c)}
                        </th>
                      ))}
                      <th className="px-3 py-2.5 text-right text-[10px] font-black uppercase bg-emerald-900 text-emerald-100">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {reportData.matrixRows.length === 0 ? (
                      <tr>
                        <td colSpan={3 + reportData.competencias.length} className="p-8 text-center text-slate-500">
                          Nenhum valor encontrado para os filtros aplicados.
                        </td>
                      </tr>
                    ) : (
                      reportData.matrixRows.map((row) => (
                        <tr key={row.employeeId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-3 py-2 font-bold sticky left-0 bg-white dark:bg-slate-900 whitespace-nowrap">
                            {row.name}
                          </td>
                          <td className="px-2.5 py-2 text-slate-500 whitespace-nowrap">{row.company}</td>
                          {reportData.competencias.map((c) => {
                            const val = row.valuesByComp[c] || 0;
                            return (
                              <td key={c} className="px-2.5 py-2 text-right tabular-nums whitespace-nowrap">
                                {val !== 0 ? formatCurrency(val) : <span className="text-slate-300 dark:text-slate-700">—</span>}
                              </td>
                            );
                          })}
                          <td className="px-3 py-2 text-right font-black text-emerald-700 dark:text-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/30 tabular-nums whitespace-nowrap">
                            {formatCurrency(row.rowTotal)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {reportData.matrixRows.length > 0 && (
                    <tfoot className="sticky bottom-0 bg-emerald-50 dark:bg-emerald-950 border-t-2 border-emerald-500 font-black">
                      <tr>
                        <td colSpan={2} className="px-3 py-2.5 text-emerald-900 dark:text-emerald-200">
                          TOTAL GERAL ({reportData.matrixRows.length})
                        </td>
                        {reportData.competencias.map((c) => (
                          <td key={c} className="px-2.5 py-2.5 text-right tabular-nums text-emerald-900 dark:text-emerald-200 whitespace-nowrap">
                            {formatCurrency(reportData.matrixTotalsByComp[c] || 0)}
                          </td>
                        ))}
                        <td className="px-3 py-2.5 text-right tabular-nums text-emerald-950 dark:text-emerald-100 bg-emerald-200/60 dark:bg-emerald-900 whitespace-nowrap">
                          {formatCurrency(reportData.matrixGrandTotal)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              ) : (
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-900 text-slate-100">
                    <tr>
                      <th className="px-3 py-2.5 text-left text-[10px] font-black uppercase">Comp.</th>
                      <th className="px-3 py-2.5 text-left text-[10px] font-black uppercase">Colaborador</th>
                      <th className="px-2.5 py-2.5 text-left text-[10px] font-black uppercase">Empresa</th>
                      {reportData.verbaDefs.map((v) => (
                        <th key={v.key} className="px-3 py-2.5 text-right text-[10px] font-black uppercase whitespace-nowrap">
                          {v.shortLabel}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {reportData.analyticalRows.length === 0 ? (
                      <tr>
                        <td colSpan={3 + reportData.verbaDefs.length} className="p-8 text-center text-slate-500">
                          Nenhum lançamento encontrado para os filtros aplicados.
                        </td>
                      </tr>
                    ) : (
                      reportData.analyticalRows.map((row) => (
                        <tr key={row.costId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">
                            {formatCompetenciaShort(row.competencia)}
                          </td>
                          <td className="px-3 py-2 font-bold whitespace-nowrap">{row.name}</td>
                          <td className="px-2.5 py-2 text-slate-500 whitespace-nowrap">{row.company}</td>
                          {reportData.verbaDefs.map((v) => {
                            const val = row.values[v.key] || 0;
                            return (
                              <td
                                key={v.key}
                                className={`px-3 py-2 text-right tabular-nums whitespace-nowrap ${
                                  v.isDiscount ? 'text-rose-700 dark:text-rose-400 font-semibold' : ''
                                }`}
                              >
                                {val !== 0 ? (v.isDiscount ? `-${formatCurrency(val)}` : formatCurrency(val)) : '—'}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                  {reportData.analyticalRows.length > 0 && (
                    <tfoot className="sticky bottom-0 bg-emerald-50 dark:bg-emerald-950 border-t-2 border-emerald-500 font-black">
                      <tr>
                        <td colSpan={3} className="px-3 py-2.5 text-emerald-900 dark:text-emerald-200">
                          TOTAL GERAL ({reportData.analyticalRows.length})
                        </td>
                        {reportData.verbaDefs.map((v) => {
                          const tot = reportData.analyticalTotalsByVerba[v.key] || 0;
                          return (
                            <td key={v.key} className="px-3 py-2.5 text-right tabular-nums text-emerald-900 dark:text-emerald-200 whitespace-nowrap">
                              {v.isDiscount && tot > 0 ? `-${formatCurrency(tot)}` : formatCurrency(tot)}
                            </td>
                          );
                        })}
                      </tr>
                    </tfoot>
                  )}
                </table>
              )}
            </div>
          </div>
        </div>

        {/* Footer Fixo */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {reportData.appliedFiltersSummary}
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download size={15} />
              <span>Baixar CSV (Excel)</span>
            </button>
            <button
              type="button"
              onClick={handleOpenPrintPdf}
              className="min-h-[44px] sm:min-h-[38px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              <Printer size={15} />
              <span>Visualizar / Imprimir PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
