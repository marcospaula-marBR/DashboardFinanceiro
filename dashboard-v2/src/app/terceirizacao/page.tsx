"use client";

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { OutsourcingWorkspace } from '@/components/terceirizacao/OutsourcingWorkspace';

function TerceirizacaoPageInner() {
  const searchParams = useSearchParams();
  const compParam = searchParams.get('comp') || undefined;
  const tabRaw = searchParams.get('tab');
  const initialTab =
    tabRaw === 'summary' || tabRaw === 'settlement' || tabRaw === 'audit'
      ? tabRaw
      : 'main';
  const isTestMode = searchParams.get('test') === '1';

  return (
    <OutsourcingWorkspace
      initialCompetencia={compParam}
      initialTab={initialTab}
      initialTestMode={isTestMode}
    />
  );
}

export default function TerceirizacaoPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center text-xs font-bold text-slate-400 uppercase tracking-widest">
          Carregando Terceirização...
        </div>
      }
    >
      <TerceirizacaoPageInner />
    </Suspense>
  );
}
