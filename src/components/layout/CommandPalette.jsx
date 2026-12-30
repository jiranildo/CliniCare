import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { useAccessibleProducts } from '@/lib/use-accessible-products';
import { DynamicIcon } from './DynamicIcon';
import { Modal } from '@/components/common/Modal';

export function CommandPalette({ open, onClose }) {
  const navigate = useNavigate();
  const accessibleProducts = useAccessibleProducts();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const items = useMemo(() => {
    const all = accessibleProducts.flatMap((prod) =>
      prod.items.map((item) => ({
        ...item,
        productId: prod.id,
        productTitle: prod.shortTitle || prod.title,
      }))
    );
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q) ||
        i.productTitle.toLowerCase().includes(q)
    );
  }, [accessibleProducts, query]);

  if (!open) return null;

  const handleGo = (href) => {
    onClose();
    if (href) navigate(href);
  };

  return (
    <Modal
      aoFechar={onClose}
      fecharAoClicarFora
      confirmarAoDescartar={false}
      rotulo="Busca global"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] p-4 bg-slate-950/50 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100">
          <Search className="w-4 h-4 text-slate-400 flex-shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ir para tela ou funcionalidade... (ex: Agenda, Pacientes, Permissões)"
            className="flex-1 text-sm text-slate-800 placeholder-slate-400 focus:outline-none bg-transparent"
          />
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
            ESC
          </kbd>
        </div>

        <div className="max-h-[380px] overflow-y-auto rolagem-suave p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Nenhuma tela acessível encontrada para &quot;{query}&quot;.
            </div>
          ) : (
            items.map((item) => (
              <button
                key={`${item.productId}-${item.id}`}
                type="button"
                onClick={() => handleGo(item.href)}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-primary-50 text-left transition-colors group"
              >
                <div
                  className={`w-9 h-9 rounded-lg bg-gradient-to-br ${item.colorClass} text-white flex items-center justify-center flex-shrink-0`}
                >
                  <DynamicIcon name={item.iconName} className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-slate-800 group-hover:text-[#1B365D] truncate">
                    {item.label}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {item.productTitle} — {item.description}
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-[#1B365D] flex-shrink-0" />
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
          <span>Filtrado automaticamente pelas suas permissões</span>
          <span className="font-mono text-[10px]">Ctrl/⌘ + K</span>
        </div>
      </div>
    </Modal>
  );
}
