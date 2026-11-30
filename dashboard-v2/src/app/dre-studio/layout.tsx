import type { Metadata } from 'next';
import { APP_VERSION } from '@/version';

export const metadata: Metadata = {
  title: `DRE Studio | Mar Brasil ${APP_VERSION}`,
  description: 'DRE Unificado com regime Competência, Caixa e Previsão, conciliação real Omie e análise interativa.',
};

export default function DreStudioLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
