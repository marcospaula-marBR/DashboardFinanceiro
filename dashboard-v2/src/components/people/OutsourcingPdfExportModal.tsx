"use client";

import React, { useMemo, useState } from 'react';
import {
  X, Download, Printer, FileText, Search, MapPin, Users,
  CheckSquare, Square, RotateCcw, AlertTriangle, CheckCircle2, SlidersHorizontal
} from 'lucide-react';
import type { EmployeeType } from '@/services/outsourcing-audit.service';
import {
  OutsourcingPdfDataset,
  OutsourcingPdfFilterOptions,
  OutsourcingPdfService,
  computeOutsourcingPdfRowTotal,
  filterOutsourcingRowsForReport,
  prepareOutsourcingPdfData,
} from '@/services/outsourcing-pdf.service';

interface OutsourcingPdfExportModalProps {
  onClose: () => void;
  competencia: string;
  isTestMode?: boolean;
  dataset: OutsourcingPdfDataset;
}

const EMPLOYEE_TYPE_OPTIONS: { value: EmployeeType; label: string; activeCls: string }[] = [
  { value: 'CLT', label: 'CLT', activeCls: 'bg-blue-600 text-white border-blue-600' },
  { value: 'PJ', label: 'PJ / MEI', activeCls: 'bg-teal-600 text-white border-teal-600' },
  { value: 'Estagio', label: 'Estágio', activeCls: 'bg-amber-600 text-white border-amber-600' },
  { value: 'Outro', label: 'Outro', activeCls: 'bg-slate-700 text-white border-slate-700' },
];

const formatCompetenciaLabel = (comp: string): string => {
  const m = String(comp || '').trim().match(/^(\d{4})-(\d{2})/);
  return m ? `${m[2]}/${m[1]}` : comp || '-';
};

const formatCurrency = (v: number): string =>
  (Number(v) || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const OutsourcingPdfExportModal: React.FC<OutsourcingPdfExportModalProps> = ({
  onClose,
  competencia,
  isTestMode = false,
  dataset,
}) => {
  const compLabel = formatCompetenciaLabel(competencia);

  const [reportTitle, setReportTitle] = useState(
    `Relatório Executivo de Terceirização — ${compLabel}`
  );
  const [notes, setNotes] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);
  const [selectedEmployeeTypes, setSelectedEmployeeTypes] = useState<EmployeeType[]>([]);
  const [onlyWithPositiveTotal, setOnlyWithPositiveTotal] = useState(false);

  // Seleção individual iniciando com todos marcados
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>(() =>
    (dataset.allRows || []).map(r => r.id)
  );

  // Toggles de seções do relatório
  const [includeKpiCards, setIncludeKpiCards] = useState(true);
  const [includeLocationSummary, setIncludeLocationSummary] = useState(true);
  const [includeTaxesAndFees, setIncludeTaxesAndFees] = useState(true);
  const [includeSignatures, setIncludeSignatures] = useState(true);
  const [manualIncludeRepasses, setManualIncludeRepasses] = useState<boolean | null>(null);

  // Localidades disponíveis ordenadas alfabeticamente
  const availableLocations = useMemo(() => {
    const map = new Map<string, number>();
    (dataset.allRows || []).forEach(r => {
      const loc = (r.location || 'Não especificado').trim() || 'Não especificado';
      map.set(loc, (map.get(loc) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([location, count]) => ({ location, count }))
      .sort((a, b) => a.location.localeCompare(b.location, 'pt-BR', { sensitivity: 'base' }));
  }, [dataset.allRows]);

  // Vínculos disponíveis na competência atual
  const availableTypes = useMemo(() => {
    const present = new Set((dataset.allRows || []).map(r => r.employeeType));
    return EMPLOYEE_TYPE_OPTIONS.filter(opt => present.has(opt.value));
  }, [dataset.allRows]);

  // Colaboradores que atendem aos filtros de critérios (antes da seleção manual de checkboxes)
  const criteriaMatchedRows = useMemo(
    () =>
      filterOutsourcingRowsForReport(dataset.allRows, {
        selectedLocations,
        selectedEmployeeTypes,
        searchQuery,
        onlyWithPositiveTotal,
        selectedRowIds: null,
      }),
    [dataset.allRows, selectedLocations, selectedEmployeeTypes, searchQuery, onlyWithPositiveTotal]
  );

  const selectedIdSet = useMemo(() => new Set(selectedRowIds), [selectedRowIds]);

  const effectiveFilters: OutsourcingPdfFilterOptions = useMemo(
    () => ({
      selectedLocations,
      selectedEmployeeTypes,
      searchQuery,
      onlyWithPositiveTotal,
      selectedRowIds,
    }),
    [selectedLocations, selectedEmployeeTypes, searchQuery, onlyWithPositiveTotal, selectedRowIds]
  );

  // Prévia sem repasses para descobrir se o recorte é parcial e calcular o padrão automático de repasses
  const scopeBasePreview = useMemo(
    () => prepareOutsourcingPdfData(dataset, effectiveFilters, { competencia, includeRepasses: false }),
    [dataset, effectiveFilters, competencia]
  );

  const effectiveIncludeRepasses =
    manualIncludeRepasses !== null ? manualIncludeRepasses : !scopeBasePreview.isPartialScope;

  const previewData = useMemo(
    () =>
      prepareOutsourcingPdfData(dataset, effectiveFilters, {
        competencia,
        reportTitle,
        notes,
        includeKpiCards,
        includeLocationSummary,
        includeTaxesAndFees,
        includeRepasses: effectiveIncludeRepasses,
        includeSignatures,
        isTestMode,
      }),
    [
      dataset,
      effectiveFilters,
      competencia,
      reportTitle,
      notes,
      includeKpiCards,
      includeLocationSummary,
      includeTaxesAndFees,
      effectiveIncludeRepasses,
      includeSignatures,
      isTestMode,
    ]
  );

  const hasAnyFilterActive =
    selectedLocations.length > 0 ||
    selectedEmployeeTypes.length > 0 ||
    searchQuery.trim().length > 0 ||
    onlyWithPositiveTotal;

  const visibleSelectedCount = useMemo(
    () => criteriaMatchedRows.filter(r => selectedIdSet.has(r.id)).length,
    [criteriaMatchedRows, selectedIdSet]
  );

  const toggleLocation = (loc: string) => {
    setSelectedLocations(prev =>
      prev.includes(loc) ? prev.filter(x => x !== loc) : [...prev, loc]
    );
  };

  const toggleEmployeeType = (empType: EmployeeType) => {
    setSelectedEmployeeTypes(prev =>
      prev.includes(empType) ? prev.filter(x => x !== empType) : [...prev, empType]
    );
  };

  const toggleRowSelection = (id: string) => {
    setSelectedRowIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleSelectAllVisible = () => {
    setSelectedRowIds(prev => {
      const next = new Set(prev);
      criteriaMatchedRows.forEach(r => next.add(r.id));
      return Array.from(next);
    });
  };

  const handleDeselectAllVisible = () => {
    const visibleIds = new Set(criteriaMatchedRows.map(r => r.id));
    setSelectedRowIds(prev => prev.filter(id => !visibleIds.has(id)));
  };

  const handleResetAll = () => {
    setSelectedLocations([]);
    setSelectedEmployeeTypes([]);
    setSearchQuery('');
    setOnlyWithPositiveTotal(false);
    setSelectedRowIds((dataset.allRows || []).map(r => r.id));
    setManualIncludeRepasses(null);
  };

  const reportOptions = {
    competencia,
    reportTitle,
    notes,
    includeKpiCards,
    includeLocationSummary,
    includeTaxesAndFees,
    includeRepasses: effectiveIncludeRepasses,
    includeSignatures,
    isTestMode,
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-5 bg-slate-950/65 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white border border-slate-200 rounded-3xl max-w-5xl w-full max-h-[94vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <FileText size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-slate-900 uppercase tracking-tight truncate">
                Exportar Relatório PDF — Terceirização
              </h3>
              <p className="text-xs text-slate-500">
                Competência <strong className="text-slate-700">{compLabel}</strong> · Escolha filtros, colaboradores e seções executivas
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar exportador de PDF"
            className="min-w-[40px] min-h-[40px] rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body Mobile First (1 col mobile -> 12 cols desktop) */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-white">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Coluna Esquerda: Critérios, Título e Seções */}
            <div className="lg:col-span-6 space-y-4">
              {/* Filtros de Critério */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <SlidersHorizontal size={14} className="text-blue-600" />
                    <span>Critérios de Filtragem</span>
                  </span>
                  {(hasAnyFilterActive || previewData.isPartialScope) && (
                    <button
                      type="button"
                      onClick={handleResetAll}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-600 cursor-pointer min-h-[30px]"
                    >
                      <RotateCcw size={11} />
                      <span>Limpar e marcar todos</span>
                    </button>
                  )}
                </div>

                {/* Busca textual */}
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Buscar colaborador ou localidade (separe por vírgula)..."
                    className="w-full pl-9 pr-3 py-2 min-h-[40px] bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10"
                  />
                </div>

                {/* Localidades */}
                {availableLocations.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                      <MapPin size={12} className="text-teal-600" />
                      <span>Localidades / Contratos ({selectedLocations.length === 0 ? 'Todas' : `${selectedLocations.length} selec.`})</span>
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {availableLocations.map(item => {
                        const active = selectedLocations.includes(item.location);
                        return (
                          <button
                            key={item.location}
                            type="button"
                            onClick={() => toggleLocation(item.location)}
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer min-h-[34px] ${
                              active
                                ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                                : 'bg-white hover:bg-teal-50 text-slate-700 border-slate-200 hover:border-teal-300'
                            }`}
                          >
                            {item.location} ({item.count})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Vínculos */}
                {availableTypes.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold text-slate-500 uppercase block">
                      Vínculo ({selectedEmployeeTypes.length === 0 ? 'Todos' : `${selectedEmployeeTypes.length} selec.`})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {availableTypes.map(opt => {
                        const active = selectedEmployeeTypes.includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => toggleEmployeeType(opt.value)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer min-h-[34px] ${
                              active
                                ? opt.activeCls
                                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Apenas com valor > 0 */}
                <label className="flex items-center gap-2.5 pt-1 cursor-pointer min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={onlyWithPositiveTotal}
                    onChange={e => setOnlyWithPositiveTotal(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 cursor-pointer"
                  />
                  <span className="text-xs font-bold text-slate-700">
                    Somente colaboradores com Custo Total &gt; R$ 0,00
                  </span>
                </label>
              </div>

              {/* Cabeçalho e Seções */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div>
                  <label className="text-[11px] font-bold uppercase text-slate-600 block mb-1">
                    Título do Relatório
                  </label>
                  <input
                    type="text"
                    value={reportTitle}
                    onChange={e => setReportTitle(e.target.value)}
                    className="w-full px-3 py-2 min-h-[40px] bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase text-slate-600 block mb-1">
                    Observações / Notas Executivas (Opcional)
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    placeholder="Ex: Conferência por contrato para aprovação da diretoria..."
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-800 outline-none focus:border-blue-500 resize-none"
                  />
                </div>

                <div className="pt-1 border-t border-slate-200/80 space-y-2">
                  <span className="text-[11px] font-bold uppercase text-slate-500 block">
                    Seções incluídas no PDF
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer min-h-[34px]">
                      <input
                        type="checkbox"
                        checked={includeKpiCards}
                        onChange={e => setIncludeKpiCards(e.target.checked)}
                        className="w-4 h-4 rounded text-blue-600 border-slate-300"
                      />
                      <span>Cards de KPI executivos</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer min-h-[34px]">
                      <input
                        type="checkbox"
                        checked={includeLocationSummary}
                        onChange={e => setIncludeLocationSummary(e.target.checked)}
                        className="w-4 h-4 rounded text-blue-600 border-slate-300"
                      />
                      <span>Resumo por Localidade</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer min-h-[34px]">
                      <input
                        type="checkbox"
                        checked={includeTaxesAndFees}
                        onChange={e => setIncludeTaxesAndFees(e.target.checked)}
                        className="w-4 h-4 rounded text-blue-600 border-slate-300"
                      />
                      <span>ISS e Taxa Adm. (proporcional)</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer min-h-[34px]">
                      <input
                        type="checkbox"
                        checked={includeSignatures}
                        onChange={e => setIncludeSignatures(e.target.checked)}
                        className="w-4 h-4 rounded text-blue-600 border-slate-300"
                      />
                      <span>Bloco de assinaturas</span>
                    </label>
                  </div>

                  <label className="flex items-start gap-2.5 pt-1 text-xs font-semibold text-slate-700 cursor-pointer min-h-[36px]">
                    <input
                      type="checkbox"
                      checked={effectiveIncludeRepasses}
                      onChange={e => setManualIncludeRepasses(e.target.checked)}
                      className="w-4 h-4 rounded text-teal-600 border-slate-300 mt-0.5"
                    />
                    <div>
                      <span>Incluir Repasses &amp; Liquidação da competência</span>
                      {previewData.isPartialScope && (
                        <span className="block text-[10px] font-bold text-amber-700">
                          Desmarcado automaticamente em recorte parcial (repasses são globais).
                        </span>
                      )}
                    </div>
                  </label>
                </div>
              </div>
            </div>

            {/* Coluna Direita: Seleção Individual + Prévia ao Vivo */}
            <div className="lg:col-span-6 space-y-4 flex flex-col">
              {/* Prévia Ao Vivo */}
              <div className={`rounded-2xl border p-4 space-y-2.5 ${
                previewData.isPartialScope
                  ? 'bg-amber-50/70 border-amber-200'
                  : 'bg-emerald-50/70 border-emerald-200'
              }`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider ${
                    previewData.isPartialScope ? 'text-amber-900' : 'text-emerald-900'
                  }`}>
                    {previewData.isPartialScope ? (
                      <AlertTriangle size={14} className="text-amber-600" />
                    ) : (
                      <CheckCircle2 size={14} className="text-emerald-600" />
                    )}
                    <span>
                      {previewData.isPartialScope
                        ? `Recorte Parcial (${(previewData.scopeShareOfFullSubtotal * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}% do subtotal)`
                        : 'Base Integral da Competência'}
                    </span>
                  </span>
                  <span className="text-[11px] font-bold text-slate-600">
                    {previewData.activeColumns.length} coluna(s) ativa(s)
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs pt-1">
                  <div className="bg-white/90 rounded-xl p-2 border border-slate-200/70">
                    <span className="text-[9px] font-sans font-bold uppercase text-slate-400 block">Colaboradores</span>
                    <strong className="text-slate-900">{previewData.filteredRows.length} / {previewData.allRowsCount}</strong>
                  </div>
                  <div className="bg-white/90 rounded-xl p-2 border border-slate-200/70">
                    <span className="text-[9px] font-sans font-bold uppercase text-slate-400 block">Subtotal</span>
                    <strong className="text-blue-700">{formatCurrency(previewData.subtotal)}</strong>
                  </div>
                  <div className="bg-white/90 rounded-xl p-2 border border-slate-200/70">
                    <span className="text-[9px] font-sans font-bold uppercase text-slate-400 block">ISS + Taxa Adm.</span>
                    <strong className="text-amber-700">{formatCurrency(previewData.calculatedTax + previewData.calculatedAdminFee)}</strong>
                  </div>
                  <div className="bg-white/90 rounded-xl p-2 border border-slate-200/70">
                    <span className="text-[9px] font-sans font-bold uppercase text-slate-400 block">Apurado Recorte</span>
                    <strong className="text-emerald-700">{formatCurrency(previewData.totalApuradoBruto)}</strong>
                  </div>
                </div>
              </div>

              {/* Lista de Colaboradores com Checkboxes */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex-1 flex flex-col min-h-[260px] max-h-[380px]">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Users size={14} className="text-blue-600" />
                    <span>Colaboradores ({visibleSelectedCount}/{criteriaMatchedRows.length} visíveis)</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSelectAllVisible}
                      disabled={criteriaMatchedRows.length === 0}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-[11px] font-bold text-blue-700 disabled:opacity-40 cursor-pointer min-h-[32px]"
                    >
                      <CheckSquare size={12} />
                      <span>Marcar visíveis</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDeselectAllVisible}
                      disabled={visibleSelectedCount === 0}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-[11px] font-bold text-rose-600 disabled:opacity-40 cursor-pointer min-h-[32px]"
                    >
                      <Square size={12} />
                      <span>Desmarcar</span>
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70 mt-1 pr-1">
                  {criteriaMatchedRows.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      Nenhum colaborador corresponde aos filtros aplicados. Ajuste a localidade, vínculo ou busca acima.
                    </div>
                  ) : (
                    criteriaMatchedRows.map(row => {
                      const checked = selectedIdSet.has(row.id);
                      const rowTotal = computeOutsourcingPdfRowTotal(row);
                      return (
                        <label
                          key={row.id}
                          className={`flex items-center justify-between gap-3 py-2.5 px-2 rounded-xl cursor-pointer transition-colors min-h-[44px] ${
                            checked ? 'hover:bg-blue-50/60' : 'opacity-60 hover:bg-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRowSelection(row.id)}
                              className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 shrink-0 cursor-pointer"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 truncate">
                                {row.name || 'Sem nome'}
                              </div>
                              <div className="text-[10px] text-slate-500 flex flex-wrap items-center gap-1.5">
                                <span>{row.location || 'Não especificado'}</span>
                                <span>·</span>
                                <span className="font-bold text-slate-600">{row.employeeType}</span>
                              </div>
                            </div>
                          </div>
                          <span className="text-xs font-mono font-black text-slate-800 shrink-0">
                            {formatCurrency(rowTotal)}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs font-bold text-slate-500 text-center sm:text-left">
            {previewData.filteredRows.length === 0 ? (
              <span className="text-rose-600">Marque pelo menos 1 colaborador para gerar o relatório.</span>
            ) : (
              <span>
                Pronto para exportar: <strong className="text-slate-800">{previewData.filteredRows.length}</strong> colaborador(es) · <strong className="text-emerald-700">{formatCurrency(previewData.totalApuradoBruto)}</strong>
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-xs font-bold uppercase cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={previewData.filteredRows.length === 0}
              onClick={() => OutsourcingPdfService.openPrintableReport(dataset, effectiveFilters, reportOptions)}
              className="min-h-[42px] px-4 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 disabled:opacity-40 rounded-xl text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Printer size={15} />
              <span>Visualizar / Imprimir</span>
            </button>
            <button
              type="button"
              disabled={previewData.filteredRows.length === 0}
              onClick={() => OutsourcingPdfService.exportPdf(dataset, effectiveFilters, reportOptions)}
              className="min-h-[42px] px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
            >
              <Download size={15} />
              <span>Baixar PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
