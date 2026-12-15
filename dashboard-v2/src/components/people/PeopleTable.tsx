"use client";

import { useState, useRef, useEffect } from "react";
import { Trash2, UserCog, AlertCircle, Phone, Copy, Check, Building2, UserRound, MapPin, X, FileText, Clock } from "lucide-react";
import { Employee, AuditIssue, inferEntityType } from "@/types/loans";
import { getRemunerationLabel } from "@/types/loans";
import { formatCurrency } from "@/services/loans.service";
import { PeopleMobileCard } from "./PeopleMobileCard";
import { 
  isExternalEntity, 
  formatWhatsAppLink, 
  PeopleClassificationBadge, 
  RelationshipNatureBadge, 
  PeopleHealthBadge,
  formatCompanyTime,
  calculateCombinedCompanyTime,
  getCompanyLogoUrl
} from "./PeopleBadges";

import { MonthlyCost } from "@/types/loans";
import { PeopleHRService } from "@/services/people-hr.service";
import { PjAdditiveService } from "@/services/pj-additive.service";

interface PeopleTableProps {
  employees: Employee[];
  allEmployees?: Employee[];
  monthlyCosts?: MonthlyCost[];
  onEdit: (id: string) => void;
  onDelete: (employee: Employee) => void;
  onEmployeeClick: (id: string) => void;
  showValues: boolean;
  auditIssues?: Record<string, AuditIssue[]>;
  noRaiseMonths?: number;
  noPromoMonths?: number;
  noGradeMonths?: number;
  itemsPerPage?: number;
  onFilterSelect?: (type: 'company' | 'department' | 'job_role' | 'responsible_name' | 'linkType' | 'nature' | 'name' | 'level' | 'location', value: string) => void;
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
  onExportPdf?: (employee: Employee) => void;
  filterPendingAdditive?: boolean;
  onTogglePendingAdditive?: () => void;
  pendingAdditiveCount?: number;
  overdueAdditiveCount?: number;
  selectionMode?: boolean;
  selectedIds?: string[];
  onToggleSelect?: (id: string) => void;
  onToggleSelectAllVisible?: (ids: string[]) => void;
}

const STATUS_STYLES: Record<string, string> = {
  Ativo: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  Férias: 'bg-amber-50 text-amber-700 border-amber-100',
  Inativo: 'bg-red-50 text-red-600 border-red-100',
  Provisão: 'bg-blue-50 text-blue-700 border-blue-100',
  default: 'bg-slate-50 text-slate-600 border-slate-200',
};

export function PeopleTable({ 
  employees, 
  allEmployees,
  monthlyCosts = [],
  onEdit, 
  onDelete, 
  onEmployeeClick, 
  showValues, 
  auditIssues = {}, 
  noRaiseMonths, 
  noPromoMonths, 
  noGradeMonths,
  itemsPerPage = 10,
  onFilterSelect,
  hasActiveFilters = false,
  onClearFilters,
  onExportPdf,
  filterPendingAdditive = false,
  onTogglePendingAdditive,
  pendingAdditiveCount = 0,
  overdueAdditiveCount = 0,
  selectionMode = false,
  selectedIds = [],
  onToggleSelect,
  onToggleSelectAllVisible,
}: PeopleTableProps) {
  const [currentPage, setCurrentPage] = useState(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedPixId, setCopiedPixId] = useState<string | null>(null);
  const [copiedReminderId, setCopiedReminderId] = useState<string | null>(null);
  const [scrollWidth, setScrollWidth] = useState(1200);

  const handleSendZapSignReminder = (e: React.MouseEvent, emp: Employee) => {
    e.stopPropagation();
    const sla = PjAdditiveService.checkPendingAdditiveSla(emp.links_aditivos);
    const waUrl = PjAdditiveService.buildZapSignReminderWhatsAppUrl(emp, sla);
    if (waUrl) {
      window.open(waUrl, "_blank", "noopener,noreferrer");
      return;
    }
    const text = PjAdditiveService.buildZapSignReminderText(emp, sla);
    navigator.clipboard.writeText(text).then(() => {
      setCopiedReminderId(emp.id);
      setTimeout(() => setCopiedReminderId(null), 2500);
    });
  };

  const topScrollRef = useRef<HTMLDivElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);

  // Sync scroll handlers
  const handleTopScroll = () => {
    if (topScrollRef.current && tableScrollRef.current) {
      tableScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    }
  };

  const handleTableScroll = () => {
    if (topScrollRef.current && tableScrollRef.current) {
      topScrollRef.current.scrollLeft = tableScrollRef.current.scrollLeft;
    }
  };

  // Reset page when itemsPerPage changes
  useEffect(() => {
    setCurrentPage(1);
  }, [itemsPerPage]);

  // Dynamically calculate table width for scrollbar helper
  useEffect(() => {
    const timer = setTimeout(() => {
      if (tableScrollRef.current) {
        setScrollWidth(tableScrollRef.current.scrollWidth);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [employees, currentPage, itemsPerPage]);
  
  const handleCopyPix = (e: React.MouseEvent, emp: Employee) => {
    e.stopPropagation();
    if (!emp.pix_key) return;
    navigator.clipboard.writeText(emp.pix_key).then(() => {
      setCopiedPixId(emp.id);
      setTimeout(() => setCopiedPixId(null), 2000);
    });
  };
  
  const totalPages = Math.ceil(employees.length / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedEmployees = employees.slice(startIndex, startIndex + itemsPerPage);
  const selectedIdSet = new Set(selectedIds);
  const visibleIds = paginatedEmployees.map(e => e.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedIdSet.has(id));
  const someVisibleSelected = !allVisibleSelected && visibleIds.some(id => selectedIdSet.has(id));

  const handlePrevPage = () => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  };

  const handleNextPage = () => {
    if (currentPage < totalPages) setCurrentPage(currentPage + 1);
  };

  const handleCopyLink = (e: React.MouseEvent, emp: Employee) => {
    e.stopPropagation();
    const link = emp.executive_link || `${window.location.origin}/people?employeeId=${emp.id}&tab=fichaExecutiva`;
    navigator.clipboard.writeText(link).then(() => {
      setCopiedId(emp.id);
      setTimeout(() => setCopiedId(null), 2000);
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mt-6">
      <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex justify-between items-center flex-wrap gap-2">
        <div className="flex items-center gap-3 flex-wrap">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2 uppercase tracking-tight">
            Listagem de Contratados
            <span className="bg-white px-2 py-0.5 rounded border border-slate-200 text-[10px] text-slate-500 font-bold">
              {employees.length} REGISTROS
            </span>
          </h3>

          {onTogglePendingAdditive && (
            <button
              type="button"
              onClick={onTogglePendingAdditive}
              className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-xl text-xs font-bold transition-all active:scale-95 shrink-0 uppercase shadow-sm ${
                filterPendingAdditive
                  ? 'border-amber-400 bg-amber-100 text-amber-900 font-black ring-2 ring-amber-400/30'
                  : overdueAdditiveCount > 0
                  ? 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
              }`}
              title="Filtrar apenas prestadores PJ com Termo Aditivo pendente de assinatura no ZapSign"
            >
              <Clock size={13} className={overdueAdditiveCount > 0 || filterPendingAdditive ? 'text-amber-600' : 'text-emerald-600'} />
              <span>Aditivos Pendentes ZapSign</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                filterPendingAdditive || overdueAdditiveCount > 0
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}>
                {pendingAdditiveCount}
              </span>
            </button>
          )}

          {hasActiveFilters && onClearFilters && (
            <button
              onClick={onClearFilters}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-xl text-xs font-bold transition-all active:scale-95 shrink-0 uppercase shadow-sm"
              title="Limpar todos os filtros ativos"
            >
              <X size={13} />
              <span>Limpar Filtros</span>
            </button>
          )}
        </div>
        
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <button 
              onClick={handlePrevPage}
              disabled={currentPage === 1}
              className="p-1.5 px-4 bg-white border border-slate-200 rounded-lg text-[10px] font-black text-slate-600 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
            >
              ANTERIOR
            </button>
            <span className="text-[10px] font-bold text-slate-500 uppercase">
              Pág {currentPage} de {totalPages}
            </span>
            <button 
              onClick={handleNextPage}
              disabled={currentPage === totalPages}
              className="p-1.5 px-4 bg-white border border-slate-200 rounded-lg text-[10px] font-black text-slate-600 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
            >
              PRÓXIMO
            </button>
          </div>
        )}
      </div>

      {/* Synced top scrollbar */}
      <div 
        ref={topScrollRef} 
        onScroll={handleTopScroll}
        className="overflow-x-auto hidden md:block bg-slate-50/50 border-b border-slate-100 scrollbar-thin scrollbar-thumb-slate-300"
        style={{ height: '8px' }}
      >
        <div style={{ width: `${scrollWidth}px`, height: '1px' }} />
      </div>

      <div 
        ref={tableScrollRef}
        onScroll={handleTableScroll}
        className="overflow-x-auto hidden md:block"
      >
        <table className="w-full text-left border-collapse" style={{ minWidth: '1150px' }}>
          <thead>
            <tr className="bg-slate-50/80 text-slate-500 text-[10px] font-black uppercase tracking-wider border-b border-slate-100">
              {selectionMode && (
                <th className="py-4 pl-4 pr-2 w-12 text-center">
                  <button
                    type="button"
                    onClick={() => onToggleSelectAllVisible?.(visibleIds)}
                    aria-label={allVisibleSelected ? "Desmarcar visíveis da página" : "Selecionar todos visíveis da página"}
                    title={allVisibleSelected ? "Desmarcar visíveis da página" : "Selecionar todos visíveis da página"}
                    className={`w-9 h-9 rounded-xl border inline-flex items-center justify-center transition-all ${
                      allVisibleSelected
                        ? "bg-blue-600 border-blue-600 text-white shadow-sm"
                        : someVisibleSelected
                          ? "bg-blue-100 border-blue-400 text-blue-700"
                          : "bg-white border-slate-300 text-transparent hover:border-blue-400"
                    }`}
                  >
                    {allVisibleSelected ? <Check size={14} strokeWidth={3} /> : someVisibleSelected ? <span className="w-2.5 h-0.5 bg-blue-700 rounded-full" /> : <Check size={14} />}
                  </button>
                </th>
              )}
              <th className="py-4 px-6 min-w-[280px]">Contratado / Perfil</th>
              <th className="py-4 px-4 text-center">Classificação PB</th>
              <th className="py-4 px-4 text-center">Regime & Natureza</th>
              <th className="py-4 px-4 text-center">Qualidade Cadastral</th>
              <th className="py-4 px-4 text-center">Empresa</th>
              <th className="py-4 px-4 text-right">Custo Contratual</th>
              <th className="py-4 px-4 text-center">Início</th>
              <th className="py-4 px-4 text-center">Vencimento</th>
              <th className="py-4 px-6 text-center">Ações & Contato</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedEmployees.length === 0 ? (
              <tr>
                <td colSpan={selectionMode ? 10 : 9} className="py-12 text-center text-slate-400 text-sm italic">
                  Nenhum contratado encontrado para os filtros selecionados.
                </td>
              </tr>
            ) : (
              paginatedEmployees.map((emp) => {
                const statusStyle = STATUS_STYLES[emp.status] || STATUS_STYLES.default;
                const isExpiringSoon = emp.contract_expiry_date ? (() => {
                  const expiry = new Date(emp.contract_expiry_date + 'T12:00:00');
                  const now = new Date();
                  const diffTime = expiry.getTime() - now.getTime();
                  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                  return diffDays >= 0 && diffDays <= 10;
                })() : false;
                
                const empIssues = auditIssues[emp.id] || [];
                const now = new Date();
                const hasGlosa = !!emp.has_invoice_glosa;
                const hasLoan = (emp.balance || 0) > 0;
                let hasNoRaise = false;
                let hasNoPromo = false;
                let hasNoGrade = false;

                if (noRaiseMonths) {
                  const dRaise = new Date((emp.last_raise_date || emp.start_date || '') + 'T00:00:00');
                  if (!isNaN(dRaise.getTime())) {
                    const diffMonths = (now.getFullYear() - dRaise.getFullYear()) * 12 + (now.getMonth() - dRaise.getMonth());
                    hasNoRaise = diffMonths >= noRaiseMonths;
                  }
                }
                
                if (noPromoMonths) {
                  const dPromo = new Date((emp.department_start_date || emp.start_date || '') + 'T00:00:00');
                  if (!isNaN(dPromo.getTime())) {
                    const diffMonths = (now.getFullYear() - dPromo.getFullYear()) * 12 + (now.getMonth() - dPromo.getMonth());
                    hasNoPromo = diffMonths >= noPromoMonths;
                  }
                }

                if (noGradeMonths) {
                  const dGrade = new Date((emp.last_grade_date || emp.start_date || '') + 'T00:00:00');
                  if (!isNaN(dGrade.getTime())) {
                    const diffMonths = (now.getFullYear() - dGrade.getFullYear()) * 12 + (now.getMonth() - dGrade.getMonth());
                    hasNoGrade = diffMonths >= noGradeMonths;
                  }
                }

                const resolvedEntityType = inferEntityType(emp);
                const isExternal = isExternalEntity(resolvedEntityType);
                // Razão Social só aparece para entidades externas (PJ/MEI); CLT usa sempre o nome pessoal
                const displayName = isExternal && emp.corporate_name ? emp.corporate_name : emp.name;
                const avatarSrc = emp.photo_url || emp.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=e2e8f0&color=475569&bold=true`;
                const waLink = formatWhatsAppLink(emp.phone_professional);
                const additiveSla = PjAdditiveService.checkPendingAdditiveSla(emp.links_aditivos);

                return (
                  <tr 
                    key={emp.id} 
                    className={`hover:bg-slate-50/50 transition-all cursor-pointer group ${selectionMode && selectedIdSet.has(emp.id) ? 'bg-blue-50/40' : ''}`}
                    onClick={() => selectionMode && onToggleSelect ? onToggleSelect(emp.id) : onEmployeeClick(emp.id)}
                  >
                    {selectionMode && (
                      <td className="py-4 pl-4 pr-2 text-center" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => onToggleSelect?.(emp.id)}
                          aria-label={selectedIdSet.has(emp.id) ? `Desmarcar ${emp.name}` : `Selecionar ${emp.name}`}
                          aria-pressed={selectedIdSet.has(emp.id)}
                          className={`w-9 h-9 rounded-xl border inline-flex items-center justify-center transition-all ${
                            selectedIdSet.has(emp.id)
                              ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                              : 'bg-white border-slate-300 text-transparent hover:border-blue-400'
                          }`}
                        >
                          <Check size={14} strokeWidth={3} />
                        </button>
                      </td>
                    )}
                    <td className="py-4 px-6">
                      <div className="flex items-center gap-3">
                        {isExternal && !(emp.photo_url || emp.avatar) ? (
                          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-100 flex items-center justify-center text-amber-700 shrink-0">
                            <Building2 size={18} />
                          </div>
                        ) : (
                          <img 
                            src={avatarSrc}
                            alt={displayName}
                            className="w-10 h-10 rounded-xl object-cover border border-slate-100 shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-bold text-slate-800 truncate group-hover:text-emerald-600 transition-colors max-w-[150px]" title={displayName}>
                              {displayName}
                            </p>
                            {empIssues.length > 0 && (
                              <span className="inline-flex items-center justify-center text-amber-500 hover:text-amber-600 transition-colors shrink-0" title={`Auditoria: Encontrada(s) ${empIssues.length} inconsistência(s) de dados.`}>
                                <AlertCircle size={13} className="fill-amber-50" />
                              </span>
                            )}
                            <div className="flex items-center gap-0.5 ml-1 shrink-0">
                              {hasGlosa && <span title="Houve Glosa na NF" className="text-[11px] cursor-help">⚠️</span>}
                              {hasLoan && <span title="Possui Empréstimo Ativo" className="text-[11px] cursor-help">💸</span>}
                              {hasNoRaise && <span title={`Mesmo Valor Base há mais de ${noRaiseMonths} meses`} className="text-[11px] cursor-help">⏳</span>}
                              {hasNoPromo && <span title={`Mesmo Nível há mais de ${noPromoMonths} meses`} className="text-[11px] cursor-help">🎯</span>}
                              {hasNoGrade && <span title={`Mesmo Grau há mais de ${noGradeMonths} meses`} className="text-[11px] cursor-help">⭐</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <span className={`text-[8px] px-1.5 py-0.5 rounded border font-black uppercase tracking-wider ${statusStyle}`}>
                              {emp.status}
                            </span>
                            {additiveSla.hasPending && (
                              <button
                                type="button"
                                onClick={(e) => handleSendZapSignReminder(e, emp)}
                                title={
                                  additiveSla.isOverdue
                                    ? `SLA Estourado (${additiveSla.daysElapsed} dias): Clique para enviar lembrete padronizado no WhatsApp`
                                    : `Minuta em assinatura no ZapSign (${additiveSla.daysElapsed}d): Clique para enviar lembrete no WhatsApp`
                                }
                                className={`text-[8px] px-1.5 py-0.5 rounded border font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer transition-all hover:scale-105 ${
                                  copiedReminderId === emp.id
                                    ? "bg-emerald-600 text-white border-emerald-600"
                                    : additiveSla.isOverdue
                                    ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700 animate-pulse"
                                    : "bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300"
                                }`}
                              >
                                {copiedReminderId === emp.id
                                  ? "✓ Lembrete Copiado!"
                                  : `${additiveSla.isOverdue ? "⚠️ Cobrar ZapSign" : "ZapSign"} (${additiveSla.daysElapsed}d)`}
                              </button>
                            )}
                            {isExternal ? (
                              <>
                                {emp.responsible_name && (
                                  <span className="text-[10px] font-semibold text-slate-400 truncate max-w-[150px] flex items-center gap-0.5">
                                    <UserRound size={8} /> RL: {emp.responsible_name.toUpperCase()}
                                  </span>
                                )}
                                {emp.job_role && (
                                  <span className="text-[10px] font-medium text-slate-500 truncate max-w-[170px]" title={emp.job_role}>
                                    {emp.job_role}
                                  </span>
                                )}
                              </>
                            ) : (
                              emp.job_role && (
                                <span className="text-[10px] font-semibold text-slate-400 truncate max-w-[150px]">
                                  {emp.job_role}
                                </span>
                              )
                            )}
                            {emp.service_location && (
                              <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 rounded flex items-center gap-1 shrink-0" title="Local de Prestação do Serviço">
                                <MapPin size={10} className="text-amber-500 shrink-0" /> {emp.service_location}
                              </span>
                            )}
                            {emp.pix_key && (
                              <span 
                                onClick={(e) => handleCopyPix(e, emp)}
                                className={`text-[9px] font-mono font-bold transition-all px-1.5 py-0.5 rounded border cursor-copy inline-flex items-center gap-1 shrink-0 ${
                                  copiedPixId === emp.id 
                                    ? "bg-emerald-500 text-white border-emerald-500 shadow-sm" 
                                    : "bg-slate-50 hover:bg-slate-100 text-slate-500 border-slate-100 hover:text-slate-700"
                                }`}
                                title="Chave PIX (Clique para copiar)"
                              >
                                <span className={copiedPixId === emp.id ? "text-emerald-100" : "text-slate-400 font-sans font-black text-[8px]"}>
                                  {copiedPixId === emp.id ? "Copiado!" : "PIX:"}
                                </span> 
                                {copiedPixId !== emp.id && emp.pix_key}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-4 text-center">
                      <PeopleClassificationBadge level={emp.camada} degree={emp.nivel} />
                    </td>
                    <td className="py-4 px-4 text-center">
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-[9px] font-black text-slate-500 uppercase tracking-wider">
                          {emp.linkType || <span className="text-slate-300 font-normal">—</span>}
                        </span>
                        <RelationshipNatureBadge nature={emp.relationshipNature} />
                      </div>
                    </td>
                    <td className="py-4 px-4 text-center">
                      <PeopleHealthBadge employee={emp} />
                    </td>
                    <td className="py-4 px-4 text-center">
                      <div className="inline-flex items-center justify-center gap-1.5 bg-slate-50 border border-slate-200/80 px-2.5 py-1 rounded-lg shadow-2xs">
                        <img src={getCompanyLogoUrl(emp.company)} alt={emp.company} className="h-3.5 max-w-[40px] object-contain shrink-0" />
                        <span className="text-[10px] font-black text-slate-700 uppercase tracking-wider">{emp.company}</span>
                      </div>
                    </td>
                    <td className="py-4 px-4 text-right tabular-nums">
                      {showValues ? (() => {
                        const empCosts = monthlyCosts.filter(c => c.employee_id === emp.id);
                        const stats = PeopleHRService.computeCostStats(empCosts);
                        const historicoCustoTotal = stats?.total;
                        const historicoCustoMedio = stats?.average;

                        return (
                          <div className="flex flex-col items-end">
                            {emp.remuneration > 0 ? (
                              <span className="text-sm font-bold text-slate-700">
                                {formatCurrency(emp.remuneration)}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-xs">—</span>
                            )}
                            <div className="text-[10px] text-slate-400 font-medium leading-tight">
                              {emp.remuneration_fixed !== undefined && emp.remuneration_fixed > 0 && emp.remuneration_fixed !== emp.remuneration && (
                                <div>Base: {formatCurrency(emp.remuneration_fixed)}</div>
                              )}
                              {emp.remuneration_bonus !== undefined && emp.remuneration_bonus > 0 && (
                                <div className="text-indigo-500 font-semibold">Bônus: {formatCurrency(emp.remuneration_bonus)}</div>
                              )}
                              {emp.remuneration_commission !== undefined && emp.remuneration_commission > 0 && (
                                <div className="text-purple-500 font-semibold">Comissão: {formatCurrency(emp.remuneration_commission)}</div>
                              )}
                              {(() => {
                                const empList = allEmployees || employees;
                                const linkedPrevId = emp.metadata?.linked_previous_employee_id;
                                const prevEmp = linkedPrevId ? empList.find(e => e.id === linkedPrevId) : undefined;
                                if (prevEmp && prevEmp.remuneration > 0) {
                                  const prevLabel = prevEmp.linkType || prevEmp.employment_type || 'CLT';
                                  return (
                                    <div className="mt-1 text-[9px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                                      Anterior ({prevLabel}): {formatCurrency(prevEmp.remuneration)}
                                    </div>
                                  );
                                }
                                return null;
                              })()}
                            </div>
                            {historicoCustoTotal !== undefined && historicoCustoTotal > 0 && (
                              <div className="mt-1 pt-1 border-t border-slate-100 text-[10px] text-slate-500 font-medium leading-tight text-right">
                                <div>Total Hist.: <span className="font-extrabold text-emerald-700">{formatCurrency(historicoCustoTotal)}</span></div>
                                {historicoCustoMedio !== undefined && historicoCustoMedio > 0 && (
                                  <div>Média/mês: <span className="font-extrabold text-blue-700">{formatCurrency(historicoCustoMedio)}</span></div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })() : (
                        <span className="text-slate-300 font-normal">••••••</span>
                      )}
                    </td>
                    <td className="py-4 px-4 text-center">
                      {emp.start_date ? (
                        <div className="flex flex-col items-center justify-center gap-0.5">
                          <span className="text-[10px] text-slate-400 tabular-nums">
                            {new Date(emp.start_date + 'T12:00:00').toLocaleDateString('pt-BR')}
                          </span>
                          {(() => {
                            const empList = allEmployees || employees;
                            const linkedPrevId = emp.metadata?.linked_previous_employee_id;
                            const prevEmp = linkedPrevId ? empList.find(e => e.id === linkedPrevId) : undefined;

                            if (prevEmp) {
                              const prevLabel = prevEmp.linkType || prevEmp.employment_type || 'CLT';
                              const currLabel = emp.linkType || emp.employment_type || 'PJ';
                              const prevEndDate = prevEmp.resignation_date || prevEmp.status_end_date;
                              const currEndDate = emp.status === 'Inativo' ? (emp.resignation_date || emp.status_end_date) : undefined;
                              const prevTenure = formatCompanyTime(prevEmp.start_date, prevEndDate, true);
                              const currTenure = formatCompanyTime(emp.start_date, currEndDate, true);
                              const combinedTenure = calculateCombinedCompanyTime(prevEmp.start_date, prevEndDate, emp.start_date, currEndDate);

                              return (
                                <div className="flex flex-col items-center gap-1 mt-0.5">
                                  <div className="flex items-center gap-1 text-[9px] font-bold">
                                    <span className="bg-slate-100 text-slate-600 px-1 py-0.2 rounded border border-slate-200">
                                      {prevLabel}: {prevTenure}
                                    </span>
                                    <span className="bg-emerald-50 text-emerald-700 px-1 py-0.2 rounded border border-emerald-200">
                                      {currLabel}: {currTenure}
                                    </span>
                                  </div>
                                  <span className="text-[10px] font-black text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200 shadow-2xs">
                                    Total: {combinedTenure}
                                  </span>
                                </div>
                              );
                            }

                            const endDate = emp.status === 'Inativo' ? (emp.resignation_date || emp.status_end_date) : undefined;
                            return (
                              <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">
                                {formatCompanyTime(emp.start_date, endDate)}
                              </span>
                            );
                          })()}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-300">—</span>
                      )}
                    </td>
                    <td className="py-4 px-4 text-center">
                      {emp.contract_expiry_date ? (
                        <span className={`text-xs font-bold tabular-nums ${isExpiringSoon ? 'text-amber-500' : 'text-slate-600'}`}>
                          {new Date(emp.contract_expiry_date + 'T12:00:00').toLocaleDateString('pt-BR')}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-300">—</span>
                      )}
                    </td>
                    <td className="py-4 px-6 text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-1.5">
                        {waLink ? (
                          <a href={waLink} target="_blank" rel="noopener noreferrer" className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-600 hover:text-emerald-700 rounded-lg transition-all border border-emerald-100" title={`WhatsApp Profissional: ${emp.phone_professional}`}>
                            <Phone size={13} className="fill-emerald-600/10" />
                          </a>
                        ) : (
                          <span className="p-1.5 bg-slate-50 text-slate-300 rounded-lg border border-slate-100 cursor-not-allowed" title="WhatsApp indisponível">
                            <Phone size={13} />
                          </span>
                        )}
                        {additiveSla.hasPending && (
                          <button
                            type="button"
                            onClick={(e) => handleSendZapSignReminder(e, emp)}
                            className={`p-1.5 rounded-lg border transition-all flex items-center gap-0.5 text-[9px] font-black shadow-2xs ${
                              copiedReminderId === emp.id
                                ? "bg-emerald-600 text-white border-emerald-600"
                                : additiveSla.isOverdue
                                ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300"
                                : "bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-200"
                            }`}
                            title="Disparar mensagem padronizada de lembrete de assinatura do Termo Aditivo no WhatsApp"
                          >
                            <Clock size={11} />
                            <span>{copiedReminderId === emp.id ? "Copiado!" : "Cobrar"}</span>
                          </button>
                        )}
                        <button onClick={(e) => handleCopyLink(e, emp)} className={`p-1.5 rounded-lg border transition-all flex items-center gap-0.5 text-[9px] font-black ${copiedId === emp.id ? "bg-emerald-500 text-white border-emerald-500 shadow-sm" : "bg-white hover:bg-slate-50 text-slate-500 border-slate-200"}`} title="Copiar Link Executivo">
                          {copiedId === emp.id ? <Check size={11} /> : <Copy size={11} />}
                          {copiedId === emp.id ? "Copiado!" : "Link"}
                        </button>
                        {onExportPdf && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onExportPdf(emp);
                            }}
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition-all flex items-center gap-0.5 text-[9px] font-black shadow-2xs"
                            title="Exportar Ficha / Relatório em PDF"
                          >
                            <FileText size={11} />
                            <span>PDF</span>
                          </button>
                        )}
                        <button onClick={() => onEdit(emp.id)} className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-700 rounded-lg transition-all" title="Editar Ficha">
                          <UserCog size={14} />
                        </button>
                        <button onClick={() => onDelete(emp)} className="p-1.5 hover:bg-red-50 text-slate-400 hover:text-red-600 rounded-lg transition-all" title="Excluir">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="md:hidden p-4 space-y-3 bg-slate-50/30">
        {paginatedEmployees.length === 0 ? (
          <p className="py-8 text-center text-slate-400 text-sm italic">
            Nenhum contratado encontrado para os filtros selecionados.
          </p>
        ) : (
          paginatedEmployees.map((emp) => {
            const empIssues = auditIssues[emp.id] || [];
            const now = new Date();
            let hasNoRaise = false;
            let hasNoPromo = false;
            let hasNoGrade = false;

            if (noRaiseMonths) {
              const dRaise = new Date((emp.last_raise_date || emp.start_date || '') + 'T00:00:00');
              if (!isNaN(dRaise.getTime())) {
                const diffMonths = (now.getFullYear() - dRaise.getFullYear()) * 12 + (now.getMonth() - dRaise.getMonth());
                hasNoRaise = diffMonths >= noRaiseMonths;
              }
            }
            if (noPromoMonths) {
              const dPromo = new Date((emp.department_start_date || emp.start_date || '') + 'T00:00:00');
              if (!isNaN(dPromo.getTime())) {
                const diffMonths = (now.getFullYear() - dPromo.getFullYear()) * 12 + (now.getMonth() - dPromo.getMonth());
                hasNoPromo = diffMonths >= noPromoMonths;
              }
            }
            if (noGradeMonths) {
              const dGrade = new Date((emp.last_grade_date || emp.start_date || '') + 'T00:00:00');
              if (!isNaN(dGrade.getTime())) {
                const diffMonths = (now.getFullYear() - dGrade.getFullYear()) * 12 + (now.getMonth() - dGrade.getMonth());
                hasNoGrade = diffMonths >= noGradeMonths;
              }
            }

            const empCosts = monthlyCosts.filter(c => c.employee_id === emp.id);
            const stats = PeopleHRService.computeCostStats(empCosts);
            const historicoCustoTotal = stats?.total;
            const historicoCustoMedio = stats?.average;

            return (
              <div key={emp.id} className="relative group" onClick={() => { if (!selectionMode) onEmployeeClick(emp.id); }}>
                <PeopleMobileCard 
                  employee={emp}
                  allEmployees={allEmployees || employees}
                  onClick={onEmployeeClick}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  showValues={showValues}
                  hasAuditIssues={empIssues.length > 0}
                  hasGlosa={!!emp.has_invoice_glosa}
                  hasLoan={(emp.balance || 0) > 0}
                  hasNoRaise={hasNoRaise}
                  hasNoPromo={hasNoPromo}
                  hasNoGrade={hasNoGrade}
                  noRaiseMonths={noRaiseMonths}
                  noPromoMonths={noPromoMonths}
                  noGradeMonths={noGradeMonths}
                  historicoCustoTotal={historicoCustoTotal}
                  historicoCustoMedio={historicoCustoMedio}
                  onFilterSelect={onFilterSelect}
                  onExportPdf={onExportPdf}
                  selectionMode={selectionMode}
                  isSelected={selectedIdSet.has(emp.id)}
                  onToggleSelect={onToggleSelect}
                />
                <div className="absolute top-4 right-20 flex gap-1" onClick={e => e.stopPropagation()}>
                  <button onClick={() => onEdit(emp.id)} className="p-1.5 bg-white/95 backdrop-blur border border-slate-200 text-slate-500 hover:text-slate-800 rounded-lg shadow-sm active:scale-90 transition-transform" title="Editar Ficha">
                    <UserCog size={13} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom pagination */}
      {totalPages > 1 && (
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex justify-center md:justify-end items-center gap-2">
          <button 
            onClick={handlePrevPage}
            disabled={currentPage === 1}
            className="p-1.5 px-4 bg-white border border-slate-200 rounded-lg text-[10px] font-black text-slate-600 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
          >
            ANTERIOR
          </button>
          <span className="text-[10px] font-bold text-slate-500 uppercase">
            Pág {currentPage} de {totalPages}
          </span>
          <button 
            onClick={handleNextPage}
            disabled={currentPage === totalPages}
            className="p-1.5 px-4 bg-white border border-slate-200 rounded-lg text-[10px] font-black text-slate-600 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
          >
            PRÓXIMO
          </button>
        </div>
      )}
    </div>
  );
}
