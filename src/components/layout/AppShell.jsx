import React from 'react';
import { Header } from './Header';
import { BreadcrumbBar } from './BreadcrumbBar';
import { BarraDoCelular } from './BarraDoCelular';
import { AvisoAssinatura } from './AvisoAssinatura';
import { FaixaSuporte } from './FaixaSuporte';

/**
 * Shell principal no padrão RARUS OS (sem sidebar):
 * Header (64px) -> BreadcrumbBar -> área principal rolável -> BarraDoCelular. A busca (Ctrl+K) fica no Header.
 */
export function AppShell({ children }) {
  return (
    <div className="flex flex-col h-dvh md:h-screen bg-background overflow-hidden w-full">
      <FaixaSuporte />
      <AvisoAssinatura />
      <div className="shrink-0">
        <Header />
      </div>
      <div className="shrink-0 hidden md:block">
        <BreadcrumbBar />
      </div>
      <main className="flex-1 overflow-y-auto rolagem-suave w-full p-4 md:p-6 lg:p-8">
        {children}
      </main>
      <BarraDoCelular />
    </div>
  );
}
