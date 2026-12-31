import React, { useEffect, useState } from 'react';
import { Header } from './Header';
import { BreadcrumbBar } from './BreadcrumbBar';
import { CommandPalette } from './CommandPalette';
import { BarraDoCelular } from './BarraDoCelular';
import { AvisoAssinatura } from './AvisoAssinatura';
import { FaixaSuporte } from './FaixaSuporte';

/**
 * Shell principal no padrão RARUS OS (sem sidebar):
 * Header (64px) -> BreadcrumbBar -> área principal rolável -> BarraDoCelular -> CommandPalette (Ctrl+K).
 */
export function AppShell({ children }) {
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex flex-col h-dvh md:h-screen bg-background overflow-hidden w-full">
      <FaixaSuporte />
      <AvisoAssinatura />
      <div className="shrink-0">
        <Header onOpenSearch={() => setPaletteOpen(true)} />
      </div>
      <div className="shrink-0 hidden md:block">
        <BreadcrumbBar />
      </div>
      <main className="flex-1 overflow-y-auto rolagem-suave w-full p-4 md:p-6 lg:p-8">
        {children}
      </main>
      <BarraDoCelular />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
