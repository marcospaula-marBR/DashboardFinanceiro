import type { Employee, MonthlyCost } from '@/types/loans';
import { isPjContractProfile } from './people-profile-pdf.service';

export type PeopleDomainScope = 'rh_clt' | 'juridico_pj';
export type PeopleAuthRole = 'admin' | 'rh' | 'juridico';

export interface PeopleScopePolicy {
  role: PeopleAuthRole;
  allowedScopes: PeopleDomainScope[];
  defaultScope: PeopleDomainScope | null;
  canSwitchScope: boolean;
  canViewCltEstagio: boolean;
  canViewPj: boolean;
}

export interface PeopleSubmenuCounts {
  rhClt: {
    total: number;
    active: number;
    cltActive: number;
    estagioActive: number;
  } | null;
  juridicoPj: {
    total: number;
    active: number;
    meiActive: number;
    otherPjActive: number;
  } | null;
}

export const PEOPLE_DOMAIN_METADATA: Record<
  PeopleDomainScope,
  {
    title: string;
    shortTitle: string;
    ownerDepartment: string;
    authScopeCode: PeopleDomainScope;
    description: string;
    emptyMessage: string;
  }
> = {
  rh_clt: {
    title: 'Quadro Interno — CLT & Estagiários',
    shortTitle: 'CLT & Estagiários (RH)',
    ownerDepartment: 'Recursos Humanos (RH)',
    authScopeCode: 'rh_clt',
    description:
      'Gestão de empregados CLT, estagiários (Lei nº 11.788/2008), folha, benefícios e empréstimos consignados.',
    emptyMessage: 'Nenhum colaborador CLT ou Estagiário encontrado neste escopo.',
  },
  juridico_pj: {
    title: 'Contratos B2B — Empresas PJ / MEI',
    shortTitle: 'Contratos PJ / MEI (Jurídico)',
    ownerDepartment: 'Jurídico / Contratos',
    authScopeCode: 'juridico_pj',
    description:
      'Gestão societária e contratual de prestadores PJ e MEI, CNPJs, responsáveis legais, termos aditivos e honorários.',
    emptyMessage: 'Nenhuma empresa contratada (PJ / MEI) encontrada neste escopo.',
  },
};

export function resolvePeopleScopePolicy(role?: PeopleAuthRole | string | null): PeopleScopePolicy {
  const normalized = String(role || 'admin').trim().toLowerCase();

  if (normalized === 'rh') {
    return {
      role: 'rh',
      allowedScopes: ['rh_clt'],
      defaultScope: 'rh_clt',
      canSwitchScope: false,
      canViewCltEstagio: true,
      canViewPj: false,
    };
  }

  if (normalized === 'juridico') {
    return {
      role: 'juridico',
      allowedScopes: ['juridico_pj'],
      defaultScope: 'juridico_pj',
      canSwitchScope: false,
      canViewCltEstagio: false,
      canViewPj: true,
    };
  }

  return {
    role: 'admin',
    allowedScopes: ['rh_clt', 'juridico_pj'],
    defaultScope: null,
    canSwitchScope: true,
    canViewCltEstagio: true,
    canViewPj: true,
  };
}

export function parsePeopleScopeParam(raw?: string | null): PeopleDomainScope | null {
  const val = String(raw || '').trim().toLowerCase();
  if (!val) return null;
  if (val === 'rh' || val === 'rh_clt' || val === 'clt' || val === 'estagio') {
    return 'rh_clt';
  }
  if (val === 'pj' || val === 'juridico' || val === 'juridico_pj' || val === 'mei') {
    return 'juridico_pj';
  }
  return null;
}

export function toPeopleScopeQueryParam(scope: PeopleDomainScope): 'rh' | 'pj' {
  return scope === 'juridico_pj' ? 'pj' : 'rh';
}

export function coerceAllowedPeopleScope(
  requested: PeopleDomainScope | null | undefined,
  policy: PeopleScopePolicy
): PeopleDomainScope | null {
  if (policy.allowedScopes.length === 1) {
    return policy.allowedScopes[0];
  }
  if (requested && policy.allowedScopes.includes(requested)) {
    return requested;
  }
  return policy.defaultScope;
}

export function getEmployeeDomainScope(employee: Partial<Employee>): PeopleDomainScope {
  return isPjContractProfile(employee) ? 'juridico_pj' : 'rh_clt';
}

export function canAccessEmployee(
  employee: Partial<Employee>,
  activeScope: PeopleDomainScope | null,
  policy: PeopleScopePolicy
): boolean {
  if (!activeScope) return false;
  if (!policy.allowedScopes.includes(activeScope)) return false;
  return getEmployeeDomainScope(employee) === activeScope;
}

export function filterEmployeesByDomainScope<T extends Partial<Employee>>(
  employees: T[],
  activeScope: PeopleDomainScope | null,
  policy: PeopleScopePolicy
): T[] {
  if (!activeScope || !policy.allowedScopes.includes(activeScope)) {
    return [];
  }
  return (employees || []).filter((emp) => getEmployeeDomainScope(emp) === activeScope);
}

export function filterEmployeesByAllowedScopes<T extends Partial<Employee>>(
  employees: T[],
  policy: PeopleScopePolicy | null | undefined
): T[] {
  if (!policy || !Array.isArray(policy.allowedScopes) || policy.allowedScopes.length === 0) {
    return [];
  }
  const allowed = new Set<PeopleDomainScope>(policy.allowedScopes);
  return (employees || []).filter((emp) => allowed.has(getEmployeeDomainScope(emp)));
}

export function filterMonthlyCostsByScopedEmployees(
  costs: MonthlyCost[],
  scopedEmployees: Partial<Employee>[]
): MonthlyCost[] {
  if (!scopedEmployees || scopedEmployees.length === 0) {
    return [];
  }
  const allowedIds = new Set<string>();
  for (const emp of scopedEmployees) {
    if (emp.id) {
      allowedIds.add(emp.id);
    }
  }
  if (allowedIds.size === 0) return [];
  return (costs || []).filter((cost) => Boolean(cost.employee_id && allowedIds.has(cost.employee_id)));
}

function isEmployeeActive(emp: Partial<Employee>): boolean {
  const st = String(emp.status || '').trim().toLowerCase();
  const activeFlag = (emp as Record<string, unknown>).active;
  return st !== 'inativo' && st !== 'desligado' && st !== 'demitido' && activeFlag !== false;
}

export function computePeopleSubmenuCounts(
  employees: Partial<Employee>[],
  policy: PeopleScopePolicy
): PeopleSubmenuCounts {
  const allowRh = policy.allowedScopes.includes('rh_clt');
  const allowPj = policy.allowedScopes.includes('juridico_pj');

  const rhClt = allowRh
    ? { total: 0, active: 0, cltActive: 0, estagioActive: 0 }
    : null;
  const juridicoPj = allowPj
    ? { total: 0, active: 0, meiActive: 0, otherPjActive: 0 }
    : null;

  for (const emp of employees || []) {
    const scope = getEmployeeDomainScope(emp);
    const active = isEmployeeActive(emp);

    if (scope === 'rh_clt' && rhClt) {
      rhClt.total += 1;
      if (active) {
        rhClt.active += 1;
        const lk = String(emp.linkType || emp.employment_type || '').toUpperCase();
        if (lk.includes('ESTAG') || lk.includes('ESTÁG')) {
          rhClt.estagioActive += 1;
        } else {
          rhClt.cltActive += 1;
        }
      }
    } else if (scope === 'juridico_pj' && juridicoPj) {
      juridicoPj.total += 1;
      if (active) {
        juridicoPj.active += 1;
        const lk = String(emp.linkType || emp.employment_type || '').toUpperCase();
        const tax = String(emp.tax_regime || '').toUpperCase();
        if (lk.includes('MEI') || tax.includes('MEI')) {
          juridicoPj.meiActive += 1;
        } else {
          juridicoPj.otherPjActive += 1;
        }
      }
    }
  }

  return { rhClt, juridicoPj };
}
