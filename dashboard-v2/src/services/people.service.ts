/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from '@/lib/supabase';
import { buildAvatarCleanupPaths, extractStoragePathFromUrl, optimizeAvatarImageFile } from '@/lib/storage-hygiene';
import { Employee, PeopleMetadata, EntityType, RelationshipNature, PeopleAIAgent, PeopleTemporaryDelegation, PeopleRelationship, mergePeopleMetadata, inferEntityType, normalizeCompanyName, formatPjRole, resolveIsPjEmployment } from '@/types/loans';
import {
  hydrateHistoryRowFromDb,
  mapHistoryInputToDbRow,
  type RawEmployeeHistoryRow,
} from './people-history-milestones.service';

export class PeopleService {
  /**
   * Busca os dados completos de um colaborador pelo ID,
   * trazendo todos os campos sensíveis e de RH.
   */
  static async getEmployeeProfile(employeeId: string, isTestMode?: boolean): Promise<Partial<Employee> | null> {
    const table = isTestMode ? 'employees_test' : 'employees';
    
    const { data: raw, error } = await supabase
      .from(table)
      .select('*')
      .eq('id', employeeId)
      .single();

    if (error) {
      console.error(`[PeopleService] Erro ao buscar perfil RH do colaborador:`, error);
      return null;
    }

    if (!raw) return null;

    return this.mapRawToProfile(raw);
  }

  /**
   * Busca o histórico de alterações (Aditivos) do colaborador.
   */
  static async getEmployeeHistory(employeeId: string, isTestMode?: boolean): Promise<any[]> {
    const table = isTestMode ? 'employee_history_test' : 'employee_history';
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('employee_id', employeeId)
      .order('change_date', { ascending: false });

    if (error) {
      if (isTestMode && error.code === '42P01') return [];
      console.error(`[PeopleService] Erro ao buscar histórico:`, error);
      return [];
    }
    return (data || []).map((row) => hydrateHistoryRowFromDb(row as RawEmployeeHistoryRow));
  }

  /**
   * Busca em lote o histórico de alterações de múltiplos colaboradores agrupado por employee_id.
   */
  static async getEmployeesHistoryBatch(
    employeeIds: string[],
    isTestMode?: boolean
  ): Promise<Record<string, any[]>> {
    const uniqueIds = Array.from(new Set((employeeIds || []).filter(Boolean)));
    if (uniqueIds.length === 0) return {};

    const table = isTestMode ? 'employee_history_test' : 'employee_history';
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .in('employee_id', uniqueIds)
      .order('change_date', { ascending: false });

    if (error) {
      if (isTestMode && error.code === '42P01') return {};
      console.error(`[PeopleService] Erro ao buscar histórico em lote:`, error);
      return {};
    }

    const grouped: Record<string, any[]> = {};
    for (const row of data || []) {
      const empId = String((row as RawEmployeeHistoryRow).employee_id || '');
      if (!empId) continue;
      if (!grouped[empId]) grouped[empId] = [];
      grouped[empId].push(hydrateHistoryRowFromDb(row as RawEmployeeHistoryRow));
    }
    return grouped;
  }

  /**
   * Atualiza um item do histórico (ex: para adicionar anexo ou atualizar evolução).
   */
  static async updateHistoryItem(id: string, updates: Partial<RawEmployeeHistoryRow>, isTestMode?: boolean): Promise<void> {
    const table = isTestMode ? 'employee_history_test' : 'employee_history';
    let dbUpdates: Record<string, any>;
    if (updates.event_type !== undefined) {
      dbUpdates = mapHistoryInputToDbRow(updates as RawEmployeeHistoryRow);
      delete dbUpdates.employee_id;
    } else {
      dbUpdates = {};
      if (updates.change_date !== undefined) dbUpdates.change_date = String(updates.change_date).slice(0, 10);
      if (updates.observations !== undefined) {
        dbUpdates.observations = updates.observations !== null ? String(updates.observations).trim() || null : null;
      }
      if (updates.old_salary !== undefined) dbUpdates.old_salary = updates.old_salary;
      if (updates.new_salary !== undefined) dbUpdates.new_salary = updates.new_salary;
      if (updates.old_role !== undefined) dbUpdates.old_role = updates.old_role;
      if (updates.new_role !== undefined) dbUpdates.new_role = updates.new_role;
    }
    const { error } = await supabase.from(table).update(dbUpdates).eq('id', id);
    if (error) throw new Error(`Falha ao atualizar histórico: ${error.message}`);
  }

  static async deleteHistoryItem(id: string, isTestMode?: boolean): Promise<void> {
    const table = isTestMode ? 'employee_history_test' : 'employee_history';
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) throw new Error(`Falha ao excluir histórico: ${error.message}`);
  }

  /**
   * Insere um novo item no histórico do colaborador.
   */
  static async insertHistoryItem(
    item: RawEmployeeHistoryRow & { employee_id: string },
    isTestMode?: boolean
  ): Promise<any> {
    const table = isTestMode ? 'employee_history_test' : 'employee_history';
    const dbRow = mapHistoryInputToDbRow(item);
    const { data, error } = await supabase
      .from(table)
      .insert([dbRow])
      .select()
      .single();

    if (error) throw new Error(`Falha ao registrar histórico: ${error.message}`);
    return hydrateHistoryRowFromDb(data as RawEmployeeHistoryRow);
  }

  /**
   * Salva ou Atualiza um Colaborador no banco de dados.
   */
  static async saveEmployeeProfile(payload: Partial<Employee>, isTestMode?: boolean, isNew?: boolean): Promise<any> {
    const table = isTestMode ? 'employees_test' : 'employees';
    
    if (payload.service_location) {
      payload.service_location = this.capitalizeWords(payload.service_location);
    }
    
    // Mapeamento inverso para as colunas do DB
    const dbPayload = this.mapProfileToRaw(payload);
    
    const { id, ...updateData } = dbPayload;

    if (id) {
      // Verifica se o ID já existe na tabela para decidir entre UPDATE e INSERT.
      // Isso resolve o caso onde um colaborador foi mesclado a partir de um registro do banco (e tem ID real)
      // mas o formulário foi aberto em modo de criação (!employeeId era true).
      const { data: existingRecord } = await supabase
        .from(table)
        .select('id')
        .eq('id', id)
        .maybeSingle();

      if (existingRecord) {
        // UPDATE
        let { data, error } = await supabase
          .from(table)
          .update(updateData)
          .eq('id', id)
          .select()
          .single();
        
        // Resolução resiliente para colisão de CPF em múltiplos vínculos (employees_document_id_key)
        if (error && error.message?.includes('employees_document_id_key')) {
          console.warn('[PeopleService] Conflito em employees_document_id_key detectado. Aplicando fallback de unicidade para PJ...');
          const isPJ = resolveIsPjEmployment(payload);
          if (isPJ) {
            const fallbackDoc = payload.pj_type || `${(payload.document_id || payload.responsible_cpf || '').replace(/\D/g, '')}-PJ`;
            const retryPayload = { ...updateData, document_id: fallbackDoc };
            const retryRes = await supabase
              .from(table)
              .update(retryPayload)
              .eq('id', id)
              .select()
              .single();
            if (!retryRes.error) {
              data = retryRes.data;
              error = null;
            }
          }
        }

        if (error) throw new Error(`Falha ao atualizar colaborador: ${error.message}`);
        return data;
      } else {
        // INSERT com ID preexistente (gerado localmente para upload de foto/contrato)
        let { data, error } = await supabase
          .from(table)
          .insert([dbPayload])
          .select()
          .single();
        
        if (error && error.message?.includes('employees_document_id_key')) {
          console.warn('[PeopleService] Conflito em employees_document_id_key no insert. Aplicando fallback de unicidade para PJ...');
          const isPJ = resolveIsPjEmployment(payload);
          if (isPJ) {
            const fallbackDoc = payload.pj_type || `${(payload.document_id || payload.responsible_cpf || '').replace(/\D/g, '')}-PJ`;
            const retryPayload = { ...dbPayload, document_id: fallbackDoc };
            const retryRes = await supabase
              .from(table)
              .insert([retryPayload])
              .select()
              .single();
            if (!retryRes.error) {
              data = retryRes.data;
              error = null;
            }
          }
        }

        if (error) throw new Error(`Falha ao registrar novo colaborador: ${error.message}`);
        return data;
      }
    } else {
      // INSERT sem ID (geração automática pelo Supabase)
      let { data, error } = await supabase
        .from(table)
        .insert([updateData])
        .select()
        .single();
      
      if (error && error.message?.includes('employees_document_id_key')) {
        console.warn('[PeopleService] Conflito em employees_document_id_key no insert automatico. Aplicando fallback de unicidade para PJ...');
        const isPJ = resolveIsPjEmployment(payload);
        if (isPJ) {
          const fallbackDoc = payload.pj_type || `${(payload.document_id || payload.responsible_cpf || '').replace(/\D/g, '')}-PJ`;
          const retryPayload = { ...updateData, document_id: fallbackDoc };
          const retryRes = await supabase
            .from(table)
            .insert([retryPayload])
            .select()
            .single();
          if (!retryRes.error) {
            data = retryRes.data;
            error = null;
          }
        }
      }

      if (error) throw new Error(`Falha ao registrar novo colaborador: ${error.message}`);
      return data;
    }
  }

  /**
   * Sincroniza automaticamente os relacionamentos bidirecionais (Organograma).
   * A ser chamado sempre que uma ficha for salva com alterações nos vínculos.
   */
  static async syncBidirectionalRelationships(
    sourceEmployeeId: string, 
    oldRelationships: PeopleRelationship[],
    newRelationships: PeopleRelationship[], 
    isTestMode?: boolean
  ): Promise<void> {
    const table = isTestMode ? 'employees_test' : 'employees';

    // 2. Identifica removidos
    const removed = oldRelationships.filter(oldRel => 
      !newRelationships.some(newRel => newRel.employee_id === oldRel.employee_id)
    );

    // 3. Identifica adicionados ou alterados (tipo de relação mudou)
    const addedOrUpdated = newRelationships.filter(newRel => {
      const oldRel = oldRelationships.find(r => r.employee_id === newRel.employee_id);
      return !oldRel || oldRel.relation_type !== newRel.relation_type;
    });

    const getInverseRelation = (type: string | 'orientadora' | 'apoiada' | 'equivalent') => {
      if (type === 'orientadora') return 'apoiada';
      if (type === 'apoiada') return 'orientadora';
      return 'equivalent';
    };

    // 4. Processa remoções: remove sourceEmployeeId da ficha do target
    for (const rel of removed) {
      if (!rel.employee_id) continue;
      const targetProfile = await this.getEmployeeProfile(rel.employee_id, isTestMode);
      if (targetProfile) {
        const targetRels = targetProfile.relationships || [];
        const newTargetRels = targetRels.filter(r => r.employee_id !== sourceEmployeeId);
        
        // Atualiza apenas a chave metadata
        const metadata = mergePeopleMetadata(targetProfile.metadata || {}, { relationships: newTargetRels });
        await supabase.from(table).update({ metadata }).eq('id', rel.employee_id);
      }
    }

    // 5. Processa adições/atualizações: insere/atualiza sourceEmployeeId na ficha do target com a relação inversa
    for (const rel of addedOrUpdated) {
      if (!rel.employee_id) continue;
      const targetProfile = await this.getEmployeeProfile(rel.employee_id, isTestMode);
      if (targetProfile) {
        let targetRels = targetProfile.relationships || [];
        // Remove vínculo existente se houver (para evitar duplicatas em caso de update)
        targetRels = targetRels.filter(r => r.employee_id !== sourceEmployeeId);
        // Adiciona o inverso
        targetRels.push({ employee_id: sourceEmployeeId, relation_type: getInverseRelation(rel.relation_type) });
        
        const metadata = mergePeopleMetadata(targetProfile.metadata || {}, { relationships: targetRels });
        await supabase.from(table).update({ metadata }).eq('id', rel.employee_id);
      }
    }
  }

  /**
   * Atualização cirúrgica apenas da foto de perfil — não toca em nenhum outro campo.
   */
  static async updatePhotoUrl(employeeId: string, photoUrl: string, isTestMode?: boolean): Promise<void> {
    const table = isTestMode ? 'employees_test' : 'employees';
    const { error } = await supabase
      .from(table)
      .update({ photo_url: photoUrl })
      .eq('id', employeeId);

    if (error) throw new Error(`Falha ao atualizar foto: ${error.message}`);
  }



  /**
   * Busca um colaborador existente por CNPJ, CPF ou Nome (em ordem de prioridade)
   */
  static async findEmployeeByUniqueKeys(
    keys: { cnpj?: string; cpf?: string; name?: string },
    isTestMode?: boolean
  ): Promise<any | null> {
    const table = isTestMode ? 'employees_test' : 'employees';
    
    // 1. Comparar CNPJ (campo pj_type)
    if (keys.cnpj) {
      const cleanCnpj = keys.cnpj.replace(/\D/g, '');
      if (cleanCnpj && cleanCnpj.length === 14) {
        const formattedCnpj = `${cleanCnpj.substring(0, 2)}.${cleanCnpj.substring(2, 5)}.${cleanCnpj.substring(5, 8)}/${cleanCnpj.substring(8, 12)}-${cleanCnpj.substring(12, 14)}`;
        
        const { data } = await supabase
          .from(table)
          .select('id, full_name, document_id, pj_type')
          .or(`pj_type.eq."${cleanCnpj}",pj_type.eq."${formattedCnpj}"`);
        
        if (data && data.length > 0) return data[0];
      }
    }

    // 2. Comparar CPF (campos document_id e responsible_cpf)
    if (keys.cpf) {
      const cleanCpf = keys.cpf.replace(/\D/g, '');
      if (cleanCpf && cleanCpf.length === 11) {
        const formattedCpf = `${cleanCpf.substring(0, 3)}.${cleanCpf.substring(3, 6)}.${cleanCpf.substring(6, 9)}-${cleanCpf.substring(9, 11)}`;
        
        const { data } = await supabase
          .from(table)
          .select('id, full_name, document_id, pj_type, responsible_cpf')
          .or(`document_id.eq."${cleanCpf}",document_id.eq."${formattedCpf}",responsible_cpf.eq."${cleanCpf}",responsible_cpf.eq."${formattedCpf}"`);
        
        if (data && data.length > 0) return data[0];
      }
    }

    // 3. Comparar Nome (campos full_name e name)
    if (keys.name) {
      const cleanName = keys.name.trim();
      if (cleanName) {
        const { data } = await supabase
          .from(table)
          .select('id, full_name, document_id, pj_type')
          .or(`full_name.ilike.${cleanName},name.ilike.${cleanName}`);
        
        if (data && data.length > 0) return data[0];
      }
    }

    return null;
  }

  /**
   * Retorna valores distintos de uma coluna (para autocomplete)
   */
  static async getDistinctValues(column: string, isTestMode?: boolean): Promise<string[]> {
    const table = isTestMode ? 'employees_test' : 'employees';
    const { data } = await supabase
      .from(table)
      .select(column)
      .not(column, 'is', null)
      .neq(column, '');
    if (!data) return [];
    
    const unique = [...new Set(data.map((r: any) => {
      const val = r[column];
      if (typeof val !== 'string') return val;
      return this.capitalizeWords(val);
    }).filter(Boolean))] as string[];
    
    return unique.sort();
  }

  /**
   * Remove um arquivo temporário ou substituído do bucket 'contracts' de forma segura.
   */
  static async removeContractStorageFile(urlOrPath: string | null | undefined): Promise<boolean> {
    const storagePath = extractStoragePathFromUrl(urlOrPath, 'contracts');
    if (!storagePath) return false;

    try {
      const { error } = await supabase.storage.from('contracts').remove([storagePath]);
      if (error) {
        console.warn('[PeopleService] Falha ao remover arquivo antigo/temporário do Storage:', error.message);
        return false;
      }
      return true;
    } catch (err) {
      console.warn('[PeopleService] Exceção ao remover arquivo do Storage:', err);
      return false;
    }
  }

  /**
   * Salva o upload de um arquivo para o Storage (ex: foto de perfil)
   */
  static async uploadProfilePhoto(
    employeeId: string,
    file: File,
    isTestMode?: boolean,
    previousPhotoUrl?: string | null
  ): Promise<string> {
    const folder = isTestMode ? 'test' : 'production';
    const optimized = await optimizeAvatarImageFile(file, { maxDimension: 512, quality: 0.82 });
    const storagePath = `avatars/${folder}/${employeeId}.${optimized.extension}`;

    const { error: uploadError } = await supabase.storage
      .from('contracts')
      .upload(storagePath, optimized.file, { upsert: true, contentType: optimized.contentType });

    if (uploadError) throw new Error(`Falha no upload da foto: ${uploadError.message}`);

    const stalePaths = buildAvatarCleanupPaths(folder, employeeId, storagePath, previousPhotoUrl);
    if (stalePaths.length > 0) {
      try {
        const { error: removeError } = await supabase.storage.from('contracts').remove(stalePaths);
        if (removeError) {
          console.warn('[PeopleService] Falha ao limpar avatares antigos:', removeError.message);
        }
      } catch (err) {
        console.warn('[PeopleService] Exceção ao limpar avatares antigos:', err);
      }
    }

    const { data } = await supabase.storage.from('contracts').createSignedUrl(storagePath, 315360000); // 10 years
    
    return data?.signedUrl || '';
  }

  /**
   * Salva o upload de um Aditivo/Contrato do RH para o Storage (bucket contracts)
   */
  static async uploadAdditiveFile(employeeId: string, file: File, isTestMode?: boolean): Promise<string> {
    const folder = isTestMode ? 'test' : 'production';
    const ext = file.name.split('.').pop() || 'pdf';
    const storagePath = `rh-aditivos/${folder}/${employeeId}_${Date.now()}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('contracts')
      .upload(storagePath, file, { upsert: true, contentType: file.type });

    if (uploadError) throw new Error(`Falha no upload do aditivo: ${uploadError.message}`);

    const { data } = await supabase.storage.from('contracts').createSignedUrl(storagePath, 31536000); // 1 year approx
    return data?.signedUrl || storagePath;
  }

  // --- Converters ---
  private static mapRawToProfile(raw: any): Partial<Employee> {
    const safeParseJson = (data: any) => {
      if (!data) return [];
      if (typeof data === 'string') {
        try { return JSON.parse(data); } catch { return []; }
      }
      return data;
    };

    const isPJ = resolveIsPjEmployment(raw);
    const cleanDoc = (raw.document_id || '').replace(/\D/g, '');
    const cleanResp = (raw.responsible_cpf || '').replace(/\D/g, '');

    // Identifica com fidelidade o CPF pessoal (11 dígitos) e o CNPJ corporativo (14 dígitos)
    const legitCpf = cleanResp.length === 11 
      ? raw.responsible_cpf 
      : (cleanDoc.length === 11 ? raw.document_id : (raw.metadata?.cpf || raw.metadata?.responsible_cpf || ''));

    const legitCnpj = raw.pj_type 
      ? raw.pj_type 
      : (cleanDoc.length === 14 ? raw.document_id : (raw.metadata?.cnpj || ''));

    return {
      id: raw.id,
      name: raw.full_name || raw.name,
      corporate_name: raw.corporate_name,
      responsible_name: raw.responsible_name || (isPJ ? (raw.full_name || raw.name) : undefined),
      responsible_cpf: legitCpf || raw.responsible_cpf,
      responsible_rg: raw.responsible_rg,
      // Para PJ: o CPF exibido e editado na UI deve ser o CPF pessoal do prestador (11 dígitos), nunca o CNPJ
      document_id: isPJ ? (legitCpf || (cleanDoc.length === 11 ? raw.document_id : '')) : raw.document_id,
      document_rg: raw.document_rg,
      pj_type: isPJ ? (legitCnpj || raw.pj_type) : undefined,
      linkType: (() => {
        const t = (raw.employment_type || raw.link_type || 'CLT') as string;
        if (t.toLowerCase().includes('estag') || t.toLowerCase().includes('estág')) return 'Estagiário';
        return t as any;
      })(),
      company: normalizeCompanyName(raw.company),
      remuneration: parseFloat(String(raw.remuneration)) || 0,
      remuneration_fixed: (raw.remuneration_fixed !== undefined && raw.remuneration_fixed !== null && Number(raw.remuneration_fixed) > 0)
        ? parseFloat(String(raw.remuneration_fixed))
        : (parseFloat(String(raw.remuneration)) || 0),
      remuneration_bonus: raw.remuneration_bonus ? parseFloat(String(raw.remuneration_bonus)) : 0,
      remuneration_commission: raw.remuneration_commission ? parseFloat(String(raw.remuneration_commission)) : 0,
      remuneration_connectivity: raw.remuneration_connectivity ? parseFloat(String(raw.remuneration_connectivity)) : (raw.metadata?.remuneration_connectivity ? parseFloat(String(raw.metadata.remuneration_connectivity)) : 0),
      remuneration_incentives: raw.remuneration_incentives ? parseFloat(String(raw.remuneration_incentives)) : (raw.metadata?.remuneration_incentives ? parseFloat(String(raw.metadata.remuneration_incentives)) : 0),
      totalTaken: raw.loan_amount ? parseFloat(String(raw.loan_amount)) : 0,
      balance: raw.loan_amount ? parseFloat(String(raw.loan_amount)) : 0,
      status: raw.status || (raw.active ? 'Ativo' : 'Inativo'),
      created_at: raw.created_at,
      
      // Novos campos RH
      job_role: !raw.job_role ? raw.job_role : (isPJ ? formatPjRole(raw.job_role) : raw.job_role),
      department: raw.department,
      department_start_date: raw.department_start_date || '',
      commission_plan: raw.commission_plan || '',
      
      // Endereço
      // Dados de Endereço (com fallback para endereço CNPJ/Metadata de PJ/Credenciados)
      zip_code: raw.zip_code || raw.cnpj_zip_code || raw.metadata?.zip_code || raw.metadata?.cep || '',
      street: raw.street || raw.cnpj_street || raw.metadata?.street || raw.metadata?.logradouro || raw.metadata?.address || '',
      number: raw.number || raw.cnpj_number || raw.metadata?.number || raw.metadata?.numero || '',
      neighborhood: raw.neighborhood || raw.cnpj_neighborhood || raw.metadata?.neighborhood || raw.metadata?.bairro || '',
      city: raw.city || raw.cnpj_city || raw.metadata?.city || raw.metadata?.cidade || '',
      state: raw.state || raw.cnpj_state || raw.metadata?.state || raw.metadata?.uf || '',
      complement: raw.complement || raw.cnpj_complement || raw.metadata?.complement || '',

      // Novos campos RH v3
      is_outsourced: raw.is_outsourced,
      service_location: raw.service_location,
      tax_regime: raw.tax_regime,
      cnpj_zip_code: raw.cnpj_zip_code,
      cnpj_street: raw.cnpj_street,
      cnpj_number: raw.cnpj_number,
      cnpj_complement: raw.cnpj_complement,
      cnpj_neighborhood: raw.cnpj_neighborhood,
      cnpj_city: raw.cnpj_city,
      cnpj_state: raw.cnpj_state,
      executive_summary: raw.executive_summary,
      executive_link: raw.executive_link,
      
      // Contato
      email: raw.email,
      phone: raw.phone,
      phone_professional: raw.phone_professional,
      email_professional: raw.email_professional,
      pix_key: raw.pix_key,
      emergency_contact_name: raw.emergency_contact_name,
      emergency_contact_phone: raw.emergency_contact_phone,
      
      // Dados Auxiliares
      children_data: safeParseJson(raw.children_data),
      education_data: safeParseJson(raw.education_data),
      
      photo_url: raw.photo_url || raw.avatar_url,
      contract_expiry_date: raw.contract_expiry_date || '',
      start_date: raw.start_date || '',
      resignation_date: raw.resignation_date || '',
      status_start_date: raw.status_start_date || '',
      status_end_date: raw.status_end_date || '',
      links_contratos: raw.links_contratos,
      links_aditivos: raw.links_aditivos,
      links_emprestimos: raw.links_emprestimos,
      has_invoice_glosa: raw.metadata?.has_invoice_glosa || false,
      last_raise_date: raw.metadata?.last_raise_date || null,
      last_grade_date: raw.metadata?.last_grade_date || null,
      camada: raw.metadata?.camada || raw.camada || '',
      grau: raw.metadata?.grau || raw.grau || '',
      nivel: raw.metadata?.nivel_enquadramento || raw.metadata?.nivel || raw.nivel_enquadramento || raw.nivel || '',
      nivel_enquadramento: raw.metadata?.nivel_enquadramento || raw.metadata?.nivel || raw.nivel_enquadramento || raw.nivel || '',
      pbId: raw.metadata?.pbId || raw.metadata?.pb_id || '',
      entityType: raw.metadata?.entityType || raw.metadata?.entity_type || undefined,
      relationshipNature: raw.metadata?.relationshipNature || raw.metadata?.relationship_nature || 
        ((raw.employment_type || raw.link_type) === 'PJ' || (raw.employment_type || raw.link_type) === 'MEI' ? 'pj_specialized' : ((raw.employment_type || raw.link_type) ? 'clt_internal' : undefined)),
      relationships: Array.isArray(raw.metadata?.relationships) ? raw.metadata.relationships : [],
      aiAgents: Array.isArray(raw.metadata?.aiAgents || raw.metadata?.ai_agents) ? (raw.metadata.aiAgents || raw.metadata.ai_agents) : [],
      permissions: Array.isArray(raw.metadata?.permissions) ? raw.metadata.permissions : [],
      system_accesses: Array.isArray(raw.metadata?.system_accesses || raw.metadata?.systemAccesses) ? (raw.metadata.system_accesses || raw.metadata.systemAccesses) : [],
      temporaryDelegations: Array.isArray(raw.metadata?.temporaryDelegations || raw.metadata?.temporary_delegations) ? (raw.metadata.temporaryDelegations || raw.metadata.temporary_delegations) : [],
      linked_previous_employee_id: raw.metadata?.linked_previous_employee_id || raw.metadata?.linkedPreviousEmployeeId || undefined,
      is_unified_history: raw.metadata?.is_unified_history ?? raw.metadata?.isUnifiedHistory ?? true,
      bpr_monthly_scores: raw.metadata?.bpr_monthly_scores || raw.bpr_monthly_scores || undefined,
      bpr_monthly_proofs: raw.metadata?.bpr_monthly_proofs || raw.bpr_monthly_proofs || undefined,
      metadata: raw.metadata || {}
    };
  }

  private static mapProfileToRaw(profile: Partial<Employee>): any {
    const isPJ = resolveIsPjEmployment(profile);
    const cleanDoc = (profile.document_id || '').replace(/\D/g, '');
    const cleanResp = (profile.responsible_cpf || '').replace(/\D/g, '');
    const cleanCnpj = (profile.pj_type || '').replace(/\D/g, '');

    const personalCpf = cleanResp.length === 11 
      ? profile.responsible_cpf 
      : (cleanDoc.length === 11 ? profile.document_id : (profile.metadata?.cpf || ''));

    const corporateCnpj = cleanCnpj.length === 14 
      ? profile.pj_type 
      : (cleanDoc.length === 14 ? profile.document_id : (profile.metadata?.cnpj || ''));

    // Resolução do document_id para persistência no Supabase:
    // Para PJ, usa o CNPJ (14 dígitos) se disponível para evitar colisão na constraint única (employees_document_id_key)
    // caso o colaborador já possua vínculo CLT/Estágio anterior no banco com o mesmo CPF.
    const resolvedDbDocumentId = isPJ
      ? (corporateCnpj || (cleanDoc.length === 14 ? profile.document_id : (personalCpf || profile.document_id)))
      : (personalCpf || profile.document_id);

    return {
      id: profile.id,
      full_name: profile.name,
      corporate_name: profile.corporate_name,
      responsible_name: profile.responsible_name,
      responsible_cpf: personalCpf || profile.responsible_cpf,
      responsible_rg: profile.responsible_rg,
      document_id: resolvedDbDocumentId,
      document_rg: profile.document_rg,
      pj_type: isPJ ? (corporateCnpj || profile.pj_type) : null,
      employment_type: profile.linkType,
      company: normalizeCompanyName(profile.company),
      remuneration: (profile.remuneration_fixed || 0) + (profile.remuneration_bonus || 0) + (profile.remuneration_commission || 0) + (profile.remuneration_connectivity || 0) + (profile.remuneration_incentives || 0),
      remuneration_fixed: profile.remuneration_fixed || 0,
      remuneration_bonus: profile.remuneration_bonus || 0,
      remuneration_commission: profile.remuneration_commission || 0,
      status: profile.status,
      
      // Novos campos RH
      job_role: !profile.job_role ? profile.job_role : (isPJ ? formatPjRole(profile.job_role) : profile.job_role.trim()),
      department: profile.department,
      nivel: profile.nivel || profile.camada || '',
      department_start_date: profile.department_start_date && profile.department_start_date.trim() !== '' ? profile.department_start_date : null,
      commission_plan: profile.commission_plan || '',
      
      zip_code: profile.zip_code,
      street: profile.street,
      number: profile.number,
      neighborhood: profile.neighborhood,
      city: profile.city,
      state: profile.state,
      complement: profile.complement,
      
      email: profile.email,
      phone: profile.phone,
      phone_professional: profile.phone_professional,
      email_professional: profile.email_professional,
      pix_key: profile.pix_key,
      emergency_contact_name: profile.emergency_contact_name,
      emergency_contact_phone: profile.emergency_contact_phone,
      
      children_data: profile.children_data,
      education_data: profile.education_data,
      
      photo_url: profile.photo_url,
      contract_expiry_date: profile.contract_expiry_date && profile.contract_expiry_date.trim() !== '' ? profile.contract_expiry_date : null,
      start_date: profile.start_date && profile.start_date.trim() !== '' ? profile.start_date : null,
      resignation_date: profile.resignation_date && profile.resignation_date.trim() !== '' ? profile.resignation_date : null,
      status_start_date: profile.status_start_date && profile.status_start_date.trim() !== '' ? profile.status_start_date : null,
      status_end_date: profile.status_end_date && profile.status_end_date.trim() !== '' ? profile.status_end_date : null,
      links_contratos: profile.links_contratos,
      links_aditivos: profile.links_aditivos,
      links_emprestimos: profile.links_emprestimos,

      // Novos campos RH v3
      is_outsourced: profile.is_outsourced || false,
      service_location: profile.service_location || '',
      tax_regime: profile.tax_regime || '',
      cnpj_zip_code: profile.cnpj_zip_code || '',
      cnpj_street: profile.cnpj_street || '',
      cnpj_number: profile.cnpj_number || '',
      cnpj_complement: profile.cnpj_complement || '',
      cnpj_neighborhood: profile.cnpj_neighborhood || '',
      cnpj_city: profile.cnpj_city || '',
      cnpj_state: profile.cnpj_state || '',
      executive_summary: profile.executive_summary || '',
      executive_link: profile.executive_link || '',
      metadata: mergePeopleMetadata(profile.metadata, {
        pbId: profile.pbId,
        entityType: inferEntityType(profile),
        relationshipNature: profile.relationshipNature,
        aiAgents: profile.aiAgents,
        permissions: profile.permissions,
        system_accesses: profile.system_accesses || profile.metadata?.system_accesses || [],
        temporaryDelegations: profile.temporaryDelegations,
        relationships: profile.relationships,
        has_invoice_glosa: profile.has_invoice_glosa || false,
        last_raise_date: profile.last_raise_date || null,
        last_grade_date: profile.last_grade_date || null,
        camada: profile.camada || '',
        grau: profile.grau || '',
        nivel: profile.nivel || profile.nivel_enquadramento || '',
        nivel_enquadramento: profile.nivel_enquadramento || profile.nivel || '',
        remuneration_connectivity: profile.remuneration_connectivity || 0,
        remuneration_incentives: profile.remuneration_incentives || 0,
        linked_previous_employee_id: profile.linked_previous_employee_id || undefined,
        is_unified_history: profile.is_unified_history !== false,
        bpr_monthly_scores: profile.bpr_monthly_scores || profile.metadata?.bpr_monthly_scores || undefined,
        bpr_monthly_proofs: profile.bpr_monthly_proofs || profile.metadata?.bpr_monthly_proofs || undefined
      })
    };
  }

  static capitalizeWords(str: string): string {
    return str
      .trim()
      .split(/\s+/)
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  }
}

