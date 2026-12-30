# CliniCare OS — Regras do Repositório

- Responda e escreva código, comentários e UI em **português do Brasil**.
- Consulte `DESIGN.md` antes de criar ou alterar qualquer tela.
- **Toda nova tela interna** DEVE:
  1. Usar `<PageContainer>` (`src/components/common/PageContainer.jsx`) — largura cheia `w-full`, sem `max-w-* mx-auto` e sem padding duplicado (`p-6`/`p-8`).
  2. Usar `<PageHeader>` (`src/components/common/PageHeader.jsx`) no topo — card branco `rounded-2xl`, ícone quadrado colorido, título em caixa alta, descrição e ações à direita.
  3. Ser registrada em `src/pages.config.js`, `src/lib/navigation-catalog.js` e `src/lib/rbac/access-control.js` (`ROUTE_PERMISSIONS`).
  4. Usar `<Modal>` (`src/components/common/Modal.jsx`) para diálogos e formulários.
  5. Usar TanStack Query v5 (`queryClient.invalidateQueries({ queryKey: [...] })`).
- Antes de concluir qualquer alteração, valide `npm run lint` e `npm run build`.
