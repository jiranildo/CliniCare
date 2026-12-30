import React from 'react';
import { Search, Grid3x3, List } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

export default function ViewHeader({
  searchTerm,
  onSearchChange,
  placeholder = 'Filtrar itens...',
  viewMode,
  onViewModeChange,
  children,
}) {
  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 p-4 md:p-5">
      <div className="flex flex-col md:flex-row gap-4 justify-between items-start md:items-center">
        <div className="relative flex-1 max-w-md w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
          <Input
            placeholder={placeholder}
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            className="pl-9 bg-slate-50/70 border-slate-200 rounded-xl focus-visible:ring-[#1B365D]/20 focus-visible:border-[#1B365D]"
          />
        </div>

        <Tabs value={viewMode} onValueChange={onViewModeChange}>
          <TabsList className="bg-slate-100 rounded-xl">
            <TabsTrigger value="cards" className="gap-2 rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#1B365D]">
              <Grid3x3 className="w-4 h-4" />
              Cards
            </TabsTrigger>
            <TabsTrigger value="lista" className="gap-2 rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#1B365D]">
              <List className="w-4 h-4" />
              Lista
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {children && <div className="mt-4 pt-4 border-t border-slate-100">{children}</div>}
    </div>
  );
}
