import React from 'react';
import { cn } from '@/lib/utils';

/**
 * Container padrão obrigatório para TODAS as telas internas do CliniCare OS.
 * Garante largura cheia (`w-full`), espaçamento vertical e respiro inferior uniformes.
 */
export function PageContainer({ children, className }) {
  return (
    <div className={cn('w-full space-y-6 pb-12', className)}>
      {children}
    </div>
  );
}
