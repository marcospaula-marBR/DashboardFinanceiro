"use client";

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Landmark,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { RepassLine } from '@/types/outsourcing';
import {
  OUTSOURCING_BANK_OPTIONS,
  computeRepassPreviewImpact,
  formatAiWarningLabel,
  normalizeRepassAmount,
  sanitizeAndAnalyzeAiRepasses,
  type AiRepassWarningCode,
  type AnalyzedAiRepassItem,
  type RawAiRepassCandidate,
} from '@/services/outsourcing-repass-ai.service';

interface OutsourcingRepassAiModalProps {
  competencia: string;
  totalApuradoBruto: number;
  existingRepassLines: RepassLine[];
  onClose: () => void;
  onApply: (
    imported: Array<Pick<RepassLine, 'date' | 'bank' | 'amount' | 'notes'>>,
    mode: 'append' | 'replace',
    meta: { summary: string; modelUsed?: string; fileNames: string[] }
  ) => void;
}

const ACCEPTED_EXTENSIONS = '.pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.txt';
const ALLOWED_EXT_LIST = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.xlsx', '.xls', '.csv', '.txt'];
const MAX_FILES = 10;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

function formatCurrency(v: number): string {
  return (v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getExt(name: string): string {
  const lower = (name || '').toLowerCase();
  const idx = lower.lastIndexOf('.');
  return idx >= 0 ? lower.slice(idx) : '';
}

function getWarningBadgeClass(code: AiRepassWarningCode): string {
  if (code === 'possible_duplicate_existing' || code === 'amount_zero_or_invalid') {
    return 'bg-red-50 text-red-700 border-red-200';
  }
  return 'bg-amber-50 text-amber-800 border-amber-200';
}

const FileKindIcon: React.FC<{ name: string }> = ({ name }) => {
  const ext = getExt(name);
  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp') {
    return <ImageIcon size={15} className="text-teal-600 shrink-0" />;
  }
  if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') {
    return <FileSpreadsheet size={15} className="text-emerald-600 shrink-0" />;
  }
  return <FileText size={15} className="text-blue-600 shrink-0" />;
};

const PreviewAmountInput: React.FC<{
  value: number;
  onChange: (value: number) => void;
  className?: string;
  ariaLabel?: string;
}> = ({ value, onChange, className = '', ariaLabel }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={editing ? draft : (value || 0).toFixed(2)}
      onFocus={() => {
        setDraft((value || 0).toFixed(2));
        setEditing(true);
      }}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => {
        setEditing(false);
        onChange(normalizeRepassAmount(draft));
      }}
      className={`min-h-[40px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-right text-emerald-700 outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-100 ${className}`}
    />
  );
};

export const OutsourcingRepassAiModal: React.FC<OutsourcingRepassAiModalProps> = ({
  competencia,
  totalApuradoBruto,
  existingRepassLines,
  onClose,
  onApply,
}) => {
  const [step, setStep] = useState<'input' | 'preview'>('input');
  const [pastedText, setPastedText] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [items, setItems] = useState<AnalyzedAiRepassItem[]>([]);
  const [aiSummary, setAiSummary] = useState('');
  const [ignoredLinesNote, setIgnoredLinesNote] = useState<string | null>(null);
  const [modelUsed, setModelUsed] = useState<string | undefined>(undefined);
  const [mergeMode, setMergeMode] = useState<'append' | 'replace'>('append');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const realExistingCount = useMemo(
    () => existingRepassLines.filter(l => (Number(l.amount) || 0) > 0 || String(l.notes || '').trim().length > 0).length,
    [existingRepassLines]
  );

  const selectedItems = useMemo(() => items.filter(i => i.selected), [items]);
  const duplicateCount = useMemo(
    () => items.filter(i => i.isDuplicateOfExisting || i.isDuplicateInBatch).length,
    [items]
  );

  const impact = useMemo(
    () =>
      computeRepassPreviewImpact({
        totalApuradoBruto,
        existingRepassLines,
        selectedItems,
        mode: mergeMode,
      }),
    [totalApuradoBruto, existingRepassLines, selectedItems, mergeMode]
  );

  const addFiles = (incoming: FileList | File[]) => {
    setError(null);
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const validToAdd: File[] = [];
    for (const file of list) {
      const ext = getExt(file.name);
      if (!ALLOWED_EXT_LIST.includes(ext)) {
        setError(`Formato não suportado (${file.name}). Use PDF, PNG, JPG, WEBP, XLSX, XLS, CSV ou TXT.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setError(`O arquivo "${file.name}" ultrapassa o limite de 10 MB.`);
        continue;
      }
      validToAdd.push(file);
    }

    setSelectedFiles(prev => {
      const existingKeys = new Set(prev.map(f => `${f.name}-${f.size}-${f.lastModified}`));
      const next = [...prev];
      for (const file of validToAdd) {
        const key = `${file.name}-${file.size}-${file.lastModified}`;
        if (!existingKeys.has(key) && next.length < MAX_FILES) {
          next.push(file);
          existingKeys.add(key);
        }
      }
      return next;
    });
  };

  const removeFile = (index: number) => {
    setSelectedFiles(prev => prev.filter((_, idx) => idx !== index));
  };

  const handleAnalyze = async () => {
    setError(null);
    if (!pastedText.trim() && selectedFiles.length === 0) {
      setError('Cole a lista de pagamentos ou anexe pelo menos um arquivo antes de analisar.');
      return;
    }

    setIsAnalyzing(true);
    try {
      const formData = new FormData();
      formData.append('competencia', competencia.slice(0, 7));
      if (pastedText.trim()) {
        formData.append('text', pastedText.trim());
      }
      for (const file of selectedFiles) {
        formData.append('files', file);
      }

      const res = await fetch('/api/terceirizacao/parse-repasses', {
        method: 'POST',
        body: formData,
      });

      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        summary?: string;
        ignoredLinesNote?: string | null;
        modelUsed?: string;
        rawItems?: RawAiRepassCandidate[];
      };

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Falha ao analisar a lista de pagamentos.');
      }

      const analyzed = sanitizeAndAnalyzeAiRepasses(
        Array.isArray(data.rawItems) ? data.rawItems : [],
        existingRepassLines,
        { competencia: competencia.slice(0, 7) }
      );

      if (analyzed.length === 0) {
        setError('A IA não identificou nenhum pagamento individual nas fontes enviadas. Tente detalhar melhor ou enviar outro arquivo.');
        return;
      }

      setItems(analyzed);
      setAiSummary(data.summary || `${analyzed.length} pagamento(s) identificado(s).`);
      setIgnoredLinesNote(data.ignoredLinesNote || null);
      setModelUsed(data.modelUsed);
      setMergeMode('append');
      setStep('preview');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro inesperado ao processar com a IA.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const updateItem = <K extends keyof AnalyzedAiRepassItem>(
    tempId: string,
    field: K,
    value: AnalyzedAiRepassItem[K]
  ) => {
    setItems(prev => prev.map(item => (item.tempId === tempId ? { ...item, [field]: value } : item)));
  };

  const removeItem = (tempId: string) => {
    setItems(prev => prev.filter(item => item.tempId !== tempId));
  };

  const handleSelectAll = () => {
    setItems(prev => prev.map(item => ({ ...item, selected: item.amount > 0 })));
  };

  const handleUncheckDuplicates = () => {
    setItems(prev =>
      prev.map(item =>
        item.isDuplicateOfExisting || item.isDuplicateInBatch ? { ...item, selected: false } : item
      )
    );
  };

  const handleConfirmApply = () => {
    const validSelected = items.filter(i => i.selected && i.amount > 0);
    if (validSelected.length === 0) return;

    onApply(
      validSelected.map(i => ({
        date: i.date,
        bank: i.bank,
        amount: i.amount,
        notes: i.notes,
      })),
      mergeMode,
      {
        summary: aiSummary,
        modelUsed,
        fileNames: selectedFiles.map(f => f.name),
      }
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="repass-ai-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[94vh] sm:max-h-[90vh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
              <Sparkles size={18} />
            </div>
            <div className="min-w-0">
              <h2 id="repass-ai-modal-title" className="text-sm sm:text-base font-black text-slate-900">
                Importar Repasses com IA
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {step === 'input'
                  ? 'Cole a lista de pagamentos ou anexe PDF, print/imagem, Excel, CSV ou TXT.'
                  : `Confira e ajuste os lançamentos antes de aplicar em Repasses Efetuados (${competencia.slice(0, 7)}).`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'input' && (
            <>
              {/* Upload area */}
              <div className="space-y-2">
                <label className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                  Arquivos (opcional — até {MAX_FILES} arquivos)
                </label>
                <div
                  onDragOver={e => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={e => {
                    e.preventDefault();
                    setIsDragging(false);
                    addFiles(e.dataTransfer.files);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-5 sm:p-6 text-center transition-all cursor-pointer ${
                    isDragging
                      ? 'border-teal-500 bg-teal-50'
                      : 'border-slate-300 bg-slate-50 hover:border-teal-400 hover:bg-teal-50/40'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={ACCEPTED_EXTENSIONS}
                    className="hidden"
                    onChange={e => {
                      if (e.target.files) addFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 text-teal-600 flex items-center justify-center mx-auto mb-2">
                    <Upload size={20} />
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-slate-800">
                    Toque para selecionar ou arraste arquivos aqui
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    PDF, imagem/print (PNG, JPG, WEBP), Excel (XLSX, XLS), CSV ou TXT · máx. 10 MB por arquivo
                  </p>
                </div>

                {selectedFiles.length > 0 && (
                  <ul className="space-y-1.5">
                    {selectedFiles.map((file, idx) => (
                      <li
                        key={`${file.name}-${file.size}-${idx}`}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileKindIcon name={file.name} />
                          <span className="text-xs font-semibold text-slate-800 truncate">{file.name}</span>
                          <span className="text-[10px] text-slate-400 shrink-0">{formatFileSize(file.size)}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFile(idx)}
                          aria-label={`Remover ${file.name}`}
                          className="min-w-[36px] min-h-[36px] rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Trash2 size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Text area */}
              <div className="space-y-2">
                <label
                  htmlFor="repass-ai-textarea"
                  className="text-[11px] font-black uppercase tracking-wider text-slate-600 block"
                >
                  Lista de pagamentos / mensagem colada (opcional)
                </label>
                <textarea
                  id="repass-ai-textarea"
                  rows={6}
                  value={pastedText}
                  onChange={e => setPastedText(e.target.value)}
                  placeholder={
                    'Exemplos:\n05/11 - Itaú - R$ 45.200,00 - Adiantamento folha\n12/11 Omie.Cash 18.750,50 VA/VT\n02/12 Bradesco R$ 32.100,00 Quitação saldo'
                  }
                  className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-100 p-3 text-xs sm:text-sm text-slate-800 outline-none resize-y"
                />
                <p className="text-[11px] text-slate-500">
                  Você pode enviar apenas texto, apenas arquivos ou combinar os dois. Datas de outros meses são aceitas normalmente e não geram alerta.
                </p>
              </div>
            </>
          )}

          {step === 'preview' && (
            <>
              {/* Summary banner */}
              <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-bold">
                  <CheckCircle2 size={14} className="text-teal-700 shrink-0" />
                  <span>{aiSummary}</span>
                </div>
                {ignoredLinesNote && (
                  <p className="text-[11px] text-teal-800 pl-5">Linhas ignoradas: {ignoredLinesNote}</p>
                )}
              </div>

              {/* Impact KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    Selecionados
                  </span>
                  <span className="text-base font-black text-slate-900 mt-0.5 block">
                    {selectedItems.length} de {items.length}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 block">
                    Total a Aplicar
                  </span>
                  <span className="text-base font-black text-blue-800 mt-0.5 block">
                    {formatCurrency(impact.importedTotal)}
                  </span>
                </div>
                <div
                  className={`p-3 rounded-xl border ${
                    impact.projectedSaldo <= 0
                      ? 'bg-emerald-50 border-emerald-200'
                      : 'bg-amber-50 border-amber-200'
                  }`}
                >
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider block ${
                      impact.projectedSaldo <= 0 ? 'text-emerald-700' : 'text-amber-800'
                    }`}
                  >
                    Saldo Remanescente Projetado
                  </span>
                  <span
                    className={`text-sm font-black mt-0.5 block ${
                      impact.projectedSaldo <= 0 ? 'text-emerald-800' : 'text-amber-900'
                    }`}
                  >
                    {formatCurrency(impact.projectedSaldo)}
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    Atual: {formatCurrency(impact.currentSaldo)}
                  </span>
                </div>
              </div>

              {/* Mode selector */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMergeMode('append')}
                    className={`min-h-[44px] flex-1 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      mergeMode === 'append'
                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Adicionar aos existentes ({realExistingCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMergeMode('replace')}
                    className={`min-h-[44px] flex-1 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      mergeMode === 'replace'
                        ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Substituir lista atual
                  </button>
                </div>

                {mergeMode === 'replace' && realExistingCount > 0 && (
                  <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                    <AlertTriangle size={13} className="shrink-0" />
                    <span>
                      Atenção: ao confirmar, os {realExistingCount} repasse(s) atuais desta tela serão substituídos pelos selecionados acima.
                    </span>
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Selecionar todos
                  </button>
                  {duplicateCount > 0 && (
                    <button
                      type="button"
                      onClick={handleUncheckDuplicates}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-[11px] font-bold text-amber-800 hover:bg-amber-50 cursor-pointer"
                    >
                      Desmarcar duplicados ({duplicateCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setStep('input');
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1.5 ml-auto cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    <span>Voltar / Reenviar</span>
                  </button>
                </div>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden space-y-2.5">
                {items.map(item => (
                  <div
                    key={item.tempId}
                    className={`rounded-xl border p-3 space-y-2.5 transition-all ${
                      item.selected ? 'bg-white border-slate-300 shadow-xs' : 'bg-slate-50 border-slate-200 opacity-75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-center gap-2.5 min-h-[36px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={e => updateItem(item.tempId, 'selected', e.target.checked)}
                          className="w-5 h-5 rounded accent-teal-600 cursor-pointer"
                        />
                        <span className="text-xs font-bold text-slate-700">Incluir repasse</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => removeItem(item.tempId)}
                        aria-label="Remover item da prévia"
                        className="min-w-[38px] min-h-[38px] rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-red-600 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {item.warnings.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.warnings.map(code => (
                          <span
                            key={code}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getWarningBadgeClass(code)}`}
                          >
                            {formatAiWarningLabel(code)}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2">
                      <input
                        type="date"
                        aria-label="Data do repasse"
                        value={item.date}
                        onChange={e => updateItem(item.tempId, 'date', e.target.value)}
                        className="w-full min-h-[40px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800"
                      />
                      <select
                        aria-label="Banco de origem"
                        value={item.bank}
                        onChange={e => updateItem(item.tempId, 'bank', e.target.value)}
                        className="w-full min-h-[40px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800"
                      >
                        {OUTSOURCING_BANK_OPTIONS.map(bank => (
                          <option key={bank} value={bank}>
                            {bank}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        aria-label="Observações"
                        placeholder="Observações / Ref."
                        value={item.notes}
                        onChange={e => updateItem(item.tempId, 'notes', e.target.value)}
                        className="w-full min-h-[40px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700"
                      />
                      <PreviewAmountInput
                        ariaLabel="Valor do repasse"
                        value={item.amount}
                        onChange={val => updateItem(item.tempId, 'amount', val)}
                        className="w-full"
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-3 w-10 text-center">Inc.</th>
                      <th className="py-2.5 px-3 min-w-[140px]">Data</th>
                      <th className="py-2.5 px-3 min-w-[155px]">Banco</th>
                      <th className="py-2.5 px-3 min-w-[230px]">Observações / Alertas</th>
                      <th className="py-2.5 px-3 text-right min-w-[130px]">Valor (R$)</th>
                      <th className="py-2.5 px-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map(item => (
                      <tr
                        key={item.tempId}
                        className={item.selected ? 'bg-white hover:bg-slate-50' : 'bg-slate-50/70 opacity-70'}
                      >
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="checkbox"
                            aria-label="Incluir repasse"
                            checked={item.selected}
                            onChange={e => updateItem(item.tempId, 'selected', e.target.checked)}
                            className="w-4 h-4 rounded accent-teal-600 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="date"
                            aria-label="Data do repasse"
                            value={item.date}
                            onChange={e => updateItem(item.tempId, 'date', e.target.value)}
                            className="w-full min-h-[38px] bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 outline-none focus:border-blue-400"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label="Banco de origem"
                            value={item.bank}
                            onChange={e => updateItem(item.tempId, 'bank', e.target.value)}
                            className="w-full min-h-[38px] bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 outline-none focus:border-blue-400"
                          >
                            {OUTSOURCING_BANK_OPTIONS.map(bank => (
                              <option key={bank} value={bank}>
                                {bank}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3 space-y-1.5">
                          <input
                            type="text"
                            aria-label="Observações"
                            placeholder="Observações / Ref."
                            value={item.notes}
                            onChange={e => updateItem(item.tempId, 'notes', e.target.value)}
                            className="w-full min-h-[38px] bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-700 outline-none focus:border-blue-400"
                          />
                          {(item.warnings.length > 0 || item.sourceLabel) && (
                            <div className="flex flex-wrap items-center gap-1">
                              {item.warnings.map(code => (
                                <span
                                  key={code}
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getWarningBadgeClass(code)}`}
                                >
                                  {formatAiWarningLabel(code)}
                                </span>
                              ))}
                              {item.sourceLabel && (
                                <span className="text-[10px] text-slate-400">Origem: {item.sourceLabel}</span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <PreviewAmountInput
                            ariaLabel="Valor do repasse"
                            value={item.amount}
                            onChange={val => updateItem(item.tempId, 'amount', val)}
                            className="w-28"
                          />
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeItem(item.tempId)}
                            aria-label="Remover item da prévia"
                            className="min-w-[36px] min-h-[36px] text-slate-300 hover:text-red-600 inline-flex items-center justify-center rounded-lg cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Landmark size={13} className="text-slate-400 shrink-0" />
                <span>
                  Os itens serão aplicados na tabela <strong>Repasses Efetuados</strong>. Para gravar no banco de dados, clique em <strong>Salvar Apuração</strong> após conferir.
                </span>
              </p>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isAnalyzing}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 disabled:opacity-50 cursor-pointer"
          >
            Cancelar
          </button>

          {step === 'input' ? (
            <button
              type="button"
              onClick={handleAnalyze}
              disabled={isAnalyzing || (!pastedText.trim() && selectedFiles.length === 0)}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Analisando pagamentos com IA...</span>
                </>
              ) : (
                <>
                  <Sparkles size={15} />
                  <span>Analisar com IA</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleConfirmApply}
              disabled={selectedItems.filter(i => i.amount > 0).length === 0}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <CheckCircle2 size={15} />
              <span>
                Aplicar {selectedItems.filter(i => i.amount > 0).length} Repasse(s) ({formatCurrency(impact.importedTotal)})
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
