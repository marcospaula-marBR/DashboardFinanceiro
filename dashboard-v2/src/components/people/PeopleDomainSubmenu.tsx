"use client";

import React from 'react';
import Link from 'next/link';
import {
  Users,
  Building2,
  ShieldCheck,
  Lock,
  ChevronLeft,
  ChevronRight,
  UserCheck,
  Scale,
  LayoutGrid,
  Award,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import {
  PEOPLE_DOMAIN_METADATA,
  type PeopleDomainScope,
  type PeopleScopePolicy,
  type PeopleSubmenuCounts,
} from '@/services/people-access-scope.service';
import { APP_VERSION } from '@/version';

interface PeopleDomainSubmenuGateProps {
  policy: PeopleScopePolicy;
  counts: PeopleSubmenuCounts;
  isLoading: boolean;
  loadError?: string | null;
  onRetryLoad?: () => void;
  onSelectScope: (scope: PeopleDomainScope) => void;
  onOpenBpr?: () => void;
}

export function PeopleDomainSubmenuGate({
  policy,
  counts,
  isLoading,
  loadError,
  onRetryLoad,
  onSelectScope,
  onOpenBpr,
}: PeopleDomainSubmenuGateProps) {
  const rhMeta = PEOPLE_DOMAIN_METADATA.rh_clt;
  const pjMeta = PEOPLE_DOMAIN_METADATA.juridico_pj;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      {/* Header Mobile First com P0 Voltar ao Início */}
      <header className="bg-white border-b border-slate-200 px-4 py-3 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="min-h-[44px] flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:border-amber-400 hover:bg-amber-50 text-slate-700 hover:text-amber-800 transition-all text-xs font-bold shrink-0 active:scale-95"
          >
            <ChevronLeft size={15} />
            <span>Voltar ao Início</span>
          </Link>
          <div className="min-w-0 hidden sm:block">
            <h1 className="text-sm font-black text-slate-900 tracking-tight truncate">
              PeopleBoard • Seleção de Escopo de Governança
            </h1>
            <p className="text-[11px] text-slate-500 truncate">
              Separação entre Quadro Interno (RH) e Contratos Empresariais (Jurídico)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenBpr && policy.allowedScopes.length > 0 && (
            <button
              type="button"
              onClick={onOpenBpr}
              className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-400/80 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 text-xs font-black uppercase shadow-xs transition-all active:scale-95 cursor-pointer"
              title="Abrir simulador e apuração do BPR consolidando os escopos permitidos"
            >
              <Award size={15} />
              <span>BPR (Bônus)</span>
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-black uppercase text-slate-700">
            <ShieldCheck size={13} className="text-emerald-600" />
            <span>RBAC: {policy.role.toUpperCase()}</span>
          </span>
          <span className="text-[10px] font-mono text-slate-500 bg-slate-100 border border-slate-200 px-2 py-1 rounded-lg">
            {APP_VERSION}
          </span>
        </div>
      </header>

      {/* Main Hub */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-6 sm:px-6 sm:py-10 space-y-6">
        {loadError && (
          <div
            role="alert"
            className="bg-rose-50 border border-rose-300 text-rose-900 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
          >
            <div className="flex items-start gap-3 min-w-0">
              <AlertTriangle size={20} className="text-rose-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <strong className="text-sm font-black block">
                  Falha ao carregar colaboradores do banco de dados (Supabase)
                </strong>
                <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                  {loadError} — Verifique se o servidor Supabase está acessível/ativo no momento e tente recarregar a base.
                </p>
              </div>
            </div>
            {onRetryLoad && (
              <button
                type="button"
                onClick={onRetryLoad}
                disabled={isLoading}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shrink-0 shadow-xs transition-all cursor-pointer active:scale-95"
              >
                <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
                <span>{isLoading ? 'Carregando...' : 'Tentar Novamente'}</span>
              </button>
            )}
          </div>
        )}

        <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-7 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-black uppercase tracking-wider text-emerald-800">
              <Lock size={12} />
              Isolamento de Dados Sensíveis &amp; Auth Ready
            </span>
            <span className="text-[11px] font-semibold text-slate-500">
              Escolha o módulo antes de carregar KPIs, cards ou históricos financeiros
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            People — Acesso Segregado por Área Responsável
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-3xl">
            Para proteção de dados pessoais, contratuais e preparação para controle de acesso por perfil (Auth),
            colaboradores <strong>CLT / Estagiários</strong> (responsabilidade do <strong>RH</strong>) e empresas contratadas{' '}
            <strong>PJ / MEI</strong> (responsabilidade do <strong>Jurídico</strong>) operam em visões isoladas.
          </p>
        </div>

        {/* Cards Mobile First */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
          {policy.canViewCltEstagio && (
            <section
              aria-label={rhMeta.title}
              className="bg-white rounded-3xl border-2 border-blue-200 hover:border-blue-400 shadow-sm hover:shadow-md transition-all p-5 sm:p-6 flex flex-col justify-between gap-5"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0">
                    <UserCheck size={24} />
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <span className="px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-[10px] font-black uppercase text-blue-800">
                      Responsabilidade: RH
                    </span>
                    <span className="px-2 py-1 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-mono font-bold text-slate-600">
                      Auth: {rhMeta.authScopeCode}
                    </span>
                  </div>
                </div>

                <div>
                  <h3 className="text-lg font-black text-slate-900 tracking-tight">
                    {rhMeta.title}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    {rhMeta.description}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2">
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Ativos</span>
                    <span className="text-lg font-black text-slate-900 tabular-nums">
                      {isLoading ? '—' : (counts.rhClt?.active ?? 0)}
                    </span>
                  </div>
                  <div className="bg-blue-50/70 border border-blue-100 rounded-2xl p-3">
                    <span className="text-[10px] font-bold uppercase text-blue-700 block">CLT</span>
                    <span className="text-lg font-black text-blue-800 tabular-nums">
                      {isLoading ? '—' : (counts.rhClt?.cltActive ?? 0)}
                    </span>
                  </div>
                  <div className="bg-amber-50/70 border border-amber-100 rounded-2xl p-3">
                    <span className="text-[10px] font-bold uppercase text-amber-800 block">Estágio</span>
                    <span className="text-lg font-black text-amber-900 tabular-nums">
                      {isLoading ? '—' : (counts.rhClt?.estagioActive ?? 0)}
                    </span>
                  </div>
                </div>

                <div className="text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center gap-2">
                  <ShieldCheck size={14} className="shrink-0 text-emerald-600" />
                  <span>Dados contratuais, valores e documentos de PJ/MEI não são exibidos neste módulo.</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectScope('rh_clt')}
                className="min-h-[48px] w-full rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99] cursor-pointer"
              >
                <Users size={16} />
                <span>Acessar Painel RH (CLT &amp; Estágio)</span>
                <ChevronRight size={16} />
              </button>
            </section>
          )}

          {policy.canViewPj && (
            <section
              aria-label={pjMeta.title}
              className="bg-white rounded-3xl border-2 border-teal-200 hover:border-teal-500 shadow-sm hover:shadow-md transition-all p-5 sm:p-6 flex flex-col justify-between gap-5"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0">
                    <Scale size={24} />
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <span className="px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-[10px] font-black uppercase text-teal-800">
                      Responsabilidade: Jurídico
                    </span>
                    <span className="px-2 py-1 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-mono font-bold text-slate-600">
                      Auth: {pjMeta.authScopeCode}
                    </span>
                  </div>
                </div>

                <div>
                  <h3 className="text-lg font-black text-slate-900 tracking-tight">
                    {pjMeta.title}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    {pjMeta.description}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2">
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Ativas</span>
                    <span className="text-lg font-black text-slate-900 tabular-nums">
                      {isLoading ? '—' : (counts.juridicoPj?.active ?? 0)}
                    </span>
                  </div>
                  <div className="bg-teal-50/70 border border-teal-100 rounded-2xl p-3">
                    <span className="text-[10px] font-bold uppercase text-teal-700 block">MEI</span>
                    <span className="text-lg font-black text-teal-800 tabular-nums">
                      {isLoading ? '—' : (counts.juridicoPj?.meiActive ?? 0)}
                    </span>
                  </div>
                  <div className="bg-amber-50/70 border border-amber-100 rounded-2xl p-3">
                    <span className="text-[10px] font-bold uppercase text-amber-800 block">Demais PJ</span>
                    <span className="text-lg font-black text-amber-900 tabular-nums">
                      {isLoading ? '—' : (counts.juridicoPj?.otherPjActive ?? 0)}
                    </span>
                  </div>
                </div>

                <div className="text-[11px] font-medium text-teal-900 bg-teal-50 border border-teal-200 rounded-xl px-3 py-2 flex items-center gap-2">
                  <ShieldCheck size={14} className="shrink-0 text-teal-700" />
                  <span>Folha CLT, férias, FGTS e dados trabalhistas internos não são exibidos neste módulo.</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectScope('juridico_pj')}
                className="min-h-[48px] w-full rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99] cursor-pointer"
              >
                <Building2 size={16} />
                <span>Acessar Painel Jurídico (PJ / MEI)</span>
                <ChevronRight size={16} />
              </button>
            </section>
          )}
        </div>

        {onOpenBpr && policy.allowedScopes.length > 0 && (
          <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
                <Award size={20} />
              </div>
              <div className="min-w-0">
                <strong className="text-sm font-black text-slate-900 block">
                  Simulador &amp; Apuração BPR (Bônus por Participação nos Resultados)
                </strong>
                <span className="text-xs text-slate-600 block mt-0.5">
                  {policy.canViewCltEstagio && policy.canViewPj
                    ? `Consolida automaticamente todos os escopos permitidos (${isLoading ? '—' : (counts.rhClt?.active ?? 0)} CLT/Estágio ativos + ${isLoading ? '—' : (counts.juridicoPj?.active ?? 0)} PJ/MEI ativos).`
                    : 'Consolida exclusivamente os registros permitidos pelo seu perfil RBAC.'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenBpr}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shrink-0 shadow-xs transition-all active:scale-95 cursor-pointer"
            >
              <Award size={15} />
              <span>Abrir BPR Consolidado</span>
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </main>

      <footer className="py-5 px-6 border-t border-slate-200 bg-white text-center text-xs text-slate-400">
        © 2026 Mar Brasil - People Cockpit • Segregação de Acesso RH × Jurídico
      </footer>
    </div>
  );
}

interface PeopleDomainSubmenuBarProps {
  activeScope: PeopleDomainScope;
  policy: PeopleScopePolicy;
  counts: PeopleSubmenuCounts;
  onSelectScope: (scope: PeopleDomainScope) => void;
  onReturnToMenu: () => void;
}

export function PeopleDomainSubmenuBar({
  activeScope,
  policy,
  counts,
  onSelectScope,
  onReturnToMenu,
}: PeopleDomainSubmenuBarProps) {
  const isPj = activeScope === 'juridico_pj';
  const meta = PEOPLE_DOMAIN_METADATA[activeScope];

  return (
    <div
      className={`rounded-2xl border p-3.5 sm:px-4 sm:py-3 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
        isPj
          ? 'bg-teal-50/70 border-teal-200'
          : 'bg-blue-50/70 border-blue-200'
      }`}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
            isPj
              ? 'bg-teal-700 text-white border-teal-800'
              : 'bg-blue-600 text-white border-blue-700'
          }`}
        >
          {isPj ? <Scale size={18} /> : <UserCheck size={18} />}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`text-xs sm:text-sm font-black uppercase tracking-tight ${
                isPj ? 'text-teal-950' : 'text-blue-950'
              }`}
            >
              {meta.title}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                isPj
                  ? 'bg-white text-teal-800 border-teal-300'
                  : 'bg-white text-blue-800 border-blue-300'
              }`}
            >
              {meta.ownerDepartment}
            </span>
          </div>
          <p className="text-[11px] text-slate-600 mt-0.5">
            {isPj
              ? 'Visão isolada para Contratos PJ / MEI: registros e custos CLT/Estágio ocultos desta área.'
              : 'Visão isolada para RH (CLT & Estagiários): registros e dados sensíveis de empresas PJ/MEI ocultos desta área.'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {policy.canSwitchScope ? (
          <>
            <div className="inline-flex rounded-xl bg-white p-1 border border-slate-200 shadow-2xs w-full sm:w-auto">
              <button
                type="button"
                onClick={() => onSelectScope('rh_clt')}
                className={`flex-1 sm:flex-initial min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeScope === 'rh_clt'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Users size={14} />
                <span>CLT &amp; Estágio ({counts.rhClt?.active ?? 0})</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectScope('juridico_pj')}
                className={`flex-1 sm:flex-initial min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeScope === 'juridico_pj'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Building2 size={14} />
                <span>Contratos PJ ({counts.juridicoPj?.active ?? 0})</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onReturnToMenu}
              className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              title="Voltar ao submenu inicial de escolha RH x Jurídico"
            >
              <LayoutGrid size={14} />
              <span>Submenu</span>
            </button>
          </>
        ) : (
          <span className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-[11px] font-bold text-slate-700">
            <Lock size={13} className="text-slate-500" />
            <span>Acesso restrito ao perfil {policy.role.toUpperCase()}</span>
          </span>
        )}
      </div>
    </div>
  );
}
