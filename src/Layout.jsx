import React from 'react';
import { AppShell } from '@/components/layout/AppShell';

/**
 * Layout raiz do CliniCare OS (sem sidebar — padrão RARUS OS).
 */
export default function Layout({ children }) {
  return <AppShell>{children}</AppShell>;
}
