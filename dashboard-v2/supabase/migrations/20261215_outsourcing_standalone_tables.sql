-- ==============================================================================
-- MIGRAÇÃO: TABELAS RELACIONAIS DEDICADAS DO MÓDULO INDEPENDENTE TERCEIRIZAÇÃO
-- Versão: v.02.64.35
-- Data: 2026-12-15
-- Objetivo:
--   1. Criar tabelas relacionais dedicadas (outsourcing_competences,
--      outsourcing_items e outsourcing_repasses) com restrição estrita que
--      impede vínculos PJ/MEI em outsourcing_items.
--   2. Realizar backfill idempotente a partir de __SYSTEM_GLOBAL_CONFIG__
--      sem remover nem sobrescrever os metadados existentes no JSON legado.
--   3. Habilitar RLS e índices de consulta por competência e colaborador.
-- ==============================================================================

BEGIN;

-- 1. Cabeçalho da competência de Terceirização
CREATE TABLE IF NOT EXISTS public.outsourcing_competences (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  competencia            TEXT NOT NULL,
  is_test                BOOLEAN NOT NULL DEFAULT FALSE,
  tax_input_mode         TEXT NOT NULL DEFAULT 'rate' CHECK (tax_input_mode IN ('rate', 'amount')),
  tax_rate               NUMERIC(8,4) NOT NULL DEFAULT 5.0,
  tax_fixed_amount       NUMERIC(12,2) NOT NULL DEFAULT 0,
  admin_fee_mode         TEXT NOT NULL DEFAULT 'rate' CHECK (admin_fee_mode IN ('rate', 'amount')),
  admin_fee_rate         NUMERIC(8,4) NOT NULL DEFAULT 10.0,
  admin_fee_fixed_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  custom_columns         JSONB NOT NULL DEFAULT '[]'::jsonb,
  saved_at               TIMESTAMPTZ,
  last_people_sync_at    TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_outsourcing_competences_comp_test UNIQUE (competencia, is_test)
);

CREATE INDEX IF NOT EXISTS idx_outsourcing_competences_comp
  ON public.outsourcing_competences (competencia DESC, is_test);

-- 2. Itens por colaborador (Exclusivo CLT; preserva Estágio legado histórico e bloqueia PJ/MEI)
CREATE TABLE IF NOT EXISTS public.outsourcing_items (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  competence_id      UUID NOT NULL REFERENCES public.outsourcing_competences(id) ON DELETE CASCADE,
  external_row_id    TEXT,
  employee_id        UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  name               TEXT NOT NULL,
  location           TEXT NOT NULL DEFAULT 'Matriz',
  employee_type      TEXT NOT NULL DEFAULT 'CLT'
                     CHECK (upper(btrim(employee_type)) NOT IN ('PJ', 'MEI', 'PJ-MEI', 'PJ_MEI', 'PJ-SIMPLES', 'PRESTADOR')),
  is_manual          BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order         INTEGER NOT NULL DEFAULT 0,
  valor_bruto        NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_desconto     NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_liquido      NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_bonus        NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_comissao     NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_ajuda_custo  NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_vr           NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_vt           NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_seguro       NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_fgts         NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_gps          NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_dec_terceiro NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_ferias       NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_outros       NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_emprestimo   NUMERIC(12,2) NOT NULL DEFAULT 0,
  custom_values      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_outsourcing_items_competence
  ON public.outsourcing_items (competence_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_outsourcing_items_employee
  ON public.outsourcing_items (employee_id)
  WHERE employee_id IS NOT NULL;

-- 3. Repasses bancários por competência
CREATE TABLE IF NOT EXISTS public.outsourcing_repasses (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  competence_id      UUID REFERENCES public.outsourcing_competences(id) ON DELETE CASCADE,
  external_repass_id TEXT,
  competencia        TEXT NOT NULL,
  date               DATE NOT NULL,
  bank               TEXT NOT NULL DEFAULT 'Omie.Cash',
  amount             NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes              TEXT NOT NULL DEFAULT '',
  is_test            BOOLEAN NOT NULL DEFAULT FALSE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_outsourcing_repasses_comp_test
  ON public.outsourcing_repasses (competencia, is_test, date);

CREATE INDEX IF NOT EXISTS idx_outsourcing_repasses_competence
  ON public.outsourcing_repasses (competence_id);

-- 4. Políticas RLS compatíveis com o portal interno
ALTER TABLE public.outsourcing_competences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outsourcing_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outsourcing_repasses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Acesso portal outsourcing_competences" ON public.outsourcing_competences;
CREATE POLICY "Acesso portal outsourcing_competences"
  ON public.outsourcing_competences
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso portal outsourcing_items" ON public.outsourcing_items;
CREATE POLICY "Acesso portal outsourcing_items"
  ON public.outsourcing_items
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso portal outsourcing_repasses" ON public.outsourcing_repasses;
CREATE POLICY "Acesso portal outsourcing_repasses"
  ON public.outsourcing_repasses
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- 5. Backfill idempotente a partir de __SYSTEM_GLOBAL_CONFIG__.metadata.outsourcing_configs
--    Preserva 100% do registro original em employees.__SYSTEM_GLOBAL_CONFIG__.
DO $$
DECLARE
  v_configs JSONB;
  v_comp_key TEXT;
  v_cfg JSONB;
  v_comp_id UUID;
  v_is_test BOOLEAN;
  v_row JSONB;
  v_idx INTEGER;
  v_emp_type TEXT;
  v_emp_uuid UUID;
  v_rep JSONB;
BEGIN
  SELECT metadata -> 'outsourcing_configs'
    INTO v_configs
    FROM public.employees
   WHERE full_name = '__SYSTEM_GLOBAL_CONFIG__'
   LIMIT 1;

  IF v_configs IS NULL OR jsonb_typeof(v_configs) <> 'object' THEN
    RETURN;
  END IF;

  FOR v_comp_key, v_cfg IN SELECT key, value FROM jsonb_each(v_configs)
  LOOP
    IF v_comp_key !~ '^\d{4}-\d{2}' THEN
      CONTINUE;
    END IF;

    v_is_test := COALESCE((v_cfg ->> 'is_test')::boolean, false);

    INSERT INTO public.outsourcing_competences (
      competencia,
      is_test,
      tax_input_mode,
      tax_rate,
      tax_fixed_amount,
      admin_fee_mode,
      admin_fee_rate,
      admin_fee_fixed_amount,
      custom_columns,
      saved_at,
      last_people_sync_at
    )
    VALUES (
      left(v_comp_key, 7),
      v_is_test,
      CASE WHEN v_cfg ->> 'taxInputMode' = 'amount' THEN 'amount' ELSE 'rate' END,
      COALESCE((v_cfg ->> 'taxRate')::numeric, 5.0),
      COALESCE((v_cfg ->> 'taxFixedAmount')::numeric, 0),
      CASE WHEN v_cfg ->> 'adminFeeMode' = 'amount' THEN 'amount' ELSE 'rate' END,
      COALESCE((v_cfg ->> 'adminFeeRate')::numeric, 10.0),
      COALESCE((v_cfg ->> 'adminFeeFixedAmount')::numeric, 0),
      COALESCE(v_cfg -> 'customColumns', '[]'::jsonb),
      NULLIF(v_cfg ->> 'saved_at', '')::timestamptz,
      NULLIF(v_cfg ->> 'last_people_sync_at', '')::timestamptz
    )
    ON CONFLICT (competencia, is_test) DO UPDATE
      SET tax_input_mode         = EXCLUDED.tax_input_mode,
          tax_rate               = EXCLUDED.tax_rate,
          tax_fixed_amount       = EXCLUDED.tax_fixed_amount,
          admin_fee_mode         = EXCLUDED.admin_fee_mode,
          admin_fee_rate         = EXCLUDED.admin_fee_rate,
          admin_fee_fixed_amount = EXCLUDED.admin_fee_fixed_amount,
          custom_columns         = EXCLUDED.custom_columns,
          saved_at               = COALESCE(EXCLUDED.saved_at, public.outsourcing_competences.saved_at),
          last_people_sync_at    = COALESCE(EXCLUDED.last_people_sync_at, public.outsourcing_competences.last_people_sync_at),
          updated_at             = timezone('utc'::text, now())
    RETURNING id INTO v_comp_id;

    -- Popula itens apenas se a competência ainda não possuir itens gravados
    IF NOT EXISTS (SELECT 1 FROM public.outsourcing_items WHERE competence_id = v_comp_id) THEN
      v_idx := 0;
      FOR v_row IN SELECT value FROM jsonb_array_elements(COALESCE(v_cfg -> 'rows', '[]'::jsonb))
      LOOP
        v_emp_type := COALESCE(NULLIF(btrim(v_row ->> 'employeeType'), ''), 'CLT');
        -- Bloqueia qualquer eventual registro PJ/MEI
        IF upper(v_emp_type) IN ('PJ', 'MEI', 'PJ-MEI', 'PJ_MEI', 'PJ-SIMPLES', 'PRESTADOR') THEN
          CONTINUE;
        END IF;

        v_emp_uuid := NULL;
        IF COALESCE(v_row ->> 'employeeId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          SELECT id INTO v_emp_uuid FROM public.employees WHERE id = (v_row ->> 'employeeId')::uuid LIMIT 1;
        END IF;

        INSERT INTO public.outsourcing_items (
          competence_id, external_row_id, employee_id, name, location, employee_type, is_manual, sort_order,
          valor_bruto, valor_desconto, valor_liquido, valor_bonus, valor_comissao, valor_ajuda_custo,
          valor_vr, valor_vt, valor_seguro, valor_fgts, valor_gps, valor_dec_terceiro, valor_ferias,
          valor_outros, valor_emprestimo, custom_values
        )
        VALUES (
          v_comp_id,
          v_row ->> 'id',
          v_emp_uuid,
          COALESCE(NULLIF(v_row ->> 'name', ''), 'Colaborador CLT'),
          COALESCE(NULLIF(v_row ->> 'location', ''), 'Matriz'),
          CASE WHEN v_emp_type = 'Estagio' THEN 'Estagio' WHEN v_emp_type = 'Outro' THEN 'Outro' ELSE 'CLT' END,
          COALESCE((v_row ->> 'isManual')::boolean, false),
          v_idx,
          COALESCE((v_row ->> 'valorBruto')::numeric, 0),
          COALESCE((v_row ->> 'valorDesconto')::numeric, 0),
          COALESCE((v_row ->> 'valorLiquido')::numeric, 0),
          COALESCE((v_row ->> 'valorBonus')::numeric, 0),
          COALESCE((v_row ->> 'valorComissao')::numeric, 0),
          COALESCE((v_row ->> 'valorAjudaCusto')::numeric, 0),
          COALESCE((v_row ->> 'valorVR')::numeric, 0),
          COALESCE((v_row ->> 'valorVT')::numeric, 0),
          COALESCE((v_row ->> 'valorSeguro')::numeric, 0),
          COALESCE((v_row ->> 'valorFGTS')::numeric, 0),
          COALESCE((v_row ->> 'valorGPS')::numeric, 0),
          COALESCE((v_row ->> 'valorDecTerceiro')::numeric, 0),
          COALESCE((v_row ->> 'valorFerias')::numeric, 0),
          COALESCE((v_row ->> 'valorOutros')::numeric, 0),
          COALESCE((v_row ->> 'valorEmprestimo')::numeric, 0),
          COALESCE(v_row -> 'customValues', '{}'::jsonb)
        );
        v_idx := v_idx + 1;
      END LOOP;
    END IF;

    -- Popula repasses apenas se a competência ainda não possuir repasses gravados
    IF NOT EXISTS (SELECT 1 FROM public.outsourcing_repasses WHERE competence_id = v_comp_id) THEN
      FOR v_rep IN SELECT value FROM jsonb_array_elements(COALESCE(v_cfg -> 'repassLines', '[]'::jsonb))
      LOOP
        INSERT INTO public.outsourcing_repasses (
          competence_id, external_repass_id, competencia, date, bank, amount, notes, is_test
        )
        VALUES (
          v_comp_id,
          v_rep ->> 'id',
          left(v_comp_key, 7),
          COALESCE(NULLIF(left(v_rep ->> 'date', 10), '')::date, CURRENT_DATE),
          COALESCE(NULLIF(v_rep ->> 'bank', ''), 'Omie.Cash'),
          COALESCE((v_rep ->> 'amount')::numeric, 0),
          COALESCE(v_rep ->> 'notes', ''),
          v_is_test
        );
      END LOOP;
    END IF;
  END LOOP;
END $$;

-- 6. Grants explícitos para exposição imediata na Data API (PostgREST)
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.outsourcing_competences, public.outsourcing_items, public.outsourcing_repasses
  TO anon, authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
