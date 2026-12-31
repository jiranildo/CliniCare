# CliniCare OS — Design Specification

Baseado no **RARUS OS Design System**, adaptado para gestão clínica.

## Paleta Oficial
- **Primary (Navy Blue):** `#1B365D` (hover `#152c4e`, deep `#0a1628`, surface `#f0f4fa` / `#e1e9f5`)
- **Secondary (Gold):** `#C5A059` (hover `#b4914c`, surface `#fbf9f4` / `#f5ecd8`)
- **Accents:** Purple `#8b5cf6`, Green `#10b981`, Orange `#f97316`
- **Neutrals:** Background `#f8fafc`, Cards `#ffffff`, Border `#e2e8f0`, Text `#0f172a` / `#1e293b`

## Arquitetura de Tela (Sem Sidebar)
Todas as rotas internas são renderizadas dentro do `AppShell`:
1. **Header fixo (`68px`):** Logo CliniCare Health OS + divisor + botão `Início` + seletor `PRODUTO` + busca global (`Ctrl/⌘ + K`) + bloco do usuário + alterar senha + sair.
2. **BreadcrumbBar:** botão `← Voltar` + caminho `Início > Módulo > Tela`.
3. **Área `<main>`:** rolável, largura cheia (`w-full`), padding `p-4 md:p-6 lg:p-8`.
4. **BarraDoCelular:** navegação rápida inferior no mobile.

## Modelo Obrigatório de Página (Existentes e Futuras)
- **Container:** sempre usar `<PageContainer>` (`w-full space-y-6 pb-12`).
  - **PROIBIDO** usar `max-w-3xl/4xl/5xl/6xl/7xl mx-auto` em containers raiz de páginas.
  - **PROIBIDO** duplicar `p-6 md:p-8` ou `min-h-screen bg-gradient-to-br` dentro do `<main>`.
- **Exceção:** `PainelChamada` (TV da recepção) ocupa a janela inteira, com fundo escuro e letras grandes, sem `PageContainer` nem `PageHeader`.
- **Cabeçalho:** usar `<PageHeader icon={...} title="..." description="..." actions={...} />`:
  - Card branco `rounded-2xl border border-slate-200/80 p-5`
  - Ícone `w-12 h-12 rounded-xl bg-gradient-to-br` à esquerda
  - Título em caixa alta (`text-base font-extrabold uppercase tracking-tight`) + subtítulo (`text-xs text-slate-500`)
  - Botões/filtros no slot `actions` à direita.
- **Cards:** fundo branco, `rounded-2xl`, borda `border-slate-200/80`, **sem** drop shadow pesado (flat/clean).
- **Modais:** sempre usar `<Modal>` (`src/components/common/Modal.jsx`). Clique fora não fecha formulários.
- **Grid de Launchpad/Cards:** `grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4`, com rodapé `Abrir funcionalidade ›`.

## Controle de Acesso (RBAC)
Toda nova tela deve ser registrada em **3 lugares**:
1. `src/lib/navigation-catalog.js` (módulo/card no Launchpad e seletor `PRODUTO`)
2. `src/lib/rbac/permission-catalog.js` + `src/lib/rbac/permission-groups.js` (se exigir nova permissão)
3. `src/lib/rbac/access-control.js` (`ROUTE_PERMISSIONS`)
