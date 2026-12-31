import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

const modalStack = [];
let openCount = 0;

function lockScroll() {
  openCount += 1;
  if (openCount === 1) {
    document.body.style.overflow = 'hidden';
  }
}

function unlockScroll() {
  openCount = Math.max(0, openCount - 1);
  if (openCount === 0) {
    document.body.style.overflow = '';
  }
}

function getFocusable(container) {
  return Array.from(
    container.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

/**
 * Modal padrão do sistema (espelhando o `<Modal>` do RARUS OS):
 * - Portal para document.body (nunca herda estilos de tabelas/cards)
 * - Fecha apenas o modal do topo com Escape
 * - Foco preso e devolvido ao elemento anterior
 * - Clique fora NÃO fecha por padrão (evita perder dados digitados)
 */
export function Modal({
  aoFechar,
  className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]',
  fecharAoClicarFora = false,
  confirmarAoDescartar = true,
  rotulo,
  papel = 'dialog',
  children,
}) {
  const rootRef = useRef(null);
  const dirtyRef = useRef(false);
  const onCloseRef = useRef(aoFechar);
  onCloseRef.current = aoFechar;
  const titleId = useId();

  const tryClose = () => {
    if (confirmarAoDescartar && dirtyRef.current) {
      const ok = window.confirm('Descartar o que foi preenchido?');
      if (!ok) return;
    }
    onCloseRef.current?.();
  };
  const tryCloseRef = useRef(tryClose);
  tryCloseRef.current = tryClose;

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const id = `${Date.now()}-${Math.random()}`;
    modalStack.push(id);
    lockScroll();
    const prevFocus = document.activeElement;

    if (!rotulo) {
      const heading = el.querySelector('h1, h2, h3, h4');
      if (heading) {
        if (!heading.id) heading.id = titleId;
        el.setAttribute('aria-labelledby', heading.id);
      }
    }

    const focusables = getFocusable(el);
    const initial =
      el.querySelector('[autofocus], [data-autofocus]') ||
      focusables.find((f) => /^(INPUT|SELECT|TEXTAREA)$/.test(f.tagName)) ||
      focusables[0];
    (initial || el).focus({ preventScroll: true });

    const markDirty = () => {
      dirtyRef.current = true;
    };
    el.addEventListener('input', markDirty);
    el.addEventListener('change', markDirty);

    const onKeyDown = (e) => {
      if (modalStack[modalStack.length - 1] !== id) return;
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        tryCloseRef.current();
        return;
      }
      if (e.key === 'Tab') {
        const list = getFocusable(el);
        if (!list.length) {
          e.preventDefault();
          el.focus();
          return;
        }
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('input', markDirty);
      el.removeEventListener('change', markDirty);
      const idx = modalStack.indexOf(id);
      if (idx !== -1) modalStack.splice(idx, 1);
      unlockScroll();
      if (prevFocus && document.contains(prevFocus) && typeof prevFocus.focus === 'function') {
        prevFocus.focus({ preventScroll: true });
      }
    };
  }, [rotulo, titleId]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={rootRef}
      role={papel}
      aria-modal="true"
      aria-label={rotulo}
      tabIndex={-1}
      className={`${className} outline-none`}
      onMouseDown={(e) => {
        if (fecharAoClicarFora && e.target === e.currentTarget) tryClose();
      }}
    >
      {children}
    </div>,
    document.body
  );
}
