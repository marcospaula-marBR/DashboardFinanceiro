import type { Employee } from '@/types/loans';

export type MilestoneCategory = 'remuneracao' | 'funcao' | 'estrutura' | 'multiplo' | 'outro';

export interface RawEmployeeHistoryRow {
  id?: string;
  employee_id?: string;
  event_type: string;
  change_date: string;
  old_salary?: number | null;
  new_salary?: number | null;
  old_role?: string | null;
  new_role?: string | null;
  previous_value?: string | null;
  new_value?: string | null;
  observations?: string | null;
  created_at?: string;
}

export interface NormalizedHistoryMilestone {
  id?: string;
  changeDate: string;
  competenciaYM: string;
  rawEventType: string;
  displayType: string;
  category: Exclude<MilestoneCategory, 'multiplo'>;
  previousValue: string | null;
  newValue: string | null;
  observations: string;
  summaryText: string;
}

export interface CompetenciaMilestoneSummary {
  competenciaYM: string;
  dominantCategory: Exclude<MilestoneCategory, 'outro'>;
  barColor: string;
  barStroke: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  shortCode: string;
  label: string;
  events: NormalizedHistoryMilestone[];
}

export interface HistoryDbWritePayload {
  employee_id?: string;
  event_type: string;
  change_date: string;
  old_salary?: number | null;
  new_salary?: number | null;
  old_role?: string | null;
  new_role?: string | null;
  observations?: string | null;
}

export const MILESTONE_VISUALS: Record<
  'padrao' | 'remuneracao' | 'funcao' | 'estrutura' | 'multiplo' | 'outro',
  {
    fill: string;
    stroke: string;
    bg: string;
    text: string;
    border: string;
    shortCode: string;
    label: string;
  }
> = {
  padrao: {
    fill: '#10b981',
    stroke: '#059669',
    bg: '#ecfdf5',
    text: '#047857',
    border: '#a7f3d0',
    shortCode: '',
    label: 'Competência padrão',
  },
  remuneracao: {
    fill: '#d97706',
    stroke: '#b45309',
    bg: '#fef3c7',
    text: '#92400e',
    border: '#fde68a',
    shortCode: 'R$',
    label: 'Remuneração / Honorários',
  },
  funcao: {
    fill: '#2563eb',
    stroke: '#1d4ed8',
    bg: '#dbeafe',
    text: '#1e40af',
    border: '#bfdbfe',
    shortCode: 'FN',
    label: 'Função / Escopo / Setor',
  },
  estrutura: {
    fill: '#0f766e',
    stroke: '#115e59',
    bg: '#ccfbf1',
    text: '#134e4a',
    border: '#99f6e4',
    shortCode: 'EV',
    label: 'Camada / Nível / Grau',
  },
  multiplo: {
    fill: '#0f172a',
    stroke: '#f59e0b',
    bg: '#f1f5f9',
    text: '#0f172a',
    border: '#f59e0b',
    shortCode: '★',
    label: 'Múltiplos Marcos no Mês',
  },
  outro: {
    fill: '#475569',
    stroke: '#334155',
    bg: '#f1f5f9',
    text: '#334155',
    border: '#cbd5e1',
    shortCode: 'OB',
    label: 'Outro Registro',
  },
};

function formatBrlAmount(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(safe === 0 ? 0 : safe);
}

export function parseCurrencyInput(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.round((value + Number.EPSILON) * 100) / 100 : null;
  }
  let cleaned = String(value).replace(/[R$\s]/g, '').trim();
  if (!cleaned) return null;

  if (cleaned.includes(',')) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '');
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.round((parsed + Number.EPSILON) * 100) / 100 : null;
}

export function classifyHistoryEventCategory(
  eventType?: string | null
): Exclude<MilestoneCategory, 'multiplo'> {
  const t = String(eventType || '').trim().toLowerCase();
  if (!t) return 'outro';

  if (
    t.includes('remunera') ||
    t.includes('honor') ||
    t.includes('salár') ||
    t.includes('salar') ||
    t.includes('reajust') ||
    t.includes('aditivo')
  ) {
    return 'remuneracao';
  }

  if (
    t.includes('camada') ||
    t.includes('nível') ||
    t.includes('nivel') ||
    t.includes('grau') ||
    t.includes('enquadr') ||
    t.includes('maturidade') ||
    t.includes('promo')
  ) {
    return 'estrutura';
  }

  if (
    t.includes('cargo') ||
    t.includes('funç') ||
    t.includes('func') ||
    t.includes('escopo') ||
    t.includes('setor') ||
    t.includes('depart')
  ) {
    return 'funcao';
  }

  return 'outro';
}

export function formatHistoryEventDisplayType(
  eventType: string | null | undefined,
  isPJ: boolean
): string {
  const raw = String(eventType || '').trim();
  if (!raw) return isPJ ? 'Escopo' : 'Função';
  const lower = raw.toLowerCase();

  if (lower === 'camada') return 'Camada';
  if (lower === 'nível' || lower === 'nivel') return 'Nível';
  if (lower === 'grau') return 'Grau';
  if (lower === 'setor' || lower === 'departamento') return 'Setor';
  if (lower.includes('aditivo')) return raw;

  if (lower === 'cargo' || lower.includes('função') || lower.includes('funcao') || lower === 'escopo') {
    return isPJ ? 'Escopo' : 'Função';
  }

  if (lower.includes('remunera') || lower.includes('honor') || lower.includes('salar') || lower.includes('salár')) {
    return isPJ ? 'Honorários' : 'Remuneração';
  }

  return raw;
}

export function hydrateHistoryRowFromDb<T extends RawEmployeeHistoryRow>(
  row: T
): T & { previous_value?: string; new_value?: string } {
  const hasPrevText = row.previous_value !== null && row.previous_value !== undefined && String(row.previous_value).trim() !== '';
  const hasNewText = row.new_value !== null && row.new_value !== undefined && String(row.new_value).trim() !== '';

  let prevValue: string | undefined = hasPrevText ? String(row.previous_value).trim() : undefined;
  let newValue: string | undefined = hasNewText ? String(row.new_value).trim() : undefined;

  if (!prevValue) {
    if (row.old_salary !== null && row.old_salary !== undefined && Number.isFinite(Number(row.old_salary))) {
      prevValue = formatBrlAmount(Number(row.old_salary));
    } else if (row.old_role !== null && row.old_role !== undefined && String(row.old_role).trim() !== '') {
      prevValue = String(row.old_role).trim();
    }
  }

  if (!newValue) {
    if (row.new_salary !== null && row.new_salary !== undefined && Number.isFinite(Number(row.new_salary))) {
      newValue = formatBrlAmount(Number(row.new_salary));
    } else if (row.new_role !== null && row.new_role !== undefined && String(row.new_role).trim() !== '') {
      newValue = String(row.new_role).trim();
    }
  }

  return {
    ...row,
    ...(prevValue !== undefined ? { previous_value: prevValue } : {}),
    ...(newValue !== undefined ? { new_value: newValue } : {}),
  };
}

export function mapHistoryInputToDbRow(input: RawEmployeeHistoryRow): HistoryDbWritePayload {
  const cat = classifyHistoryEventCategory(input.event_type);
  const payload: HistoryDbWritePayload = {
    event_type: String(input.event_type || 'Outro').trim() || 'Outro',
    change_date: String(input.change_date || new Date().toISOString().slice(0, 10)).slice(0, 10),
    observations: input.observations !== undefined && input.observations !== null ? String(input.observations).trim() || null : null,
  };

  if (input.employee_id !== undefined) {
    payload.employee_id = input.employee_id;
  }

  if (cat === 'remuneracao') {
    const oldSal =
      input.old_salary !== undefined
        ? parseCurrencyInput(input.old_salary)
        : parseCurrencyInput(input.previous_value);
    const newSal =
      input.new_salary !== undefined
        ? parseCurrencyInput(input.new_salary)
        : parseCurrencyInput(input.new_value);

    payload.old_salary = oldSal;
    payload.new_salary = newSal;
    payload.old_role = input.old_role !== undefined && input.old_role !== null ? String(input.old_role).trim() || null : null;
    payload.new_role = input.new_role !== undefined && input.new_role !== null ? String(input.new_role).trim() || null : null;
  } else {
    const oldRoleRaw = input.old_role !== undefined ? input.old_role : input.previous_value;
    const newRoleRaw = input.new_role !== undefined ? input.new_role : input.new_value;

    payload.old_role = oldRoleRaw !== undefined && oldRoleRaw !== null ? String(oldRoleRaw).trim() || null : null;
    payload.new_role = newRoleRaw !== undefined && newRoleRaw !== null ? String(newRoleRaw).trim() || null : null;
    payload.old_salary = null;
    payload.new_salary = null;
  }

  return payload;
}

export function buildCompetenciaMilestoneMap(
  history: RawEmployeeHistoryRow[] | null | undefined,
  isPJ: boolean
): Record<string, CompetenciaMilestoneSummary> {
  type TrackedCategory = 'remuneracao' | 'funcao' | 'estrutura';
  type TrackedNormalizedEvent = NormalizedHistoryMilestone & { category: TrackedCategory };
  const grouped = new Map<string, TrackedNormalizedEvent[]>();

  for (const rawRow of history || []) {
    const row = hydrateHistoryRowFromDb(rawRow);
    const changeDate = String(row.change_date || '').trim();
    const ymMatch = /^(\d{4}-\d{2})/.exec(changeDate);
    if (!ymMatch) continue;

    const category = classifyHistoryEventCategory(row.event_type);
    if (category === 'outro') continue;

    const competenciaYM = ymMatch[1];
    const displayType = formatHistoryEventDisplayType(row.event_type, isPJ);
    const previousValue = row.previous_value ? String(row.previous_value).trim() : null;
    const newValue = row.new_value ? String(row.new_value).trim() : null;
    const observations = String(row.observations || '').trim();

    let summaryText = displayType;
    if (previousValue && newValue) {
      summaryText = `De ${previousValue} → ${newValue}`;
    } else if (newValue) {
      summaryText = `Para ${newValue}`;
    } else if (previousValue) {
      summaryText = `Anterior: ${previousValue}`;
    } else if (observations) {
      summaryText = observations;
    }

    const normalized: TrackedNormalizedEvent = {
      id: row.id,
      changeDate: changeDate.slice(0, 10),
      competenciaYM,
      rawEventType: String(row.event_type || ''),
      displayType,
      category,
      previousValue,
      newValue,
      observations,
      summaryText,
    };

    const existing = grouped.get(competenciaYM);
    if (existing) {
      existing.push(normalized);
    } else {
      grouped.set(competenciaYM, [normalized]);
    }
  }

  const result: Record<string, CompetenciaMilestoneSummary> = {};

  grouped.forEach((events, ym) => {
    events.sort((a, b) => a.changeDate.localeCompare(b.changeDate));
    const distinctCats = new Set(events.map((e) => e.category));
    const dominantCategory: Exclude<MilestoneCategory, 'outro'> =
      distinctCats.size >= 2 ? 'multiplo' : events[0].category;
    const visual = MILESTONE_VISUALS[dominantCategory];

    result[ym] = {
      competenciaYM: ym,
      dominantCategory,
      barColor: visual.fill,
      barStroke: visual.stroke,
      badgeBg: visual.bg,
      badgeText: visual.text,
      badgeBorder: visual.border,
      shortCode: visual.shortCode,
      label: visual.label,
      events,
    };
  });

  return result;
}

export function detectProfileHistoryChanges(
  oldProfile: Partial<Employee> | null | undefined,
  newProfile: Partial<Employee> | null | undefined,
  options: {
    changeDate: string;
    isPJ: boolean;
    skipRemunerationAndRole?: boolean;
  }
): HistoryDbWritePayload[] {
  if (!oldProfile || !newProfile) return [];
  const changes: HistoryDbWritePayload[] = [];
  const changeDate = String(options.changeDate || new Date().toISOString().slice(0, 10)).slice(0, 10);

  if (!options.skipRemunerationAndRole) {
    const oldSalary = Number(oldProfile.remuneration_fixed || oldProfile.remuneration || 0);
    const newSalary = Number(newProfile.remuneration_fixed || newProfile.remuneration || 0);
    if (newSalary > 0 && Math.abs(oldSalary - newSalary) >= 0.01) {
      const evType = options.isPJ ? 'Honorários' : 'Remuneração';
      changes.push({
        event_type: evType,
        change_date: changeDate,
        old_salary: oldSalary,
        new_salary: newSalary,
        old_role: null,
        new_role: null,
        observations: `Alteração automática de ${evType.toLowerCase()} de ${formatBrlAmount(oldSalary)} para ${formatBrlAmount(newSalary)}.`,
      });
    }

    const oldRole = String(oldProfile.job_role || '').trim();
    const newRole = String(newProfile.job_role || '').trim();
    if (newRole && oldRole.toLowerCase() !== newRole.toLowerCase()) {
      const evType = options.isPJ ? 'Escopo' : 'Função';
      changes.push({
        event_type: evType,
        change_date: changeDate,
        old_role: oldRole || null,
        new_role: newRole,
        old_salary: null,
        new_salary: null,
        observations: `Alteração automática de ${evType.toLowerCase()}: ${oldRole || 'Não informado'} → ${newRole}.`,
      });
    }
  }

  const oldCamada = String(oldProfile.camada || '').trim();
  const newCamada = String(newProfile.camada || '').trim();
  if (newCamada && oldCamada.toLowerCase() !== newCamada.toLowerCase()) {
    changes.push({
      event_type: 'Camada',
      change_date: changeDate,
      old_role: oldCamada || null,
      new_role: newCamada,
      old_salary: null,
      new_salary: null,
      observations: `Alteração automática de camada: ${oldCamada || 'Não informada'} → ${newCamada}.`,
    });
  }

  const oldNivel = String(oldProfile.nivel_enquadramento || oldProfile.nivel || '').trim();
  const newNivel = String(newProfile.nivel_enquadramento || newProfile.nivel || '').trim();
  if (newNivel && oldNivel.toLowerCase() !== newNivel.toLowerCase()) {
    changes.push({
      event_type: 'Nível',
      change_date: changeDate,
      old_role: oldNivel || null,
      new_role: newNivel,
      old_salary: null,
      new_salary: null,
      observations: `Alteração automática de nível: ${oldNivel || 'Não informado'} → ${newNivel}.`,
    });
  }

  const oldGrau = String(oldProfile.grau || '').trim();
  const newGrau = String(newProfile.grau || '').trim();
  if (newGrau && oldGrau.toLowerCase() !== newGrau.toLowerCase()) {
    changes.push({
      event_type: 'Grau',
      change_date: changeDate,
      old_role: oldGrau || null,
      new_role: newGrau,
      old_salary: null,
      new_salary: null,
      observations: `Alteração automática de grau: ${oldGrau || 'Não informado'} → ${newGrau}.`,
    });
  }

  return changes;
}
