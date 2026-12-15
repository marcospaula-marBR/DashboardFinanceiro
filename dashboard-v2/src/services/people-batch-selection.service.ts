import type { Employee } from '@/types/loans';
import { normalizeSearchText } from '@/lib/text-search';
import { resolveProfilePdfIdentity } from '@/services/people-profile-pdf.service';

export type BatchSourceMode = 'cockpit_filtered' | 'all_scope';
export type BatchStatusFilter = 'active' | 'all' | 'inactive' | 'ferias';
export type BatchDateFilterType = 'admission' | 'resignation' | 'cycle';

export interface BatchFilterCriteria {
  sourceMode: BatchSourceMode;
  status: BatchStatusFilter;
  companies: string[];
  departments: string[];
  linkTypes: string[];
  camadas: string[];
  niveis: string[];
  isPeriodFilterActive: boolean;
  dateFilterType: BatchDateFilterType;
  periodStartDate: string;
  periodEndDate: string;
  searchQuery: string;
}

export interface CockpitActiveFiltersSnapshot {
  filterSearch?: string;
  filterEmpresa?: string[];
  filterStatus?: string[];
  filterVinculo?: string[];
  filterSetor?: string[];
  filterCamada?: string[];
  filterNivel?: string[];
  filterGrau?: string[];
  filterTerceirizado?: string[];
  filterLocalPrestacao?: string[];
  filterRegimeTributario?: string[];
  showInativos?: boolean;
  filterInsight?: string | null;
}

function isSystemSentinelEmployee(e: Partial<Employee>): boolean {
  const nameUpper = String(e.name || '').toUpperCase();
  const corpUpper = String(e.corporate_name || '').toUpperCase();
  return (
    nameUpper.includes('SYSTEM_GLOBAL') ||
    corpUpper.includes('SYSTEM_GLOBAL') ||
    e.id === '__SYSTEM_GLOBAL_CONFIG__'
  );
}

export function getBatchEmployeeCamada(e: Partial<Employee>): string {
  const meta = (e.metadata as Record<string, unknown> | undefined) || {};
  const c = String(e.camada || meta.camada || '').trim();
  if (c) {
    const cLower = c.toLowerCase();
    if (cLower.includes('estrat')) return 'Estratégico';
    if (cLower.includes('tát') || cLower.includes('tat')) return 'Tático';
    if (cLower.includes('oper')) return 'Operacional';
  }
  const n = String(e.nivel || meta.nivel || '').trim();
  if (n) {
    const nLower = n.toLowerCase();
    if (nLower.includes('estrat')) return 'Estratégico';
    if (nLower.includes('tát') || nLower.includes('tat')) return 'Tático';
    if (nLower.includes('oper')) return 'Operacional';
  }
  const role = String(e.job_role || '').toLowerCase();
  if (role.includes('gestor') || role.includes('diretor') || role.includes('especialista')) {
    return 'Estratégico';
  }
  if (
    role.includes('analista') ||
    role.includes('supervisor') ||
    role.includes('consultor') ||
    role.includes('bpo')
  ) {
    return 'Tático';
  }
  return 'Operacional';
}

export function getBatchEmployeeNivel(e: Partial<Employee>): string {
  const meta = (e.metadata as Record<string, unknown> | undefined) || {};
  const nVal =
    e.nivel_enquadramento ||
    (['I', 'II', 'III'].includes(e.nivel || '') ? e.nivel : '') ||
    meta.nivel_enquadramento ||
    (['I', 'II', 'III'].includes(String(meta.grau || '')) ? String(meta.grau) : '');
  if (nVal && ['I', 'II', 'III'].includes(String(nVal).trim())) {
    return String(nVal).trim();
  }
  const grau = String(e.grau || meta.grau || '').toLowerCase();
  if (grau.includes('avan') || grau === '1') return 'I';
  if (grau.includes('inter') || grau === '2') return 'II';
  if (grau.includes('inic') || grau === '3') return 'III';
  return '-';
}

function isEmployeeActiveStatus(e: Partial<Employee>): boolean {
  const st = String(e.status || '').trim().toLowerCase();
  const activeFlag = (e as Record<string, unknown>).active;
  return st !== 'inativo' && st !== 'desligado' && st !== 'demitido' && activeFlag !== false;
}

function matchesSearchQuery(e: Partial<Employee>, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const identity = resolveProfilePdfIdentity(e);
  const haystack = normalizeSearchText(
    [
      e.name,
      e.corporate_name,
      identity.headerTitle,
      e.document_id,
      e.pj_type,
      e.responsible_name,
      e.job_role,
      e.company,
      e.department,
      e.service_location,
      e.linkType,
    ]
      .filter(Boolean)
      .join(' ')
  );
  return haystack.includes(normalizedQuery);
}

/**
 * Filtra colaboradores para emissão em lote respeitando a origem (Cockpit ou Filtros Avançados)
 * e ordena alfabeticamente pela identidade de exibição (Razão Social para PJ; Nome para CLT).
 */
export function filterBatchCriteriaEmployees(params: {
  allEmployees: Employee[];
  cockpitFilteredEmployees?: Employee[];
  criteria: BatchFilterCriteria;
}): Employee[] {
  const { allEmployees = [], cockpitFilteredEmployees, criteria } = params;

  const baseList =
    criteria.sourceMode === 'cockpit_filtered' && Array.isArray(cockpitFilteredEmployees)
      ? cockpitFilteredEmployees
      : allEmployees;

  let list = (Array.isArray(baseList) ? baseList : []).filter(
    (e) => Boolean(e) && !isSystemSentinelEmployee(e)
  );

  if (criteria.sourceMode === 'all_scope') {
    if (criteria.status === 'active') {
      list = list.filter((e) => isEmployeeActiveStatus(e));
    } else if (criteria.status === 'inactive') {
      list = list.filter((e) => !isEmployeeActiveStatus(e));
    } else if (criteria.status === 'ferias') {
      list = list.filter((e) => {
        const st = String(e.status || '').trim().toLowerCase();
        return st === 'férias' || st === 'ferias' || st === 'afastado';
      });
    }

    if (criteria.companies.length > 0) {
      list = list.filter((e) => criteria.companies.includes(e.company || ''));
    }

    if (criteria.departments.length > 0) {
      list = list.filter((e) => criteria.departments.includes(e.department || ''));
    }

    if (criteria.linkTypes.length > 0) {
      list = list.filter((e) => criteria.linkTypes.includes(e.linkType || ''));
    }

    if (criteria.camadas.length > 0) {
      list = list.filter((e) => criteria.camadas.includes(getBatchEmployeeCamada(e)));
    }

    if (criteria.niveis.length > 0) {
      list = list.filter((e) => {
        const n = getBatchEmployeeNivel(e);
        const c = getBatchEmployeeCamada(e);
        return criteria.niveis.includes(n) || criteria.niveis.includes(c);
      });
    }

    if (criteria.isPeriodFilterActive) {
      if (criteria.dateFilterType === 'admission') {
        if (criteria.periodStartDate) {
          list = list.filter((e) => Boolean(e.start_date && e.start_date >= criteria.periodStartDate));
        }
        if (criteria.periodEndDate) {
          list = list.filter((e) => Boolean(e.start_date && e.start_date <= criteria.periodEndDate));
        }
      } else if (criteria.dateFilterType === 'resignation') {
        if (criteria.periodStartDate) {
          list = list.filter((e) => {
            const resDate = e.resignation_date || (e as unknown as Record<string, string | undefined>).real_resignation_date;
            return Boolean(resDate && resDate >= criteria.periodStartDate);
          });
        }
        if (criteria.periodEndDate) {
          list = list.filter((e) => {
            const resDate = e.resignation_date || (e as unknown as Record<string, string | undefined>).real_resignation_date;
            return Boolean(resDate && resDate <= criteria.periodEndDate);
          });
        }
      } else if (criteria.dateFilterType === 'cycle') {
        if (criteria.periodStartDate) {
          list = list.filter((e) => !e.start_date || e.start_date <= criteria.periodStartDate);
        }
        if (criteria.periodEndDate) {
          list = list.filter((e) => {
            const resDate = e.resignation_date || (e as unknown as Record<string, string | undefined>).real_resignation_date;
            return !resDate || resDate >= criteria.periodEndDate;
          });
        }
        list = list.filter((e) => isEmployeeActiveStatus(e));
      }
    }
  }

  const normalizedQuery = normalizeSearchText(criteria.searchQuery);
  if (normalizedQuery) {
    list = list.filter((e) => matchesSearchQuery(e, normalizedQuery));
  }

  return [...list].sort((a, b) =>
    resolveProfilePdfIdentity(a).headerTitle.localeCompare(
      resolveProfilePdfIdentity(b).headerTitle,
      'pt-BR',
      { sensitivity: 'base' }
    )
  );
}

/**
 * Resolve os colaboradores efetivamente marcados dentro do recorte filtrado.
 * Quando selectedIds é null, retorna todo o recorte filtrado.
 */
export function resolveSelectedBatchEmployees(
  criteriaEmployees: Employee[],
  selectedIds: string[] | null
): Employee[] {
  const safeList = Array.isArray(criteriaEmployees) ? criteriaEmployees : [];
  if (selectedIds === null) return safeList;
  const idSet = new Set(selectedIds);
  return safeList.filter((e) => idSet.has(e.id));
}

export function selectAllVisibleIds(
  currentSelected: string[],
  visibleEmployees: Array<Pick<Employee, 'id'>>
): string[] {
  const next = new Set(currentSelected || []);
  for (const emp of visibleEmployees || []) {
    if (emp?.id) next.add(emp.id);
  }
  return Array.from(next);
}

export function deselectAllVisibleIds(
  currentSelected: string[],
  visibleEmployees: Array<Pick<Employee, 'id'>>
): string[] {
  const visibleSet = new Set((visibleEmployees || []).map((e) => e.id));
  return (currentSelected || []).filter((id) => !visibleSet.has(id));
}

export function invertVisibleSelectionIds(
  currentSelected: string[],
  visibleEmployees: Array<Pick<Employee, 'id'>>
): string[] {
  const next = new Set(currentSelected || []);
  for (const emp of visibleEmployees || []) {
    if (!emp?.id) continue;
    if (next.has(emp.id)) next.delete(emp.id);
    else next.add(emp.id);
  }
  return Array.from(next);
}

export function buildCockpitFilterSummary(filters?: CockpitActiveFiltersSnapshot | null): string[] {
  if (!filters) return [];
  const pills: string[] = [];

  if (filters.filterSearch?.trim()) {
    pills.push(`Busca: "${filters.filterSearch.trim()}"`);
  }
  if (filters.filterEmpresa && filters.filterEmpresa.length > 0) {
    pills.push(`Empresa: ${filters.filterEmpresa.join(', ')}`);
  }
  if (filters.filterStatus && filters.filterStatus.length > 0) {
    pills.push(`Status: ${filters.filterStatus.join(', ')}`);
  }
  if (filters.filterVinculo && filters.filterVinculo.length > 0) {
    pills.push(`Vínculo: ${filters.filterVinculo.join(', ')}`);
  }
  if (filters.filterSetor && filters.filterSetor.length > 0) {
    pills.push(`Setor: ${filters.filterSetor.join(', ')}`);
  }
  if (filters.filterCamada && filters.filterCamada.length > 0) {
    pills.push(`Camada: ${filters.filterCamada.join(', ')}`);
  }
  if (filters.filterNivel && filters.filterNivel.length > 0) {
    pills.push(`Nível: ${filters.filterNivel.join(', ')}`);
  }
  if (filters.filterGrau && filters.filterGrau.length > 0) {
    pills.push(`Grau: ${filters.filterGrau.join(', ')}`);
  }
  if (filters.filterTerceirizado && filters.filterTerceirizado.length > 0) {
    pills.push(
      `Terceirização: ${filters.filterTerceirizado
        .map((v) => (v === 'true' ? 'Sim' : 'Não'))
        .join(', ')}`
    );
  }
  if (filters.filterLocalPrestacao && filters.filterLocalPrestacao.length > 0) {
    pills.push(`Local: ${filters.filterLocalPrestacao.join(', ')}`);
  }
  if (filters.filterRegimeTributario && filters.filterRegimeTributario.length > 0) {
    pills.push(`Regime Trib.: ${filters.filterRegimeTributario.join(', ')}`);
  }
  if (filters.showInativos) {
    pills.push('Inativos incluídos');
  }
  if (filters.filterInsight) {
    pills.push(`Insight: ${filters.filterInsight}`);
  }

  return pills;
}
