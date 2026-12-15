import type { Metadata } from 'next';
import { APP_VERSION } from '@/version';

export const metadata: Metadata = {
  title: `Terceirização | Gestão CLT & Repasses | Mar Brasil ${APP_VERSION}`,
  description:
    'Módulo independente para gestão e apuração de mão de obra terceirizada exclusivamente CLT, benefícios VA/VT, repasses financeiros e auditoria.',
  robots: 'noindex, nofollow',
};

export default function TerceirizacaoLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
