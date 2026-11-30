'use client';

import React, { useState } from 'react';
import { Bookmark, Check, Trash2, X } from 'lucide-react';
import type { DreStudioSavedView } from '@/types/dre-studio';
import { formatIsoDateBr } from './formatters';

interface SavedViewsModalProps {
  open: boolean;
  onClose: () => void;
  views: DreStudioSavedView[];
  onSaveCurrent: (nome: string) => void;
  onApplyView: (view: DreStudioSavedView) => void;
  onDeleteView: (id: string) => void;
}

export function SavedViewsModal({
  open,
  onClose,
  views,
  onSaveCurrent,
  onApplyView,
  onDeleteView,
}: SavedViewsModalProps) {
  const [nome, setNome] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nome.trim();
    if (!trimmed) return;
    onSaveCurrent(trimmed);
    setNome('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 sm:items-center sm:p-4">
      <div className="flex max-h-[85vh] w-full flex-col rounded-t-2xl border border-stone-300 bg-white sm:max-w-lg sm:rounded-xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-amber-700" />
            <h2 className="text-sm font-bold text-slate-900">Visões Salvas (Navegador)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-md text-stone-500 hover:bg-stone-100"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="border-b border-stone-200 bg-stone-50 p-4">
          <label htmlFor="view-name-input" className="block text-xs font-semibold text-slate-800">
            Salvar configuração atual do canvas
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="view-name-input"
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: FCL Consolidado 2026 c/ Pendências"
              className="min-h-[44px] flex-1 rounded-md border border-stone-300 bg-white px-3 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!nome.trim()}
              className="min-h-[44px] rounded-md bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              Salvar
            </button>
          </div>
        </form>

        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {views.length === 0 ? (
            <p className="py-6 text-center text-xs text-stone-500">
              Nenhuma visão salva neste navegador ainda.
            </p>
          ) : (
            views.map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white p-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-slate-900">{v.nome}</div>
                  <div className="mt-0.5 truncate text-[11px] text-stone-500">
                    {v.regime.toUpperCase()} · {formatIsoDateBr(v.dateStart)} – {formatIsoDateBr(v.dateEnd)} ·{' '}
                    {v.empresas.length > 0 ? v.empresas.join(', ') : 'Todas'}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onApplyView(v);
                      onClose();
                    }}
                    className="flex min-h-[40px] items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Abrir</span>
                  </button>

                  {confirmDeleteId === v.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteView(v.id);
                        setConfirmDeleteId(null);
                      }}
                      className="min-h-[40px] rounded border border-red-300 bg-red-700 px-2.5 text-[11px] font-semibold text-white"
                    >
                      Confirmar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(v.id)}
                      className="flex h-10 w-10 items-center justify-center rounded border border-stone-200 text-stone-500 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                      aria-label={`Excluir visão ${v.nome}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
