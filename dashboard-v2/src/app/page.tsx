import type { Metadata } from "next";
import Link from "next/link";
import styles from "./page.module.css";
import { APP_VERSION } from "@/version";
import { VersionBadge } from "@/components/layout/VersionBadge";
import {
  TrendingUp,
  CreditCard,
  ShieldCheck,
  Users,
  Building2,
  Landmark,
  WalletCards,
  Tv,
  CheckSquare,
  Layers
} from "lucide-react";

export const metadata: Metadata = {
  title: `Mar Brasil | Portal Financeiro ${APP_VERSION}`,
  description: "Portal de Gestão Inteligente",
};

const SATELLITES = [
  { href: "/minhas-atividades", icon: CheckSquare, title: "Portal da Equipe", sub: "Minhas Atividades & Notificações" },
  { href: "/lousa-operacional", icon: Tv, title: "Lousa Operacional", sub: "War Room Modo TV" },
  { href: "/dre-studio", icon: Layers, title: "DRE Studio", sub: "Unificado • Interativo • Conciliação" },
  { href: "/dre", icon: TrendingUp, title: "DRE Gerencial", sub: "Visão Financeira" },
  { href: "/dre-painel", icon: TrendingUp, title: "DRE Multivisão", sub: "Competência • Caixa • Previsão" },
  { href: "/dre-caixa", icon: WalletCards, title: "DRE-Caixa", sub: "Regime de Pagamentos" },
  { href: "/parcelamentos.html", icon: CreditCard, title: "Parcelamentos", sub: "Controle de Dívidas" },
  { href: "/people", icon: Users, title: "People", sub: "Gestão Cockpit RH" },
  { href: "/terceirizacao", icon: Building2, title: "Terceirização", sub: "Gestão CLT & Repasses" },
  { href: "/seguros", icon: ShieldCheck, title: "Seguros", sub: "Gestão de Apólices" },
  { href: "/mutuos.html", icon: Landmark, title: "Mútuos & Dividendos", sub: "Transferências" },
  { href: "/clara", icon: CreditCard, title: "Clara → Omie", sub: "Cartões & Comprovantes" },
];

export default function LandingPage() {
  return (
    <div className={styles.pageContainer}>

      {/* ── DESKTOP: Orbital Scene ─────────────────────────────────── */}
      <div className={styles.scene}>
        <div className={`${styles.orbitalRing} ${styles.ring1}`}></div>
        <div className={`${styles.orbitalRing} ${styles.ring2}`}></div>

        <div className={styles.core}>
          <div className={styles.coreGlow}></div>
          <img
            src="/Logos/Mar-Brasil-sem-fundo-preto.png"
            alt="Logo Mar Brasil"
            className={styles.coreImg}
          />
        </div>

        {SATELLITES.map((sat, idx) => {
          const angle = idx * (360 / SATELLITES.length);
          const Icon = sat.icon;
          return (
            <div
              key={idx}
              className={styles.satelliteWrapper}
              style={{ '--start-angle': `${angle}deg`, animationDuration: '60s' } as React.CSSProperties}
            >
              {sat.href.endsWith(".html") ? (
                <a href={sat.href} className={styles.satellite}>
                  <Icon size={40} strokeWidth={1.5} />
                  <span>{sat.title}</span>
                  <p>{sat.sub}</p>
                </a>
              ) : (
                <Link href={sat.href} className={styles.satellite}>
                  <Icon size={40} strokeWidth={1.5} />
                  <span>{sat.title}</span>
                  <p>{sat.sub}</p>
                </Link>
              )}
            </div>
          );
        })}
      </div>

      {/* ── MOBILE: Cockpit Card Grid ──────────────────────────────── */}
      <div className={styles.mobileHeader}>
        <img src="/Logos/Mar-Brasil-sem-fundo-preto.png" alt="Logo Mar Brasil" />
        <h1>Mar Brasil</h1>
        <p>Portal de Gestão Inteligente</p>
      </div>

      <div className={styles.mobileDivider} />

      <div className={styles.mobileGrid}>
        {SATELLITES.map((sat, idx) => {
          const Icon = sat.icon;
          const card = (
            <>
              <Icon size={28} strokeWidth={1.5} />
              <span className={styles.mobileCardTitle}>{sat.title}</span>
              <span className={styles.mobileCardSub}>{sat.sub}</span>
            </>
          );
          return sat.href.endsWith(".html") ? (
            <a key={idx} href={sat.href} className={styles.mobileCard}>
              {card}
            </a>
          ) : (
            <Link key={idx} href={sat.href} className={styles.mobileCard}>
              {card}
            </Link>
          );
        })}
      </div>

      {/* ── Footer (shared) ────────────────────────────────────────── */}
      <div className={styles.hudInfo}>
        Mar Brasil<br />
        Portal de Gestão Inteligente
      </div>

      <VersionBadge className={styles.hudVersion} stripLeadingV />

    </div>
  );
}
