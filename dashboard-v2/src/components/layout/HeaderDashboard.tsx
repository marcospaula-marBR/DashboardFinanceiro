"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { PlusCircle, FileText, Users, Home, CheckCircle2, FlaskConical, UserPlus, FileSignature, Trash2, Download } from "lucide-react";
import { LoansService, fetchEmployees } from '@/services/loans.service';
import { useDataMode } from "@/contexts/DataModeContext";
import { PDFService } from '@/services/pdf.service';
import { VersionBadge } from "@/components/layout/VersionBadge";
import { TestEmployeeService } from "@/services/test-employee.service";
import { ReportExportService } from "@/services/report-export.service";
import { FilterValues } from "@/components/loans/FilterBar";
import { ExportModal, ExportOptions } from "@/components/loans/ExportModal";

interface HeaderDashboardProps {
  activeFilters?: FilterValues;
  isTestMode?: boolean;
  onCreateEmployee?: () => void;
  onOpenNewLoan?: () => void; // NOVO: handler para o modal centralizado
}

export function HeaderDashboard({ activeFilters, isTestMode, onCreateEmployee, onOpenNewLoan }: HeaderDashboardProps) {
  const router = useRouter();
  const { dataMode, setDataMode } = useDataMode();
  const [hasTestEmployee, setHasTestEmployee] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [hasSuccess, setHasSuccess] = useState(false);
  
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportDefaultFormat, setExportDefaultFormat] = useState<'csv' | 'pdf'>('pdf');

  const handleGoHome = () => {
    router.push("/");
  };

  useEffect(() => {
    checkTestEmployee();
  }, []);

  const checkTestEmployee = async () => {
    const exists = await TestEmployeeService.hasTestEmployee();
    setHasTestEmployee(exists);
  };

  const handleCreateTestEmployee = async () => {
    setIsLoading(true);
    setMessage(null);
    try {
      const id = await TestEmployeeService.createTestEmployee();
      if (id) {
        setMessage('Colaborador teste criado!');
        setHasTestEmployee(true);
        window.location.reload();
      }
    } catch (error) {
      setMessage('Erro ao criar: ' + (error as Error).message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRemoveTestData = async () => {
    if (!confirm('Tem certeza que deseja remover todos os dados de teste?')) return;
    
    setIsLoading(true);
    setMessage(null);
    try {
      const result = await TestEmployeeService.removeTestData();
      setMessage(result);
      setHasTestEmployee(false);
      window.location.reload();
    } catch (error) {
      setMessage('Erro ao remover: ' + (error as Error).message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenExportModal = (format: 'csv' | 'pdf') => {
    setExportDefaultFormat(format);
    setIsExportModalOpen(true);
  };

  const handleExportSubmit = async (options: ExportOptions) => {
    setIsLoading(true);
    setMessage(null);
    try {
      if (options.format === 'csv') {
        await ReportExportService.exportFullReport(activeFilters, isTestMode, options);
        setMessage('Relatório CSV exportado!');
      } else {
        await ReportExportService.exportFullReportPDF(activeFilters, isTestMode, options);
        setMessage('Relatório PDF exportado!');
      }
      setTimeout(() => setMessage(null), 3000);
    } catch (error) {
      setMessage('Erro ao exportar: ' + (error as Error).message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGenerateTermForLoan = async (loanData: any) => {
    try {
      setIsLoading(true);
      // O segundo parâmetro é o objeto emp (opcional aqui pois o serviço busca no banco)
      await PDFService.generateDebtTermPDF(loanData, {}, isTestMode);
      setMessage('Termo gerado com sucesso!');
    } catch (err) {
      console.error(err);
      alert("Erro ao montar PDF. Verifique o console.");
    }
  };

  return (
    <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
      {/* Logo Section */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-3">
          {/* Logo MarBR */}
          <div className="flex flex-col">
            <div className="flex items-center gap-3">
              <Image
                src="/Logos/Mar-Brasil-sem-fundo-preto.png"
                alt="Mar Brasil"
                width={140}
                height={48}
                className="object-contain h-12 w-auto"
                priority
              />
              <VersionBadge className="text-[10px] font-mono bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded self-start mt-1" />
            </div>
            <span className="text-xs font-medium text-slate-500 ml-0.5">Serviços e Locações</span>
          </div>
        </div>

        {/* Title */}
        <div className="hidden md:block ml-4 pl-4 border-l border-slate-200">
          <h1 className="text-xl font-bold text-slate-800 leading-tight">
            People
          </h1>
          <p className="text-xs text-slate-500">
            Gestão Integrada de Pessoal e Empréstimos
          </p>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap gap-2">
        <button 
          onClick={() => handleOpenExportModal('csv')}
          disabled={isLoading}
          className="flex items-center gap-2 bg-blue-50 hover:bg-blue-100 text-blue-700 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all border border-blue-200 disabled:opacity-50"
          title="Exportar relatório completo para CSV"
        >
          <Download size={18} />
          <span>CSV</span>
        </button>

        <button 
          onClick={() => handleOpenExportModal('pdf')}
          disabled={isLoading}
          className="flex items-center gap-2 bg-red-50 hover:bg-red-100 text-red-700 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all border border-red-200 disabled:opacity-50"
          title="Exportar relatório completo para PDF (Paisagem)"
        >
          <FileText size={18} />
          <span>PDF</span>
        </button>

        {onCreateEmployee && (
          <button 
            onClick={onCreateEmployee}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg text-sm font-semibold transition-all shadow-sm"
            title="Registrar novos contratos/prestadores no módulo People"
          >
            <FileSignature size={18} />
            <span>Registrar Contratos</span>
          </button>
        )}

        <button 
          onClick={onOpenNewLoan}
          className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-lg text-sm font-semibold transition-all shadow-sm"
        >
          <PlusCircle size={18} />
          <span>Novo Empréstimo</span>
        </button>

        <button
          onClick={handleGoHome}
          className="flex items-center gap-2 bg-slate-700 hover:bg-slate-800 text-white px-4 py-2.5 rounded-lg text-sm font-semibold transition-all shadow-sm"
          title="Voltar à página inicial do sistema"
        >
          <Home size={18} />
          <span>Voltar ao Início</span>
        </button>

        {/* Data Mode Selector */}
        <div className="flex items-center gap-2 pl-4 border-l border-slate-200">
          <span className="text-xs text-slate-500 font-medium hidden lg:block">Dados:</span>
          <select
            value={dataMode}
            onChange={(e) => setDataMode(e.target.value as "production" | "test")}
            className={`text-xs font-bold px-3 py-2 rounded-lg border-2 outline-none transition-all cursor-pointer ${
              isTestMode
                ? "bg-amber-100 border-amber-300 text-amber-700 hover:bg-amber-200"
                : "bg-emerald-100 border-emerald-300 text-emerald-700 hover:bg-emerald-200"
            }`}
          >
            <option value="production">Produção</option>
            <option value="test">Teste</option>
          </select>
          {isTestMode ? (
            <FlaskConical size={16} className="text-amber-500" />
          ) : (
            <CheckCircle2 size={16} className="text-emerald-500" />
          )}
        </div>

        {/* Test Employee Management */}
        <div className="flex items-center gap-2 pl-4 border-l border-slate-200">
          {!hasTestEmployee ? (
            <button
              onClick={handleCreateTestEmployee}
              disabled={isLoading}
              className="flex items-center gap-1.5 bg-purple-100 hover:bg-purple-200 text-purple-700 px-3 py-2 rounded-lg text-xs font-semibold transition-all border border-purple-200 disabled:opacity-50"
              title="Criar colaborador fictício para testes"
            >
              <UserPlus size={14} />
              <span>Criar Teste</span>
            </button>
          ) : (
            <button
              onClick={handleRemoveTestData}
              disabled={isLoading}
              className="flex items-center gap-1.5 bg-red-100 hover:bg-red-200 text-red-700 px-3 py-2 rounded-lg text-xs font-semibold transition-all border border-red-200 disabled:opacity-50"
              title="Remover colaborador e dados de teste"
            >
              <Trash2 size={14} />
              <span>Remover Teste</span>
            </button>
          )}
        </div>

        {/* Message Toast */}
        {message && (
          <div className={`fixed top-4 right-4 px-4 py-2 rounded-lg shadow-lg text-sm font-medium z-50 ${
            message.includes('Erro') ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'
          }`}>
            {message}
          </div>
        )}
      </div>

      <ExportModal 
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        onExport={handleExportSubmit}
        defaultFormat={exportDefaultFormat}
      />
    </header>
  );
}
