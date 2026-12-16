import React, { useState, useMemo, useEffect } from 'react';
import { X, Download, FileText, CheckSquare, Square, Printer, FileSpreadsheet, User, Building2, MapPin, CreditCard, DollarSign, History, Calculator, HelpCircle, Link as LinkIcon, Users, ShieldCheck, Sparkles, AlertCircle } from 'lucide-react';
import { Employee, EmploymentContract, MonthlyCost, getRemunerationLabel } from '@/types/loans';
import { formatCurrency } from '@/services/loans.service';
import { formatCompanyTime, calculateCombinedCompanyTime } from './PeopleBadges';

import {
  formatCostOrigem,
  getCostOrigemBadgeStyle,
  filterRelevantProfileCosts,
  computeProfileCostTotals,
  resolveProfileCostAmount,
  resolveProfilePdfIdentity,
  resolveEffectiveLoanSummary,
  summarizeLoanInstallments,
  buildSingleProfileAuditPdfHtml,
  buildSingleProfileFullPdfHtml,
  type ProfileCostBasis,
  type ProfilePdfLoanInstallment,
} from '@/services/people-profile-pdf.service';

export { formatCostOrigem, getCostOrigemBadgeStyle };

interface HistoryItem {
  id: string;
  employee_id?: string;
  event_type: string;
  change_date: string;
  old_salary?: number | null;
  new_salary?: number | null;
  old_role?: string | null;
  new_role?: string | null;
  previous_value?: string;
  new_value?: string;
  observations?: string;
  created_at?: string;
}

export interface ProfileExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: Partial<Employee>;
  history?: HistoryItem[];
  bonds?: EmploymentContract[];
  costs?: MonthlyCost[];
  loanSummary?: { totalTaken: number; totalReceived: number; balance: number } | null;
  loanInstallments?: ProfilePdfLoanInstallment[];
  previousProfile?: Partial<Employee> | null;
  previousCosts?: MonthlyCost[];
  previousHistory?: HistoryItem[];
  initialOnlyCosts?: boolean;
  onOpenBatchAudit?: () => void;
}

export function ProfileExportModal({
  isOpen,
  onClose,
  profile,
  history = [],
  bonds = [],
  costs = [],
  loanSummary = null,
  loanInstallments = [],
  previousProfile = null,
  previousCosts = [],
  previousHistory = [],
  initialOnlyCosts = false,
  onOpenBatchAudit
}: ProfileExportModalProps) {
  const [exportFormat, setExportFormat] = useState<'pdf' | 'csv'>('pdf');
  const [isUnifiedExport, setIsUnifiedExport] = useState(profile.is_unified_history !== false);
  const [reportMode, setReportMode] = useState<'audit' | 'full'>(initialOnlyCosts ? 'audit' : 'full');
  const [costBasis, setCostBasis] = useState<ProfileCostBasis>('company_disbursement');

  // Sincronizar modo quando initialOnlyCosts mudar
  useEffect(() => {
    if (initialOnlyCosts) {
      setReportMode('audit');
      setIncludePersonal(false);
      setIncludeContractual(false);
      setIncludeAddressContact(false);
      setIncludeBanking(false);
      setIncludeRemuneration(false);
      setIncludeTrajectory(false);
      setIncludeCostsHistory(true);
      setIncludeCostsChart(true);
      setIncludeLoans(false);
      setIncludeLoanInstallments(false);
    }
  }, [initialOnlyCosts]);

  // Filtrar custos relevantes (remove competências pré-admissão zeradas) e unificar quando habilitado
  const effectiveCosts = useMemo(() => {
    const base =
      !isUnifiedExport && previousProfile && profile.id
        ? costs.filter((c) => c.employee_id === profile.id)
        : costs;
    return filterRelevantProfileCosts(base, profile, previousProfile, isUnifiedExport);
  }, [costs, isUnifiedExport, previousProfile, profile]);

  const effectiveHistory = useMemo(() => {
    if (!isUnifiedExport && previousProfile && profile.id) {
      return history.filter(h => h.employee_id === profile.id);
    }
    if (isUnifiedExport && previousHistory && previousHistory.length > 0) {
      const seen = new Set<string>();
      const merged: HistoryItem[] = [];
      for (const item of [...history, ...previousHistory]) {
        const key = item.id || `${item.change_date}-${item.event_type}-${item.observations || ''}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
      return merged;
    }
    return history;
  }, [history, previousHistory, isUnifiedExport, previousProfile, profile.id]);

  // Seleção Módulos/Abas do Cadastro
  const [includePersonal, setIncludePersonal] = useState(!initialOnlyCosts);
  const [includeContractual, setIncludeContractual] = useState(!initialOnlyCosts);
  const [includeAddressContact, setIncludeAddressContact] = useState(!initialOnlyCosts);
  const [includeBanking, setIncludeBanking] = useState(!initialOnlyCosts);
  const [includeRemuneration, setIncludeRemuneration] = useState(!initialOnlyCosts);
  const [includeTrajectory, setIncludeTrajectory] = useState(!initialOnlyCosts);
  const [includeCostsHistory, setIncludeCostsHistory] = useState(true);
  const [includeCostsChart, setIncludeCostsChart] = useState(true);
  const [includeLoans, setIncludeLoans] = useState(!initialOnlyCosts);
  const [includeLoanInstallments, setIncludeLoanInstallments] = useState(false);

  const effectiveLoanInstallments = useMemo(() => {
    if (!isUnifiedExport && previousProfile && profile.id) {
      return loanInstallments.filter(item => !item.employee_id || item.employee_id === profile.id);
    }
    return loanInstallments;
  }, [loanInstallments, isUnifiedExport, previousProfile, profile.id]);

  const installmentsSummary = useMemo(
    () => summarizeLoanInstallments(effectiveLoanInstallments),
    [effectiveLoanInstallments]
  );

  const previewEffectiveLoan = useMemo(
    () =>
      resolveEffectiveLoanSummary(
        profile,
        previousProfile && !isUnifiedExport && (profile.totalTaken !== undefined || profile.balance !== undefined)
          ? null
          : loanSummary,
        previousProfile,
        isUnifiedExport
      ),
    [profile, loanSummary, previousProfile, isUnifiedExport]
  );

  const identity = resolveProfilePdfIdentity(profile);
  // Totalizadores acumulados do histórico de custos por verbas
  const costTotals = useMemo(
    () => computeProfileCostTotals(effectiveCosts, costBasis, identity.isPJ),
    [effectiveCosts, costBasis, identity.isPJ]
  );

  if (!isOpen) return null;

  const employeeName = identity.headerTitle;
  const sanitizeFileName = (name: string) => name.replace(/[^a-zA-Z0-9_-]/g, '_');

  // FORMATADOR DATA PT-BR
  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '-';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('pt-BR');
    } catch {
      return dateStr;
    }
  };

  // Helper para rótulo de remuneração
  const remLabel = getRemunerationLabel(profile.linkType || 'CLT');

  // Mapeador de logotipo da empresa do vínculo (disponíveis na pasta /Logos em public)
  const getCompanyLogoUrl = (company?: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const c = (company || '').toLowerCase();
    if (c.includes('dzm')) return origin + '/Logos/DZM.png';
    if (c.includes('grupo') || c.includes('g2')) return origin + '/Logos/Grupo%202.jpeg';
    if (c.includes('ybox')) return origin + '/Logos/Ybox.png';
    if (c.includes('conectius')) return origin + '/Logos/Conectius.png';
    if (c.includes('solucione')) return origin + '/Logos/Solucione.png';
    if (c.includes('brisinha')) return origin + '/Logos/BrisinhAI.jpeg';
    return origin + '/Logos/Mar-Brasil-sem-fundo-preto.png';
  };

  const companyLogoUrl = getCompanyLogoUrl(profile.company);

  // GERADOR CSV ESTRUTURADO (AUDITORIA OU FICHA COMPLETA)
  const handleExportCSV = () => {
    let csv = '';
    const sanitize = (val: any) => `"${String(val || '').replace(/"/g, '""')}"`;
    const prevContrato = profile.remuneration_fixed || profile.remuneration || 0;
    const sortedCostsCSV = [...effectiveCosts].sort((a, b) => a.competencia.localeCompare(b.competencia));

    if (reportMode === 'audit') {
      csv += `"RELATÓRIO DE AUDITORIA DE FATURAMENTO E CUSTOS POR COMPETÊNCIA"\n`;
      if (identity.isPJ) {
        csv += `"Contratada (Razão Social): ${sanitize(identity.headerTitle)}"\n`;
        csv += `"CNPJ: ${sanitize(identity.cnpj || '-')}"\n`;
        csv += `"Responsável Legal pelo CNPJ: ${sanitize(identity.legalRepresentative.name)}"\n`;
        csv += `"CPF do Responsável Legal: ${sanitize(identity.legalRepresentative.cpf || '-')}"\n`;
      } else {
        csv += `"Contratado: ${sanitize(employeeName)}"\n`;
        csv += `"CPF / CNPJ: ${sanitize(profile.document_id || profile.pj_type || '-')}"\n`;
      }
      csv += `"Empresa Contratante: ${sanitize(profile.company || 'MarBR')}"\n`;
      csv += `"Regime Contratual: ${sanitize(identity.regimeLabel)}"\n`;
      csv += `"Escopo / Função: ${sanitize(profile.job_role || '-')}"\n`;
      csv += `"Valor Contratual Previsto: R$ ${prevContrato.toFixed(2).replace('.', ',')}"\n`;
      csv += `"Data de Emissão: ${new Date().toLocaleDateString('pt-BR')} ${new Date().toLocaleTimeString('pt-BR')}"\n\n`;

      csv += `Competência;Regime;Fonte / Origem da Informação;Valor Previsto Contrato;Valor Fixo Real;Bônus;Comissão;Horas Extras;Benefícios;FGTS;13º & Férias;Glosas / Descontos;Custo Real Desembolsado;Diferença (Real - Previsto);Status Auditoria;Observações\n`;

      sortedCostsCSV.forEach(c => {
        const isCLT = c.vinculo_tipo === 'CLT';
        const cReal = (c.valor_liquido || 0) + (isCLT ? (c.valor_adiantamento || 0) : 0);
        const diff = cReal - prevContrato;
        const statusAuditoria = Math.abs(diff) < 0.01 ? 'Conciliado' : (diff > 0 ? 'Acima do Previsto (+)' : 'Abaixo do Previsto (-)');
        const origemLabel = formatCostOrigem(c.origem);
        const ben = (c.valor_vr || 0) + (c.valor_vt || 0) + (c.valor_cesta || 0) + (c.valor_ajuda_custo || 0);
        const decFer = (c.valor_decimo_terceiro || 0) + (c.valor_ferias || 0);

        csv += `${sanitize(c.competencia.slice(0, 7))};${sanitize(c.vinculo_tipo)};${sanitize(origemLabel)};${prevContrato.toFixed(2).replace('.', ',')};${(c.valor_fixo || 0).toFixed(2).replace('.', ',')};${(c.valor_bonus || 0).toFixed(2).replace('.', ',')};${(c.valor_comissao || 0).toFixed(2).replace('.', ',')};${(c.valor_hora_extra || 0).toFixed(2).replace('.', ',')};${ben.toFixed(2).replace('.', ',')};${(c.valor_fgts || 0).toFixed(2).replace('.', ',')};${decFer.toFixed(2).replace('.', ',')};${(c.valor_descontos || 0).toFixed(2).replace('.', ',')};${cReal.toFixed(2).replace('.', ',')};${diff.toFixed(2).replace('.', ',')};${sanitize(statusAuditoria)};${sanitize(c.observacao || '')}\n`;
      });

      if (costTotals) {
        const totalPrevisto = prevContrato * sortedCostsCSV.length;
        const diffTotal = costTotals.realCost - totalPrevisto;
        const statusTotal = Math.abs(diffTotal) < 0.01 ? 'Conciliado' : (diffTotal > 0 ? 'Acima do Previsto (+)' : 'Abaixo do Previsto (-)');
        csv += `TOTAL ACUMULADO (${sortedCostsCSV.length} COMPETÊNCIAS);-;TOTAL;${totalPrevisto.toFixed(2).replace('.', ',')};${costTotals.fixed.toFixed(2).replace('.', ',')};${costTotals.bonus.toFixed(2).replace('.', ',')};${costTotals.comissao.toFixed(2).replace('.', ',')};${costTotals.horaExtra.toFixed(2).replace('.', ',')};${costTotals.beneficios.toFixed(2).replace('.', ',')};${costTotals.fgts.toFixed(2).replace('.', ',')};${(costTotals.decimo + costTotals.ferias).toFixed(2).replace('.', ',')};${costTotals.descontos.toFixed(2).replace('.', ',')};${costTotals.realCost.toFixed(2).replace('.', ',')};${diffTotal.toFixed(2).replace('.', ',')};${sanitize(statusTotal)};-\n`;
      }

      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Auditoria_Custos_${sanitizeFileName(employeeName)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      onClose();
      return;
    }

    // Modo Ficha Completa
    csv += `"FICHA CADASTRAL DO CONTRATADO"\n`;
    csv += `"Emissão: ${new Date().toLocaleDateString('pt-BR')} ${new Date().toLocaleTimeString('pt-BR')}"\n\n`;

    if (includePersonal) {
      if (identity.isPJ) {
        csv += `"1. IDENTIFICAÇÃO DA PESSOA JURÍDICA E RESPONSÁVEL LEGAL PELO CNPJ"\n`;
        csv += `Campo;Valor\n`;
        csv += `Razão Social;${sanitize(identity.corporateName || '-')}\n`;
        csv += `CNPJ;${sanitize(identity.cnpj || '-')}\n`;
        csv += `Regime;${sanitize(identity.regimeLabel)}\n`;
        csv += `Responsável Legal pelo CNPJ (Nome);${sanitize(identity.legalRepresentative.name)}\n`;
        csv += `Responsável Legal pelo CNPJ (CPF);${sanitize(identity.legalRepresentative.cpf || '-')}\n`;
        csv += `Responsável Legal pelo CNPJ (RG);${sanitize(identity.legalRepresentative.rg || '-')}\n`;
        csv += `Nível;${sanitize(profile.nivel)}\n`;
        csv += `Grau;${sanitize(profile.grau)}\n\n`;
      } else {
        csv += `"1. IDENTIFICAÇÃO E DADOS PESSOAIS"\n`;
        csv += `Campo;Valor\n`;
        csv += `Nome Completo;${sanitize(profile.name)}\n`;
        csv += `CPF;${sanitize(profile.document_id)}\n`;
        csv += `RG;${sanitize(profile.document_rg)}\n`;
        csv += `Gênero;${sanitize(profile.gender)}\n`;
        csv += `Nível;${sanitize(profile.nivel)}\n`;
        csv += `Grau;${sanitize(profile.grau)}\n\n`;
      }
    }

    if (includeContractual) {
      csv += `"2. DADOS CONTRATUAIS E EMPRESA"\n`;
      csv += `Campo;Valor\n`;
      csv += `Empresa;${sanitize(profile.company)}\n`;
      csv += `Regime Contratual;${sanitize(profile.linkType)}\n`;
      csv += `Escopo do Contrato;${sanitize(profile.job_role)}\n`;
      csv += `Setor / Departamento;${sanitize(profile.department)}\n`;
      csv += `Início Contrato;${sanitize(formatDate(profile.start_date))}\n`;
      csv += `Vencimento do Contrato;${sanitize(formatDate(profile.contract_expiry_date))}\n`;
      csv += `Status do Cadastro;${sanitize(profile.status || 'Ativo')}\n`;
      csv += `Razão Social (PJ);${sanitize(profile.corporate_name)}\n`;
      csv += `CNPJ (PJ);${sanitize(profile.pj_type)}\n`;
      csv += `Nome do Responsável;${sanitize(profile.responsible_name)}\n`;
      csv += `CPF do Responsável;${sanitize(profile.responsible_cpf)}\n\n`;

      if (isUnifiedExport && previousProfile) {
        csv += `"2.1. VÍNCULO CONTRATUAL ANTERIOR (CLT / ESTÁGIO)"\n`;
        csv += `Campo;Valor\n`;
        csv += `Regime Anterior;${sanitize(previousProfile.linkType || 'CLT')}\n`;
        csv += `Empresa Anterior;${sanitize(previousProfile.company || 'MarBR')}\n`;
        csv += `Cargo / Escopo Anterior;${sanitize(previousProfile.job_role)}\n`;
        csv += `Início Contrato Anterior;${sanitize(formatDate(previousProfile.start_date))}\n`;
        csv += `Rescisão Anterior;${sanitize(formatDate(previousProfile.resignation_date))}\n`;
        csv += `Tempo de Casa Anterior;${sanitize(formatCompanyTime(previousProfile.start_date, previousProfile.resignation_date))}\n\n`;

        csv += `"2.2. TEMPO DE CASA CONSOLIDADO"\n`;
        csv += `Campo;Valor\n`;
        csv += `Tempo no Vínculo Atual;${sanitize(formatCompanyTime(profile.start_date, profile.status === 'Inativo' ? (profile.resignation_date || profile.status_end_date) : undefined))}\n`;
        csv += `Tempo no Vínculo Anterior;${sanitize(formatCompanyTime(previousProfile.start_date, previousProfile.resignation_date))}\n`;
        csv += `TEMPO TOTAL CONSOLIDADO;${sanitize(calculateCombinedCompanyTime(previousProfile.start_date, previousProfile.resignation_date, profile.start_date, profile.status === 'Inativo' ? (profile.resignation_date || profile.status_end_date) : undefined))}\n\n`;
      }
    }

    if (includeAddressContact) {
      csv += `"3. ENDEREÇO E CONTATOS"\n`;
      csv += `Campo;Valor\n`;
      csv += `E-mail Pessoal;${sanitize(profile.email)}\n`;
      csv += `E-mail Profissional;${sanitize(profile.email_professional)}\n`;
      csv += `Telefone Pessoal;${sanitize(profile.phone)}\n`;
      csv += `Telefone Profissional;${sanitize(profile.phone_professional)}\n`;
      csv += `CEP Residencial;${sanitize(profile.zip_code)}\n`;
      csv += `Logradouro;${sanitize(profile.street)}\n`;
      csv += `Número;${sanitize(profile.number)}\n`;
      csv += `Bairro;${sanitize(profile.neighborhood)}\n`;
      csv += `Cidade;${sanitize(profile.city)}\n`;
      csv += `UF;${sanitize(profile.state)}\n\n`;
    }

    if (includeBanking) {
      csv += `"4. DADOS BANCÁRIOS E PAGAMENTO"\n`;
      csv += `Campo;Valor\n`;
      csv += `Chave PIX;${sanitize(profile.pix_key)}\n`;
      csv += `Plano de Comissão;${sanitize(profile.commission_plan)}\n\n`;
    }

    if (includeRemuneration) {
      const fixed = profile.remuneration_fixed || 0;
      const bonus = profile.remuneration_bonus || 0;
      const conn = profile.remuneration_connectivity || 0;
      const inc = profile.remuneration_incentives || 0;
      const comm = profile.remuneration_commission || 0;
      const totalCost = fixed + bonus + conn + inc + comm;

      csv += `"5. HONORÁRIOS E FICHA EXECUTIVA"\n`;
      csv += `Item;Valor (R$)\n`;
      csv += `${remLabel.bruto};${fixed.toFixed(2).replace('.', ',')}\n`;
      csv += `Bônus;${bonus.toFixed(2).replace('.', ',')}\n`;
      csv += `Comissão;${comm.toFixed(2).replace('.', ',')}\n`;
      csv += `Conectividade;${conn.toFixed(2).replace('.', ',')}\n`;
      csv += `Incentivos;${inc.toFixed(2).replace('.', ',')}\n`;
      csv += `TOTAL MENSAL ESTIMADO;${totalCost.toFixed(2).replace('.', ',')}\n\n`;
    }

    if (includeTrajectory && history.length > 0) {
      csv += `"6. TEMPO DE SERVIÇOS E HISTÓRICO DE ALTERAÇÕES"\n`;
      csv += `Data;Tipo de Evento;Valor Anterior;Novo Valor;Observações\n`;
      history.forEach(h => {
        const evType = (h.event_type === 'Cargo' || h.event_type?.toLowerCase().includes('função')) ? 'Escopo' : (h.event_type === 'Remuneração' ? 'Honorários' : h.event_type);
        const obs = (h.observations || '').replace(/\bCargo\b/g, 'Escopo').replace(/\bcargo\b/g, 'escopo').replace(/\bRemuneração\b/g, 'Honorários').replace(/\bremuneração\b/g, 'honorários');
        csv += `${sanitize(formatDate(h.change_date))};${sanitize(evType)};${sanitize(h.previous_value)};${sanitize(h.new_value)};${sanitize(obs)}\n`;
      });
      csv += `\n`;
    }

    if (includeCostsHistory && effectiveCosts.length > 0) {
      const isCsvPJ = identity.isPJ;
      const showCsvFgts = !isCsvPJ && costBasis === 'company_disbursement';
      const totalLabelCsv = isCsvPJ
        ? 'TOTAL REAL FATURADO'
        : costBasis === 'employee_received'
          ? 'TOTAL RECEBIDO COLABORADOR'
          : 'TOTAL DESEMBOLSO EMPRESA';
      const colLabelCsv = isCsvPJ
        ? 'Valor Real'
        : costBasis === 'employee_received'
          ? 'Recebido Colab.'
          : 'Desembolso Empresa';

      csv += `"7. HISTÓRICO DE CUSTOS E FATURAMENTO POR COMPETÊNCIA"\n`;
      if (costTotals) {
        csv += `"TOTALIZADORES ACUMULADOS POR COMPETÊNCIA"\n`;
        csv += `Item / Valor;Total Acumulado (R$)\n`;
        csv += `${isCsvPJ ? 'Valor Contrato' : 'Valor Contrato (Fixo)'};${costTotals.fixed.toFixed(2).replace('.', ',')}\n`;
        csv += `Bônus;${costTotals.bonus.toFixed(2).replace('.', ',')}\n`;
        csv += `Comissão;${costTotals.comissao.toFixed(2).replace('.', ',')}\n`;
        if (!isCsvPJ) {
          csv += `Horas Extras;${costTotals.horaExtra.toFixed(2).replace('.', ',')}\n`;
          csv += `Benefícios (VR/VT/Cesta/Ajuda);${costTotals.beneficios.toFixed(2).replace('.', ',')}\n`;
          if (showCsvFgts) {
            csv += `FGTS Empresa;${costTotals.fgts.toFixed(2).replace('.', ',')}\n`;
          }
          csv += `13º Salário e Férias;${(costTotals.decimo + costTotals.ferias).toFixed(2).replace('.', ',')}\n`;
          csv += `Descontos Folha;${costTotals.descontos.toFixed(2).replace('.', ',')}\n`;
        }
        csv += `${totalLabelCsv};${costTotals.realCost.toFixed(2).replace('.', ',')}\n\n`;
      }
      csv += `DETALHAMENTO POR COMPETÊNCIA\n`;
      csv += `Competência;Regime;Fonte / Origem;${isCsvPJ ? 'Valor Contrato' : 'Valor Contrato (Fixo)'};Bônus;Comissão${showCsvFgts ? ';FGTS' : ''};${colLabelCsv}\n`;
      sortedCostsCSV.forEach(c => {
        const cReal = resolveProfileCostAmount(c, costBasis, isCsvPJ);
        const origemLabel = formatCostOrigem(c.origem);
        csv += `${sanitize(c.competencia.slice(0, 7))};${sanitize(c.vinculo_tipo)};${sanitize(origemLabel)};${(c.valor_fixo || 0).toFixed(2).replace('.', ',')};${(c.valor_bonus || 0).toFixed(2).replace('.', ',')};${(c.valor_comissao || 0).toFixed(2).replace('.', ',')}${showCsvFgts ? ';' + (c.valor_fgts || 0).toFixed(2).replace('.', ',') : ''};${cReal.toFixed(2).replace('.', ',')}\n`;
      });
      csv += `\n`;
    }

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Ficha_${sanitizeFileName(employeeName)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onClose();
  };

  // GERADOR PDF VIA JANELA DE IMPRESSÃO ESTILIZADA
  const handleExportPDF = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Por favor, permita pop-ups para gerar o documento PDF.');
      return;
    }

    const sortedCosts = [...effectiveCosts].sort((a, b) => a.competencia.localeCompare(b.competencia));

    if (reportMode === 'audit') {
      const auditHtml = buildSingleProfileAuditPdfHtml({
        profile,
        sortedCosts,
        costTotals,
        includeCostsChart,
        history: effectiveHistory,
        costBasis,
        companyLogoUrl,
      });

      printWindow.document.write(auditHtml);
      printWindow.document.close();
      onClose();
      return;
    }

    const html = buildSingleProfileFullPdfHtml({
      profile,
      history: effectiveHistory,
      sortedCosts,
      costTotals,
      loanSummary:
        previousProfile && !isUnifiedExport && (profile.totalTaken !== undefined || profile.balance !== undefined)
          ? null
          : loanSummary,
      loanInstallments: effectiveLoanInstallments,
      previousProfile,
      isUnifiedExport,
      previousTenureLabel: previousProfile
        ? formatCompanyTime(previousProfile.start_date, previousProfile.resignation_date)
        : undefined,
      currentTenureLabel: formatCompanyTime(
        profile.start_date,
        profile.status === 'Inativo' ? (profile.resignation_date || profile.status_end_date) : undefined
      ),
      combinedTenureLabel: previousProfile
        ? calculateCombinedCompanyTime(
            previousProfile.start_date,
            previousProfile.resignation_date,
            profile.start_date,
            profile.status === 'Inativo' ? (profile.resignation_date || profile.status_end_date) : undefined
          )
        : undefined,
      remBrutoLabel: remLabel.bruto,
      options: {
        includePersonal,
        includeContractual,
        includeAddressContact,
        includeBanking,
        includeRemuneration,
        includeTrajectory,
        includeCostsHistory,
        includeCostsChart,
        includeLoans,
        includeLoanInstallments: includeLoans && includeLoanInstallments,
        costBasis,
      },
      companyLogoUrl,
    });

    printWindow.document.write(html);
    printWindow.document.close();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md select-none animate-in fade-in duration-200">
      <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-200">
        
        {/* Header do Modal */}
        <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-amber-500/10 via-slate-50 to-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-amber-500/15 border border-amber-500/30 rounded-2xl flex items-center justify-center text-amber-600 shadow-xs">
              {reportMode === 'audit' ? <Calculator size={20} /> : <Download size={20} />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-slate-900 tracking-tight">
                  {reportMode === 'audit' ? 'Relatório de Auditoria de Faturamento & Custos' : 'Exportar Ficha do Contratado'}
                </h2>
                {reportMode === 'audit' && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                    Auditoria
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-slate-500 mt-0.5">
                {reportMode === 'audit'
                  ? `${employeeName} • Auditoria por competência e batimento com fontes originais`
                  : `${employeeName} • Escolha quais seções deseja incluir no documento`}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
            title="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Alternador de Modo do Relatório */}
        <div className="px-6 pt-3.5 pb-2 bg-slate-50/70 border-b border-slate-100 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setReportMode('audit');
              setIncludePersonal(false);
              setIncludeContractual(false);
              setIncludeAddressContact(false);
              setIncludeBanking(false);
              setIncludeRemuneration(false);
              setIncludeTrajectory(false);
              setIncludeCostsHistory(true);
              setIncludeCostsChart(true);
            }}
            className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 ${
              reportMode === 'audit'
                ? 'bg-amber-500 text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Calculator size={15} />
            <span>Auditoria de Faturamento &amp; Custos</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setReportMode('full');
              setIncludePersonal(true);
              setIncludeContractual(true);
              setIncludeAddressContact(true);
              setIncludeBanking(true);
              setIncludeRemuneration(true);
              setIncludeTrajectory(true);
              setIncludeCostsHistory(true);
              setIncludeCostsChart(true);
            }}
            className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 ${
              reportMode === 'full'
                ? 'bg-amber-500 text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <FileText size={15} />
            <span>Ficha Cadastral Completa</span>
          </button>
        </div>

        {/* Seleção de Formato */}
        <div className="px-6 pt-4 pb-3 bg-slate-50/50 border-b border-slate-100">
          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
            Formato de Exportação
          </label>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setExportFormat('pdf')}
              className={`p-3 rounded-2xl border flex items-center justify-center gap-2.5 transition-all text-xs font-bold ${
                exportFormat === 'pdf'
                  ? 'bg-amber-500 border-amber-500 text-white shadow-sm'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Printer size={16} />
              Documento PDF (Formatado)
            </button>
            <button
              onClick={() => setExportFormat('csv')}
              className={`p-3 rounded-2xl border flex items-center justify-center gap-2.5 transition-all text-xs font-bold ${
                exportFormat === 'csv'
                  ? 'bg-amber-500 border-amber-500 text-white shadow-sm'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <FileSpreadsheet size={16} />
              Planilha Excel / CSV
            </button>
          </div>
        </div>

        {/* Conteúdo Central */}
        <div className="flex-1 p-6 overflow-y-auto space-y-4">
          
          {/* BANNER DO MODO AUDITORIA */}
          {reportMode === 'audit' && (
            <div className="p-4 bg-amber-50/80 border border-amber-300 rounded-2xl shadow-xs space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-xl bg-amber-100 text-amber-700 mt-0.5">
                  <ShieldCheck size={16} />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                    Relatório de Auditoria por Competência Ativo
                  </h4>
                  <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                    Exporta a conciliação completa de todas as competências lançadas ({effectiveCosts.length}), permitindo auditar o valor previsto em contrato contra o custo real desembolsado e rastrear cada lançamento com sua fonte original (Planilha Dianna, Lançamento Manual, Folha CLT, Holerites OCR).
                  </p>
                </div>
              </div>

              {/* Sugestão de Auditoria em Lote se disponível */}
              {onOpenBatchAudit && (
                <div className="p-3 bg-white border border-amber-200 rounded-xl flex items-center justify-between gap-3">
                  <div className="text-[11px] text-slate-700">
                    <span className="font-bold text-slate-900 block">Precisa auditar múltiplos colaboradores?</span>
                    Gere o relatório consolidado para toda a equipe ou por empresa/setor.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenBatchAudit();
                    }}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 shrink-0 transition-all cursor-pointer"
                  >
                    <Users size={14} className="text-amber-400" />
                    Auditoria em Lote
                  </button>
                </div>
              )}
            </div>
          )}

          {!identity.isPJ && (reportMode === 'audit' || includeCostsHistory) && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                  Base de Cálculo dos Custos (CLT / Estágio)
                </span>
                <span className="text-[10px] font-semibold text-slate-500">
                  Meses zerados pré-admissão são removidos
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setCostBasis('company_disbursement')}
                  className={`text-left p-2.5 min-h-[44px] rounded-xl border transition-all cursor-pointer ${
                    costBasis === 'company_disbursement'
                      ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/20'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="font-black text-slate-900">Total de Desembolso da Empresa</div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    Todos os custos (Proventos + FGTS + Retidos + Benefícios)
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setCostBasis('employee_received')}
                  className={`text-left p-2.5 min-h-[44px] rounded-xl border transition-all cursor-pointer ${
                    costBasis === 'employee_received'
                      ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-500/20'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="font-black text-slate-900">Somente Recebido pelo Colaborador</div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    Líquido + Adiantamento + Benefícios (sem INSS/IRRF/FGTS)
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* BANNER INTERATIVO DE UNIFICAÇÃO DE VÍNCULOS (CLT + PJ) */}
          {previousProfile && (
            <div className="p-4 bg-gradient-to-r from-emerald-50 via-teal-50/40 to-slate-50 border border-emerald-300 rounded-2xl shadow-xs">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700 mt-0.5">
                    <LinkIcon size={16} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-800">
                        Unificar com Vínculo Anterior ({previousProfile.linkType || 'CLT'})
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-black bg-emerald-200/80 text-emerald-900">
                        {previousProfile.name}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                      {isUnifiedExport
                        ? '✦ Ficha Unificada: consolida tempo total de casa, histórico e custos acumulados nos dois regimes (CLT + PJ).'
                        : '📄 Ficha Isolada: exporta estritamente os dados contratuais e custos da vigência atual (' + (profile.linkType || 'PJ') + ').'}
                    </p>
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={isUnifiedExport}
                    onChange={e => setIsUnifiedExport(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                </label>
              </div>
            </div>
          )}

          {!identity.isPJ && (reportMode === 'audit' || includeCostsHistory) && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                  Base de Cálculo dos Custos (CLT / Estágio)
                </span>
                <span className="text-[10px] font-semibold text-slate-500">
                  Meses zerados pré-admissão são removidos
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setCostBasis('company_disbursement')}
                  className={`text-left p-2.5 min-h-[44px] rounded-xl border transition-all cursor-pointer ${
                    costBasis === 'company_disbursement'
                      ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/20'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="font-black text-slate-900">Total de Desembolso da Empresa</div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    Todos os custos (Proventos + FGTS + Retidos + Benefícios)
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setCostBasis('employee_received')}
                  className={`text-left p-2.5 min-h-[44px] rounded-xl border transition-all cursor-pointer ${
                    costBasis === 'employee_received'
                      ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-500/20'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="font-black text-slate-900">Somente Recebido pelo Colaborador</div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    Líquido + Adiantamento + Benefícios (sem INSS/IRRF/FGTS)
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* Seletor de Seções (apenas no modo completo ou simplificado no modo auditoria) */}
          {reportMode === 'full' ? (
            <>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center justify-between">
                <span>Selecione as Seções da Ficha para Incluir</span>
                <span className="text-[10px] text-slate-400 font-normal">Marque/desmarque o que deseja exportar</span>
              </label>

              <div className="grid grid-cols-1 gap-2.5">
                
                {/* 1. Identificação & Dados Pessoais */}
                <div
                  onClick={() => setIncludePersonal(!includePersonal)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center gap-3 ${
                    includePersonal ? 'bg-amber-50/50 border-amber-300' : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className={includePersonal ? 'text-amber-600' : 'text-slate-400'}>
                    {includePersonal ? <CheckSquare size={18} /> : <Square size={18} />}
                  </div>
                  <div className="flex items-center gap-2">
                    <User size={15} className="text-amber-600" />
                    <span className="text-xs font-bold text-slate-800">
                      {identity.isPJ ? '1. Identificação da Empresa (CNPJ) e Responsável Legal' : '1. Identificação e Dados Pessoais'}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400 ml-auto font-medium">
                    {identity.isPJ ? 'Razão Social, CNPJ, Regime e Responsável Legal (CPF/RG)' : 'CPF, RG, Gênero, Nível, Grau'}
                  </span>
                </div>

                {/* 2. Dados Contratuais e Empresa */}
                <div
                  onClick={() => setIncludeContractual(!includeContractual)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center gap-3 ${
                    includeContractual ? 'bg-amber-50/50 border-amber-300' : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className={includeContractual ? 'text-amber-600' : 'text-slate-400'}>
                    {includeContractual ? <CheckSquare size={18} /> : <Square size={18} />}
                  </div>
                  <div className="flex items-center gap-2">
                    <Building2 size={15} className="text-amber-600" />
                    <span className="text-xs font-bold text-slate-800">2. Dados Contratuais e Empresa</span>
                  </div>
                  <span className="text-[10px] text-slate-400 ml-auto font-medium">Escopo, Setor, Empresa, Regime, Início Contrato</span>
                </div>

                {/* 3. Endereço e Contatos */}
                <div
                  onClick={() => setIncludeAddressContact(!includeAddressContact)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center gap-3 ${
                    includeAddressContact ? 'bg-amber-50/50 border-amber-300' : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className={includeAddressContact ? 'text-amber-600' : 'text-slate-400'}>
                    {includeAddressContact ? <CheckSquare size={18} /> : <Square size={18} />}
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin size={15} className="text-amber-600" />
                    <span className="text-xs font-bold text-slate-800">3. Endereço e Contatos</span>
                  </div>
                  <span className="text-[10px] text-slate-400 ml-auto font-medium">CEP, Logradouro, Telefones, E-mails</span>
                </div>

                {/* 4. Dados Bancários */}
                <div
                  onClick={() => setIncludeBanking(!includeBanking)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center gap-3 ${
                    includeBanking ? 'bg-amber-50/50 border-amber-300' : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className={includeBanking ? 'text-amber-600' : 'text-slate-400'}>
                    {includeBanking ? <CheckSquare size={18} /> : <Square size={18} />}
                  </div>
                  <div className="flex items-center gap-2">
                    <CreditCard size={15} className="text-amber-600" />
                    <span className="text-xs font-bold text-slate-800">4. Dados Bancários e Pagamento</span>
                  </div>
                  <span className="text-[10px] text-slate-400 ml-auto font-medium">Chave PIX, Plano de Comissão</span>
                </div>

                {/* 5. Remuneração e Ficha Executiva */}
                <div
                  onClick={() => setIncludeRemuneration(!includeRemuneration)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center gap-3 ${
                    includeRemuneration ? 'bg-amber-50/50 border-amber-300' : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className={includeRemuneration ? 'text-amber-600' : 'text-slate-400'}>
                    {includeRemuneration ? <CheckSquare size={18} /> : <Square size={18} />}
                  </div>
                  <div className="flex items-center gap-2">
                    <DollarSign size={15} className="text-amber-600" />
                    <span className="text-xs font-bold text-slate-800">5. Honorários e Ficha Executiva</span>
                  </div>
                  <span className="text-[10px] text-slate-400 ml-auto font-medium">Fixo, Bônus, Comissão, Conectividade, Custo Total</span>
                </div>

                {/* 6. Trajetória e Histórico */}
                <div
                  onClick={() => setIncludeTrajectory(!includeTrajectory)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-start gap-3 ${
                    includeTrajectory ? 'bg-amber-50/50 border-amber-300' : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="mt-0.5" style={{ color: includeTrajectory ? '#d97706' : '#94a3b8' }}>
                    {includeTrajectory ? <CheckSquare size={18} /> : <Square size={18} />}
                  </div>
                  <div className="flex items-center gap-2">
                    <History size={15} className="text-amber-600" />
                    <span className="text-xs font-bold text-slate-800">6. Tempo de Serviços e Histórico de Alterações</span>
                  </div>
                  <span className="text-[10px] text-slate-400 ml-auto font-medium">{history.length} registro(s)</span>
                </div>

                {/* 7. Histórico de Custos por Competência */}
                <div
                  onClick={() => setIncludeCostsHistory(!includeCostsHistory)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center gap-3 ${
                    includeCostsHistory ? 'bg-amber-50/50 border-amber-300' : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className={includeCostsHistory ? 'text-amber-600' : 'text-slate-400'}>
                    {includeCostsHistory ? <CheckSquare size={18} /> : <Square size={18} />}
                  </div>
                  <div className="flex items-center gap-2">
                    <Calculator size={15} className="text-amber-600" />
                    <span className="text-xs font-bold text-slate-800">7. Histórico de Custos por Competência</span>
                  </div>
                  <span className="text-[10px] text-slate-400 ml-auto font-medium">{effectiveCosts.length} competência(s)</span>
                </div>

                {/* 8. Gráfico de Custos por Competência */}
                <div
                  onClick={() => setIncludeCostsChart(!includeCostsChart)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center gap-3 ${
                    includeCostsChart ? 'bg-emerald-50/50 border-emerald-300' : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className={includeCostsChart ? 'text-emerald-600' : 'text-slate-400'}>
                    {includeCostsChart ? <CheckSquare size={18} /> : <Square size={18} />}
                  </div>
                  <div className="flex items-center gap-2">
                    <Calculator size={15} className="text-emerald-600" />
                    <span className="text-xs font-bold text-slate-800">8. Gráfico de Custos por Competência (com Rótulos R$)</span>
                  </div>
                  <span className="text-[10px] text-slate-400 ml-auto font-medium">Gráfico de barras em PDF</span>
                </div>

                {/* 9. Resumo de Empréstimos Corporativos */}
                <div
                  onClick={() => setIncludeLoans(!includeLoans)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center gap-3 ${
                    includeLoans ? 'bg-amber-50/50 border-amber-300' : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className={includeLoans ? 'text-amber-600' : 'text-slate-400'}>
                    {includeLoans ? <CheckSquare size={18} /> : <Square size={18} />}
                  </div>
                  <div className="flex items-center gap-2">
                    <DollarSign size={15} className="text-amber-600" />
                    <span className="text-xs font-bold text-slate-800">9. Resumo de Empréstimos Corporativos</span>
                  </div>
                  <span className="text-[10px] text-slate-500 ml-auto font-bold">
                    {previewEffectiveLoan
                      ? previewEffectiveLoan.balance > 0
                        ? `Saldo: ${formatCurrency(previewEffectiveLoan.balance)}`
                        : 'Quitado'
                      : 'Sem empréstimo'}
                  </span>
                </div>

                {includeLoans && (
                  <div
                    onClick={() => setIncludeLoanInstallments(!includeLoanInstallments)}
                    className={`ml-4 p-3 min-h-[44px] rounded-2xl border cursor-pointer transition-all flex flex-wrap items-center gap-2.5 ${
                      includeLoanInstallments
                        ? 'bg-amber-50/70 border-amber-300'
                        : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className={includeLoanInstallments ? 'text-amber-600' : 'text-slate-400'}>
                      {includeLoanInstallments ? <CheckSquare size={16} /> : <Square size={16} />}
                    </div>
                    <div className="flex items-center gap-2">
                      <Calculator size={14} className="text-amber-600" />
                      <span className="text-[11px] font-bold text-slate-800">
                        Detalhar extrato de parcelas (pagas e pendentes com vencimentos)
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 ml-auto font-bold">
                      {installmentsSummary.totalCount > 0
                        ? `${installmentsSummary.paidCount} pagas • ${installmentsSummary.pendingCount} pendentes${
                            installmentsSummary.overdueCount > 0 ? ` (${installmentsSummary.overdueCount} atraso)` : ''
                          }`
                        : 'Sem parcelas cadastradas'}
                    </span>
                  </div>
                )}

              </div>
            </>
          ) : (
            /* Modo Auditoria: Seções Específicas de Auditoria */
            <div className="space-y-3">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                Módulos de Auditoria Selecionados
              </label>
              
              <div
                onClick={() => setIncludeCostsHistory(!includeCostsHistory)}
                className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center gap-3 ${
                  includeCostsHistory ? 'bg-amber-50/70 border-amber-300' : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className={includeCostsHistory ? 'text-amber-600' : 'text-slate-400'}>
                  {includeCostsHistory ? <CheckSquare size={18} /> : <Square size={18} />}
                </div>
                <div className="flex items-center gap-2">
                  <Calculator size={15} className="text-amber-600" />
                  <span className="text-xs font-bold text-slate-800">
                    Histórico de Faturamento e Custos por Competência com Fontes
                  </span>
                </div>
                <span className="text-[10px] text-amber-700 font-bold ml-auto">{effectiveCosts.length} competência(s)</span>
              </div>

              <div
                onClick={() => setIncludeCostsChart(!includeCostsChart)}
                className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center gap-3 ${
                  includeCostsChart ? 'bg-emerald-50/70 border-emerald-300' : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className={includeCostsChart ? 'text-emerald-600' : 'text-slate-400'}>
                  {includeCostsChart ? <CheckSquare size={18} /> : <Square size={18} />}
                </div>
                <div className="flex items-center gap-2">
                  <Calculator size={15} className="text-emerald-600" />
                  <span className="text-xs font-bold text-slate-800">
                    Gráfico SVG de Evolução das Competências (Inclusão no PDF)
                  </span>
                </div>
                <span className="text-[10px] text-emerald-700 font-bold ml-auto">Orientação Vertical R$</span>
              </div>
            </div>
          )}

          {!identity.isPJ && (reportMode === 'audit' || includeCostsHistory) && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                  Base de Cálculo dos Custos (CLT / Estágio)
                </span>
                <span className="text-[10px] font-semibold text-slate-500">
                  Meses zerados pré-admissão são removidos
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setCostBasis('company_disbursement')}
                  className={`text-left p-2.5 min-h-[44px] rounded-xl border transition-all cursor-pointer ${
                    costBasis === 'company_disbursement'
                      ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/20'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="font-black text-slate-900">Total de Desembolso da Empresa</div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    Todos os custos (Proventos + FGTS + Retidos + Benefícios)
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setCostBasis('employee_received')}
                  className={`text-left p-2.5 min-h-[44px] rounded-xl border transition-all cursor-pointer ${
                    costBasis === 'employee_received'
                      ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-500/20'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="font-black text-slate-900">Somente Recebido pelo Colaborador</div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    Líquido + Adiantamento + Benefícios (sem INSS/IRRF/FGTS)
                  </div>
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Footer do Modal */}
        <div className="p-4 sm:p-6 border-t border-slate-100 bg-slate-50/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <HelpCircle size={14} className="text-amber-600 shrink-0" />
            <span>
              {reportMode === 'audit'
                ? 'Relatório com colunas de auditoria (fonte, previsto, realizado, divergência e status).'
                : 'Apenas os itens marcados constarão no arquivo exportado.'}
            </span>
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200/60 rounded-xl transition-all cursor-pointer"
            >
              Cancelar
            </button>
            <button
              onClick={exportFormat === 'pdf' ? handleExportPDF : handleExportCSV}
              className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-2 px-6 py-2.5 text-xs font-black text-amber-950 bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-500 rounded-xl shadow-md transition-all cursor-pointer active:scale-95"
            >
              <Download size={15} />
              <span>
                Exportar {exportFormat === 'pdf' ? (reportMode === 'audit' ? 'PDF de Auditoria' : 'PDF Executivo') : (reportMode === 'audit' ? 'Planilha de Auditoria (CSV)' : 'Planilha CSV')}
              </span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}

