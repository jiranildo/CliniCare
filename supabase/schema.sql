-- =============================================================================
-- CliniCare OS — Schema PostgreSQL / Supabase + RBAC + RLS
-- Execute este script no SQL Editor do Supabase. Pode ser reexecutado.
-- Testes das políticas: npm run test:rls
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- Função auxiliar de updated_at
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- -----------------------------------------------------------------------------
-- Dia de hoje na clínica
-- current_date segue o fuso do servidor (UTC no Supabase): depois das 21h de Brasília já
-- seria amanhã. Clínica em outro fuso troca só aqui (ex.: 'America/Manaus').
-- -----------------------------------------------------------------------------
create or replace function public.hoje()
returns date as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$ language sql stable set search_path = '';

-- -----------------------------------------------------------------------------
-- RBAC: Perfis de Acesso (roles)
-- -----------------------------------------------------------------------------
create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  permissions jsonb not null default '[]'::jsonb,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Usuários (espelho de auth.users com papel e perfil RBAC)
-- -----------------------------------------------------------------------------
create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  role text not null default 'PACIENTE',
  role_id uuid references public.roles(id) on delete set null,
  especialidade text,
  registro_conselho text,
  status text not null default 'ativo' check (status in ('ativo', 'inativo')),
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Política de Senhas
-- -----------------------------------------------------------------------------
create table if not exists public.password_policies (
  id uuid primary key default gen_random_uuid(),
  min_length int not null default 6,
  require_uppercase boolean not null default false,
  require_number boolean not null default true,
  require_special boolean not null default false,
  force_change_first_login boolean not null default true,
  expiration_days int not null default 90,
  max_attempts int not null default 5,
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Trilha de Auditoria
-- -----------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  entity text not null,
  entity_id text,
  user_id uuid references public.users(id) on delete set null,
  user_name text,
  user_email text,
  details text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created_at on public.audit_logs(created_at desc);
create index if not exists idx_audit_logs_entity on public.audit_logs(entity);

-- -----------------------------------------------------------------------------
-- Entidades Clínicas e Financeiras
-- -----------------------------------------------------------------------------
create table if not exists public.pacientes (
  id uuid primary key default gen_random_uuid(),
  nome_completo text not null,
  email text,
  telefone text,
  cpf text,
  data_nascimento date,
  status text not null default 'ativo',
  responsavel_nome text,
  responsavel_financeiro_nome text,
  valor_sessao numeric(12,2) default 0,
  usuario_id uuid references public.users(id) on delete set null,
  acesso_plataforma_ativo boolean not null default false,
  dados jsonb not null default '{}'::jsonb,
  created_date date not null default public.hoje(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Vínculo com o Portal do Paciente (bancos criados antes destas colunas)
alter table public.pacientes
  add column if not exists usuario_id uuid references public.users(id) on delete set null,
  add column if not exists acesso_plataforma_ativo boolean not null default false,
  add column if not exists criado_por uuid references public.users(id) on delete set null;

create table if not exists public.profissionais (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  full_name text not null,
  email text,
  especialidade text,
  registro_conselho text,
  status text not null default 'ativo',
  dados jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.agendamentos (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid references public.pacientes(id) on delete cascade,
  profissional_id uuid references public.users(id) on delete set null,
  data date not null,
  horario text not null,
  duracao int not null default 50,
  tipo_consulta text,
  status text not null default 'agendado',
  valor numeric(12,2) default 0,
  observacoes text,
  recorrencia_tipo text,
  recorrencia_grupo_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contratos_modelo (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  categoria text,
  conteudo text not null,
  ativo boolean not null default true,
  created_date date not null default public.hoje(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contratos (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid references public.pacientes(id) on delete cascade,
  titulo text,
  valor_mensal numeric(12,2) default 0,
  valor_sessao numeric(12,2) default 0,
  frequencia text,
  status text not null default 'ativo',
  data_inicio date,
  data_fim date,
  conteudo text,
  created_date date not null default public.hoje(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pacotes_servico (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  descricao text,
  quantidade_sessoes int not null default 1,
  valor_total numeric(12,2) not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contratos_pacote (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid references public.pacientes(id) on delete cascade,
  pacote_id uuid references public.pacotes_servico(id) on delete set null,
  status text not null default 'ativo',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pagamentos (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid references public.pacientes(id) on delete cascade,
  descricao text,
  valor numeric(12,2) not null default 0,
  valor_pago numeric(12,2) not null default 0,
  data_vencimento date,
  data_pagamento date,
  status text not null default 'pendente',
  forma_pagamento text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notas_fiscais (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid references public.pacientes(id) on delete set null,
  paciente_nome text,
  numero_nota text,
  mes_referencia text,
  data_emissao date,
  valor_total numeric(12,2) default 0,
  quantidade_consultas int default 0,
  descricao_servicos text,
  status text not null default 'emitida',
  observacoes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.anamneses (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid references public.pacientes(id) on delete cascade,
  queixa_principal text,
  historico text,
  dados jsonb not null default '{}'::jsonb,
  created_date date not null default public.hoje(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.evolucoes (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid references public.pacientes(id) on delete cascade,
  profissional_id uuid references public.users(id) on delete set null,
  data_atendimento date not null default public.hoje(),
  descricao text,
  valor_sessao numeric(12,2) default 0,
  status text not null default 'concluido',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.relatorios_gerados (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid references public.pacientes(id) on delete cascade,
  profissional_id uuid references public.users(id) on delete set null,
  tipo_relatorio text,
  conteudo text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.atividades (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid references public.pacientes(id) on delete cascade,
  titulo text not null,
  descricao text,
  tipo text,
  status text not null default 'pendente',
  data_limite date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.estoque_itens (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  categoria text,
  quantidade numeric(12,2) not null default 0,
  estoque_minimo numeric(12,2) not null default 0,
  unidade text,
  valor_unitario numeric(12,2) default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Campos usados pelos formulários
-- Ficam em `add column if not exists` para servir tanto a bancos novos quanto aos que já
-- têm as tabelas. Campo novo em formulário exige coluna aqui: npm run test:formularios
-- -----------------------------------------------------------------------------
alter table public.users
  add column if not exists telefone text,
  add column if not exists cpf text,
  add column if not exists endereco text,
  add column if not exists data_nascimento date,
  add column if not exists registro_profissional text,
  add column if not exists tipo_profissional text,
  add column if not exists avatar_url text,
  add column if not exists created_date date not null default public.hoje();

alter table public.pacientes
  add column if not exists telefone_emergencia text,
  add column if not exists endereco text,
  add column if not exists cidade text,
  add column if not exists estado text,
  add column if not exists cep text,
  add column if not exists convenio text,
  add column if not exists numero_convenio text,
  add column if not exists tipo_pagamento text,
  add column if not exists pacote_id uuid references public.pacotes_servico(id) on delete set null,
  add column if not exists pacote_nome text,
  add column if not exists contrato_pacote_id uuid references public.contratos_pacote(id) on delete set null,
  add column if not exists observacoes text,
  add column if not exists foto_url text,
  add column if not exists nome_responsavel_legal text,
  add column if not exists cpf_responsavel_legal text,
  add column if not exists rg_responsavel_legal text,
  add column if not exists telefone_responsavel_legal text,
  add column if not exists email_responsavel_legal text,
  add column if not exists parentesco text,
  add column if not exists eh_proprio_responsavel_financeiro boolean default true,
  add column if not exists responsavel_financeiro_tipo text,
  add column if not exists nome_responsavel_financeiro text,
  add column if not exists cpf_responsavel_financeiro text,
  add column if not exists telefone_responsavel_financeiro text,
  add column if not exists email_responsavel_financeiro text,
  add column if not exists forma_pagamento_preferencial text,
  add column if not exists dados_bancarios text,
  add column if not exists dia_vencimento int,
  add column if not exists observacoes_financeiras text,
  add column if not exists data_convite_acesso timestamptz,
  add column if not exists data_primeiro_acesso timestamptz,
  add column if not exists ultimo_acesso timestamptz;

alter table public.agendamentos
  add column if not exists paciente_nome text,
  add column if not exists profissional_nome text,
  add column if not exists recorrencia_quantidade int,
  add column if not exists recorrencia_ate date,
  add column if not exists agendamento_serie_id text,
  add column if not exists eh_substituicao boolean not null default false,
  add column if not exists agendamento_original_id uuid references public.agendamentos(id) on delete set null,
  add column if not exists paciente_faltou_id uuid references public.pacientes(id) on delete set null,
  add column if not exists paciente_faltou_nome text,
  add column if not exists motivo_substituicao text;

alter table public.contratos
  add column if not exists numero_contrato text,
  add column if not exists paciente_nome text,
  add column if not exists tipo_contrato text,
  add column if not exists descricao text,
  add column if not exists data_termino date,
  add column if not exists data_assinatura date,
  add column if not exists valor_total numeric(12,2),
  add column if not exists forma_pagamento text,
  add column if not exists dia_vencimento int,
  add column if not exists renovacao_automatica boolean default false,
  add column if not exists prazo_aviso_cancelamento int,
  add column if not exists clausulas jsonb default '[]'::jsonb,
  add column if not exists servicos_inclusos jsonb default '[]'::jsonb,
  add column if not exists responsavel_legal text,
  add column if not exists cpf_responsavel text,
  add column if not exists testemunha_1 text,
  add column if not exists testemunha_2 text,
  add column if not exists observacoes text,
  add column if not exists cor text,
  add column if not exists desconto_percentual numeric(5,2),
  add column if not exists validade_dias int,
  add column if not exists quantidade_sessoes int,
  add column if not exists arquivo_contrato_url text;

alter table public.contratos_modelo
  add column if not exists nome_modelo text,
  add column if not exists descricao_modelo text,
  add column if not exists tipo_contrato text,
  add column if not exists descricao text,
  add column if not exists valor_mensal numeric(12,2),
  add column if not exists valor_total numeric(12,2),
  add column if not exists forma_pagamento text,
  add column if not exists dia_vencimento int,
  add column if not exists duracao_meses int,
  add column if not exists renovacao_automatica boolean default false,
  add column if not exists prazo_aviso_cancelamento int,
  add column if not exists clausulas jsonb default '[]'::jsonb,
  add column if not exists servicos_inclusos jsonb default '[]'::jsonb,
  add column if not exists cor text,
  add column if not exists observacoes text;

alter table public.pacotes_servico
  add column if not exists created_date date not null default public.hoje();

alter table public.contratos_pacote
  add column if not exists paciente_nome text,
  add column if not exists pacote_nome text,
  add column if not exists tipo_pagamento text,
  add column if not exists valor_total numeric(12,2),
  add column if not exists valor_parcela numeric(12,2),
  add column if not exists quantidade_parcelas int,
  add column if not exists data_inicio date,
  add column if not exists data_fim date,
  add column if not exists data_proximo_pagamento date,
  add column if not exists consultas_utilizadas int default 0,
  add column if not exists consultas_total int,
  add column if not exists forma_pagamento text,
  add column if not exists desconto_aplicado numeric(5,2),
  add column if not exists observacoes text;

alter table public.pagamentos
  add column if not exists agendamento_id uuid references public.agendamentos(id) on delete set null,
  add column if not exists paciente_nome text,
  add column if not exists desconto numeric(12,2) default 0,
  add column if not exists tipo text,
  add column if not exists parcela text,
  add column if not exists observacoes text,
  add column if not exists comprovante_url text;

alter table public.notas_fiscais
  add column if not exists arquivo_url text;

alter table public.anamneses
  add column if not exists paciente_nome text,
  add column if not exists profissional_id uuid references public.users(id) on delete set null,
  add column if not exists profissional_nome text,
  add column if not exists agendamento_id uuid references public.agendamentos(id) on delete set null,
  add column if not exists data_anamnese date default public.hoje(),
  add column if not exists historico_doenca_atual text,
  add column if not exists historico_medico text,
  add column if not exists alergias text,
  add column if not exists medicamentos_uso text,
  add column if not exists doencas_preexistentes text,
  add column if not exists cirurgias_anteriores text,
  add column if not exists historico_familiar text,
  add column if not exists habitos text,
  add column if not exists exame_fisico text,
  add column if not exists pressao_arterial text,
  add column if not exists peso numeric,
  add column if not exists altura numeric,
  add column if not exists imc numeric,
  add column if not exists tipo_sanguineo text,
  add column if not exists hipotese_diagnostica text,
  add column if not exists conduta text,
  add column if not exists prescricao text,
  add column if not exists observacoes text;

alter table public.evolucoes
  add column if not exists paciente_nome text,
  add column if not exists profissional_nome text,
  add column if not exists agendamento_id uuid references public.agendamentos(id) on delete set null,
  add column if not exists hora_atendimento text,
  add column if not exists tipo_atendimento text,
  add column if not exists queixa text,
  add column if not exists evolucao text,
  add column if not exists resumo text,
  add column if not exists exame_fisico text,
  add column if not exists pressao_arterial text,
  add column if not exists peso text,
  add column if not exists temperatura text,
  add column if not exists frequencia_cardiaca text,
  add column if not exists hipotese_diagnostica text,
  add column if not exists conduta text,
  add column if not exists prescricao text,
  add column if not exists observacoes text,
  add column if not exists retorno_em text;

alter table public.atividades
  add column if not exists paciente_nome text,
  add column if not exists profissional_id uuid references public.users(id) on delete set null,
  add column if not exists data_inicio date,
  add column if not exists data_conclusao date,
  add column if not exists prioridade text,
  add column if not exists frequencia text,
  add column if not exists observacoes text;

alter table public.estoque_itens
  add column if not exists codigo text,
  add column if not exists fornecedor text,
  add column if not exists lote text,
  add column if not exists data_validade date,
  add column if not exists localizacao text,
  add column if not exists observacoes text,
  add column if not exists status text default 'disponivel',
  add column if not exists created_date date not null default public.hoje();

-- Bancos criados antes de public.hoje() ainda têm current_date como padrão.
alter table public.users alter column created_date set default public.hoje();
alter table public.pacientes alter column created_date set default public.hoje();
alter table public.contratos_modelo alter column created_date set default public.hoje();
alter table public.contratos alter column created_date set default public.hoje();
alter table public.pacotes_servico alter column created_date set default public.hoje();
alter table public.estoque_itens alter column created_date set default public.hoje();
alter table public.anamneses alter column created_date set default public.hoje();
alter table public.anamneses alter column data_anamnese set default public.hoje();
alter table public.evolucoes alter column data_atendimento set default public.hoje();

-- Modelos usam cláusulas estruturadas; o texto corrido passou a ser opcional.
alter table public.contratos_modelo alter column conteudo drop not null;

-- -----------------------------------------------------------------------------
-- Arquivos do prontuário (o conteúdo fica no bucket privado "uploads")
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.paciente_arquivos') is not null then
    return;
  end if;
  create table public.paciente_arquivos (
    id uuid primary key default gen_random_uuid(),
    paciente_id uuid not null references public.pacientes(id) on delete cascade,
    nome text not null,
    caminho text not null unique,
    tipo text,
    tamanho bigint,
    enviado_por uuid default auth.uid() references public.users(id) on delete set null,
    created_at timestamptz not null default now()
  );
  create index idx_paciente_arquivos_paciente on public.paciente_arquivos(paciente_id);

  -- Carga única: versões anteriores guardavam a lista em pacientes.arquivos.
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'pacientes' and column_name = 'arquivos') then
    execute $sql$
      insert into public.paciente_arquivos (paciente_id, nome, caminho, tipo, tamanho, created_at)
      select p.id, coalesce(a ->> 'nome', 'arquivo'),
        regexp_replace(a ->> 'url', '^.*/object/public/uploads/', ''),
        a ->> 'tipo', (a ->> 'tamanho')::bigint, coalesce((a ->> 'data_upload')::timestamptz, now())
      from public.pacientes p
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(to_jsonb(p.arquivos)) = 'array' then to_jsonb(p.arquivos) else '[]'::jsonb end) a
      where a ->> 'url' is not null
      on conflict (caminho) do nothing
    $sql$;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Módulos corporativos: empresas, integrações, chamados, contas, controladoria,
-- Clinic Social e Clinic Mail
-- -----------------------------------------------------------------------------
-- Carga única: permissões novas nos perfis padrão que já existiam.
do $$
declare
  p record;
begin
  if to_regclass('public.empresas') is not null then
    return;
  end if;
  for p in select * from (values
    ('DIRETORIA', '["empresas.view","chamados.abrir","financeiro.aprovar","controladoria.view","mail.use","social.view","social.post"]'::jsonb),
    ('PROFISSIONAL', '["chamados.abrir","mail.use","social.view","social.post"]'),
    ('SECRETARIA', '["empresas.view","chamados.abrir","mail.use","social.view","social.post"]'),
    ('FINANCEIRO', '["empresas.view","empresas.manage","chamados.abrir","controladoria.view","controladoria.manage","mail.use","social.view","social.post"]')
  ) v(codigo, novas) loop
    update public.roles r set permissions = r.permissions || (
      select coalesce(jsonb_agg(n), '[]'::jsonb) from jsonb_array_elements(p.novas) n where not r.permissions @> n)
    where r.code = p.codigo;
  end loop;
end $$;

create table if not exists public.empresas (
  id uuid primary key default gen_random_uuid(),
  classificacao text not null default 'PJ' check (classificacao in ('PJ', 'PF')),
  nome text not null,
  razao_social text,
  documento text,
  tipos text[] not null default '{}',
  inscricao_estadual text,
  inscricao_municipal text,
  regime_tributario text,
  segmento text,
  email text,
  telefone text,
  site text,
  cep text,
  endereco text,
  cidade text,
  estado text,
  condicao_pagamento text,
  email_cobranca text,
  status text not null default 'ativa' check (status in ('ativa', 'inativa', 'bloqueada')),
  observacoes text,
  created_date date not null default public.hoje(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists idx_empresas_documento
  on public.empresas (regexp_replace(documento, '\D', '', 'g')) where documento is not null;

create table if not exists public.empresa_contatos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  nome text not null,
  cargo text,
  email text,
  telefone text,
  principal boolean not null default false,
  observacoes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.empresa_contas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  banco text,
  agencia text,
  conta text,
  tipo_conta text,
  chave_pix text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.empresa_interacoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  canal text not null default 'ligacao',
  assunto text not null,
  data date not null default public.hoje(),
  anotacoes text,
  retorno_em date,
  autor_id uuid references public.users(id) on delete set null,
  autor_nome text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Chaves e senhas NÃO ficam aqui: vão nos secrets das Edge Functions.
create table if not exists public.integracoes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text not null default 'API',
  url_base text,
  responsavel text,
  descricao text,
  ativa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.integracao_endpoints (
  id uuid primary key default gen_random_uuid(),
  integracao_id uuid not null references public.integracoes(id) on delete cascade,
  nome text not null,
  metodo text not null default 'GET' check (metodo in ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
  caminho text not null,
  descricao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.integracao_logs (
  id uuid primary key default gen_random_uuid(),
  integracao_id uuid not null references public.integracoes(id) on delete cascade,
  situacao text not null check (situacao in ('sucesso', 'erro', 'pendente')),
  mensagem text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.chamados (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated by default as identity unique,
  titulo text not null check (length(trim(titulo)) >= 5),
  descricao text not null check (length(trim(descricao)) > 0),
  tipo text not null default 'incidente' check (tipo in ('incidente', 'requisicao', 'duvida')),
  categoria text not null default 'sistema',
  impacto text not null default 'medio' check (impacto in ('alto', 'medio', 'baixo')),
  urgencia text not null default 'media' check (urgencia in ('alta', 'media', 'baixa')),
  prioridade text not null default 'media' check (prioridade in ('critica', 'alta', 'media', 'baixa')),
  status text not null default 'aberto'
    check (status in ('aberto', 'em_atendimento', 'aguardando_solicitante', 'resolvido', 'encerrado')),
  empresa_id uuid references public.empresas(id) on delete set null,
  aberto_por uuid references public.users(id) on delete set null,
  aberto_por_nome text,
  responsavel_id uuid references public.users(id) on delete set null,
  responsavel_nome text,
  primeira_resposta_em timestamptz,
  pausado_em timestamptz,
  pausa_segundos bigint not null default 0,
  resolvido_em timestamptz,
  encerrado_em timestamptz,
  solucao text,
  nota int check (nota between 1 and 5),
  nota_comentario text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.chamado_eventos (
  id uuid primary key default gen_random_uuid(),
  chamado_id uuid not null references public.chamados(id) on delete cascade,
  tipo text not null default 'comentario' check (tipo in ('comentario', 'abertura', 'status', 'responsavel', 'prioridade')),
  texto text not null check (length(trim(texto)) > 0),
  interno boolean not null default false,
  autor_id uuid references public.users(id) on delete set null,
  autor_nome text,
  created_at timestamptz not null default now()
);

create table if not exists public.centros_custo (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  nome text not null,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.plano_contas (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  nome text not null,
  classe text not null check (classe in ('RECEITA', 'DEDUCAO', 'CUSTO', 'DESPESA', 'DEPRECIACAO', 'FINANCEIRO', 'IMPOSTO', 'FORA')),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contas_bancarias (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  banco text,
  agencia text,
  conta text,
  tipo_conta text not null default 'corrente',
  saldo_inicial numeric(14, 2) not null default 0,
  ativa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.despesas_recorrentes (
  id uuid primary key default gen_random_uuid(),
  descricao text not null,
  empresa_id uuid references public.empresas(id) on delete set null,
  plano_conta_id uuid not null references public.plano_contas(id),
  centro_custo_id uuid references public.centros_custo(id),
  valor numeric(14, 2) not null check (valor > 0),
  dia_vencimento int not null check (dia_vencimento between 1 and 31),
  inicio date not null default public.hoje(),
  fim date,
  ativa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Contas a pagar e a receber da clínica. Mensalidades de pacientes continuam em
-- pagamentos. A situação (aberto, parcial, pago, vencido) vem das baixas: não é gravada.
create table if not exists public.titulos (
  id uuid primary key default gen_random_uuid(),
  lado text not null check (lado in ('PAGAR', 'RECEBER')),
  descricao text not null,
  empresa_id uuid references public.empresas(id) on delete restrict,
  plano_conta_id uuid not null references public.plano_contas(id),
  centro_custo_id uuid references public.centros_custo(id),
  documento text,
  valor numeric(14, 2) not null check (valor > 0),
  emissao date not null default public.hoje(),
  vencimento date not null,
  parcela int not null default 1,
  parcelas int not null default 1,
  aprovado boolean not null default false,
  aprovado_por_nome text,
  aprovado_em timestamptz,
  cancelado boolean not null default false,
  recorrente_id uuid references public.despesas_recorrentes(id) on delete set null,
  competencia text check (competencia ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  observacoes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (recorrente_id, competencia)
);
create index if not exists idx_titulos_vencimento on public.titulos (vencimento);

-- valor e desconto abatem o título; juros entra no caixa mas não abate.
create table if not exists public.titulo_baixas (
  id uuid primary key default gen_random_uuid(),
  titulo_id uuid not null references public.titulos(id) on delete restrict,
  conta_bancaria_id uuid not null references public.contas_bancarias(id) on delete restrict,
  data date not null default public.hoje(),
  valor numeric(14, 2) not null check (valor >= 0),
  desconto numeric(14, 2) not null default 0 check (desconto >= 0),
  juros numeric(14, 2) not null default 0 check (juros >= 0),
  forma text,
  created_at timestamptz not null default now(),
  check (valor + desconto > 0)
);
create index if not exists idx_titulo_baixas_titulo on public.titulo_baixas (titulo_id);

create table if not exists public.movimentos_bancarios (
  id uuid primary key default gen_random_uuid(),
  conta_bancaria_id uuid not null references public.contas_bancarias(id) on delete restrict,
  conta_destino_id uuid references public.contas_bancarias(id) on delete restrict,
  tipo text not null check (tipo in ('entrada', 'saida', 'transferencia')),
  descricao text not null,
  valor numeric(14, 2) not null check (valor > 0),
  data date not null default public.hoje(),
  plano_conta_id uuid references public.plano_contas(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((tipo = 'transferencia') = (conta_destino_id is not null)),
  check (conta_destino_id is distinct from conta_bancaria_id)
);

create table if not exists public.orcamentos (
  id uuid primary key default gen_random_uuid(),
  ano int not null check (ano between 2000 and 2100),
  plano_conta_id uuid not null references public.plano_contas(id) on delete cascade,
  valores jsonb not null check (jsonb_typeof(valores) = 'array' and jsonb_array_length(valores) = 12),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ano, plano_conta_id)
);

create table if not exists public.publicacoes (
  id uuid primary key default gen_random_uuid(),
  autor_id uuid references public.users(id) on delete set null,
  autor_nome text,
  titulo text,
  texto text not null check (length(trim(texto)) between 1 and 5000),
  fixada boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.publicacao_curtidas (
  id uuid primary key default gen_random_uuid(),
  publicacao_id uuid not null references public.publicacoes(id) on delete cascade,
  autor_id uuid not null references public.users(id) on delete cascade,
  autor_nome text,
  created_at timestamptz not null default now(),
  unique (publicacao_id, autor_id)
);

create table if not exists public.publicacao_comentarios (
  id uuid primary key default gen_random_uuid(),
  publicacao_id uuid not null references public.publicacoes(id) on delete cascade,
  autor_id uuid references public.users(id) on delete set null,
  autor_nome text,
  texto text not null check (length(trim(texto)) between 1 and 2000),
  created_at timestamptz not null default now()
);

-- Conexão do Clinic Mail. Só a Edge Function lê (service role); o token vai cifrado.
create table if not exists public.google_conexoes (
  user_id uuid primary key references public.users(id) on delete cascade,
  email text not null,
  token_cifrado text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Cadastros iniciais, só em banco vazio.
insert into public.centros_custo (codigo, nome)
select * from (values ('100', 'Administração'), ('200', 'Atendimento clínico'), ('300', 'Recepção')) v
where not exists (select 1 from public.centros_custo);
insert into public.plano_contas (codigo, nome, classe)
select * from (values
  ('3.01', 'Atendimentos particulares', 'RECEITA'), ('3.02', 'Convênios', 'RECEITA'), ('3.03', 'Outras receitas', 'RECEITA'),
  ('3.90', 'Impostos sobre serviços', 'DEDUCAO'),
  ('4.01', 'Repasse a profissionais', 'CUSTO'), ('4.02', 'Materiais e insumos', 'CUSTO'),
  ('5.01', 'Salários e encargos', 'DESPESA'), ('5.02', 'Aluguel e condomínio', 'DESPESA'),
  ('5.03', 'Água, energia e internet', 'DESPESA'), ('5.04', 'Sistemas e assinaturas', 'DESPESA'),
  ('5.05', 'Marketing', 'DESPESA'), ('5.06', 'Serviços de terceiros', 'DESPESA'),
  ('5.90', 'Depreciação', 'DEPRECIACAO'), ('6.01', 'Tarifas e juros', 'FINANCEIRO'),
  ('7.01', 'Imposto sobre o lucro', 'IMPOSTO'), ('9.01', 'Investimentos e empréstimos', 'FORA')) v
where not exists (select 1 from public.plano_contas);

-- -----------------------------------------------------------------------------
-- Acesso por paciente: quais profissionais podem abrir o prontuário de quem
--   atendimento   = atende o paciente (vem da agenda ou do admin); pode compartilhar
--   compartilhado = liberado por um colega; acessa, mas não repassa
-- Perfis com a permissão pacientes.view_all não dependem desta tabela.
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.paciente_acessos') is not null then
    return;
  end if;

  create table public.paciente_acessos (
    id uuid primary key default gen_random_uuid(),
    paciente_id uuid not null references public.pacientes(id) on delete cascade,
    profissional_id uuid not null references public.users(id) on delete cascade,
    tipo text not null default 'compartilhado' check (tipo in ('atendimento', 'compartilhado')),
    concedido_por uuid references public.users(id) on delete set null,
    created_at timestamptz not null default now(),
    unique (paciente_id, profissional_id)
  );
  create index idx_paciente_acessos_profissional on public.paciente_acessos(profissional_id);

  -- Carga única: quem já atendeu ou tem consulta marcada mantém o acesso.
  insert into public.paciente_acessos (paciente_id, profissional_id, tipo)
  select paciente_id, profissional_id, 'atendimento' from public.agendamentos
    where paciente_id is not null and profissional_id is not null and status <> 'cancelado'
  union
  select paciente_id, profissional_id, 'atendimento' from public.evolucoes
    where paciente_id is not null and profissional_id is not null;

  -- Carga única: permissões novas nos perfis padrão que já existiam.
  update public.roles set permissions = permissions || '["pacientes.view_all"]'
    where code in ('DIRETORIA', 'SECRETARIA', 'FINANCEIRO') and not permissions ? 'pacientes.view_all';
  update public.roles set permissions = permissions || '["prontuarios.compartilhar"]'
    where code = 'PROFISSIONAL' and not permissions ? 'prontuarios.compartilhar';
end $$;

-- -----------------------------------------------------------------------------
-- Helpers de autorização para RLS
-- `security definer` + `search_path` vazio: leem as tabelas sem recursão de RLS e
-- sem risco de alguém sobrepor objetos por outro schema.
-- -----------------------------------------------------------------------------

-- Admin pelo código do papel OU pelo perfil vinculado (mesma regra do front-end).
create or replace function public.role_is_admin(p_role_id uuid, p_role text)
returns boolean as $$
  select coalesce(p_role in ('SUPER_ADMIN', 'TENANT_ADMIN', 'admin'), false)
    or exists (
      select 1 from public.roles r
      where r.id = p_role_id
        and (r.code in ('SUPER_ADMIN', 'TENANT_ADMIN', 'admin') or r.permissions ? '*')
    );
$$ language sql security definer stable set search_path = '';

-- Permissões efetivas: role_id tem precedência; sem ele, vale o código do papel.
create or replace function public.role_permissions(p_role_id uuid, p_role text)
returns jsonb as $$
  select case
    when public.role_is_admin(p_role_id, p_role) then '["*"]'::jsonb
    else coalesce((
      select r.permissions from public.roles r
      where r.id = p_role_id or lower(r.code) = lower(p_role)
      order by (r.id = p_role_id) desc nulls last
      limit 1
    ), '[]'::jsonb)
  end;
$$ language sql security definer stable set search_path = '';

-- Usuário inexistente ou inativo não tem permissão alguma.
create or replace function public.current_user_permissions()
returns jsonb as $$
  select coalesce((
    select public.role_permissions(u.role_id, u.role)
    from public.users u
    where u.id = auth.uid() and u.status = 'ativo'
  ), '[]'::jsonb);
$$ language sql security definer stable set search_path = '';

create or replace function public.current_user_role()
returns text as $$
  select role from public.users where id = auth.uid();
$$ language sql security definer stable set search_path = '';

create or replace function public.current_user_is_admin()
returns boolean as $$
  select public.current_user_permissions() ? '*';
$$ language sql security definer stable set search_path = '';

create or replace function public.current_user_has_permission(perm text)
returns boolean as $$
  select public.current_user_permissions() ?| array['*', perm];
$$ language sql security definer stable set search_path = '';

create or replace function public.current_user_has_any(variadic perms text[])
returns boolean as $$
  select public.current_user_permissions() ?| (perms || '*'::text);
$$ language sql security definer stable set search_path = '';

-- Cadastros de paciente que pertencem ao usuário logado. Exige que a clínica tenha
-- liberado o portal e que o e-mail da conta esteja CONFIRMADO no Supabase Auth
-- (ou vínculo direto por usuario_id). Usa auth.users, nunca o e-mail editável do perfil.
-- IMPORTANTE: mantenha "Confirm email" ativado em Authentication > Providers > Email.
create or replace function public.current_user_paciente_ids()
returns setof uuid as $$
  select p.id
  from auth.users au
  join public.users u on u.id = au.id and u.status = 'ativo'
  join public.pacientes p
    on p.usuario_id = au.id
    or (p.usuario_id is null
        and au.email_confirmed_at is not null
        and lower(p.email) = lower(au.email))
  where au.id = auth.uid() and p.acesso_plataforma_ativo;
$$ language sql security definer stable set search_path = '';

-- Pacientes liberados para o profissional logado (opcionalmente por tipo de vínculo).
create or replace function public.current_user_pacientes_acesso(p_tipo text default null)
returns setof uuid as $$
  select a.paciente_id
  from public.paciente_acessos a
  where a.profissional_id = auth.uid() and (p_tipo is null or a.tipo = p_tipo);
$$ language sql security definer stable set search_path = '';

-- Equipe que atende: só nome e especialidade, para agendar e compartilhar sem
-- expor a tabela users inteira a quem não gerencia usuários.
create or replace function public.listar_profissionais()
returns table (id uuid, full_name text, especialidade text) as $$
  select u.id, u.full_name, u.especialidade
  from public.users u
  where u.status = 'ativo'
    and public.role_permissions(u.role_id, u.role) ?| array['*', 'prontuarios.manage']
    and public.current_user_has_any(
      'agenda.view', 'agenda.manage', 'agendamentos.view', 'agendamentos.manage',
      'prontuarios.compartilhar', 'pacientes.acessos.manage')
  order by u.full_name;
$$ language sql security definer stable set search_path = '';

revoke execute on function
  public.role_is_admin(uuid, text), public.role_permissions(uuid, text),
  public.current_user_permissions(), public.current_user_role(),
  public.current_user_is_admin(), public.current_user_has_permission(text),
  public.current_user_has_any(text[]), public.current_user_paciente_ids(),
  public.current_user_pacientes_acesso(text), public.listar_profissionais()
  from public, anon;
grant execute on function
  public.current_user_permissions(), public.current_user_role(),
  public.current_user_is_admin(), public.current_user_has_permission(text),
  public.current_user_has_any(text[]), public.current_user_paciente_ids(),
  public.current_user_pacientes_acesso(text), public.listar_profissionais()
  to authenticated;

-- -----------------------------------------------------------------------------
-- Travas que a RLS não expressa (dependem de coluna ou de OLD x NEW)
-- auth.uid() nulo = SQL Editor, service role ou trigger do Auth: não se aplicam.
-- -----------------------------------------------------------------------------

-- Todo cadastro novo nasce como PACIENTE. O papel enviado pelo cliente é ignorado.
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.users (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)),
    'PACIENTE'
  )
  on conflict do nothing;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Contas do Auth criadas antes deste trigger recebem o menor privilégio.
insert into public.users (id, email, full_name, role)
select au.id, au.email, split_part(au.email, '@', 1), 'PACIENTE'
from auth.users au
where au.email is not null
on conflict do nothing;

-- PRIMEIRO ADMINISTRADOR: crie a conta e rode no SQL Editor:
--   update public.users set role = 'SUPER_ADMIN',
--     role_id = (select id from public.roles where code = 'SUPER_ADMIN')
--   where email = 'email-do-admin';

create or replace function public.guard_users_write()
returns trigger as $$
begin
  if auth.uid() is null or public.current_user_is_admin() then
    return new;
  end if;

  if public.current_user_has_permission('security.users.manage') then
    if tg_op = 'UPDATE' and public.role_is_admin(old.role_id, old.role) then
      raise exception 'Somente um administrador pode alterar outro administrador.' using errcode = '42501';
    end if;
    if (tg_op = 'INSERT' or (new.role, new.role_id) is distinct from (old.role, old.role_id))
       and not public.current_user_permissions() @> public.role_permissions(new.role_id, new.role) then
      raise exception 'Você não pode conceder um perfil com mais permissões que o seu.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- Usuário comum: só o próprio nome e a baixa da troca de senha obrigatória.
  if tg_op = 'INSERT' or old.id is distinct from auth.uid()
     or (to_jsonb(new) - array['full_name', 'must_change_password', 'updated_at'])
        is distinct from
        (to_jsonb(old) - array['full_name', 'must_change_password', 'updated_at']) then
    raise exception 'Sem permissão para alterar papel, status ou dados de acesso.' using errcode = '42501';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

drop trigger if exists guard_users_write on public.users;
create trigger guard_users_write
  before insert or update on public.users
  for each row execute function public.guard_users_write();

-- Quem gerencia perfis não pode criar, ampliar ou mexer em perfil mais forte que o seu.
create or replace function public.guard_roles_write()
returns trigger as $$
declare
  minhas jsonb;
begin
  if auth.uid() is not null and not public.current_user_is_admin() then
    minhas := public.current_user_permissions();
    if (tg_op <> 'INSERT' and not minhas @> public.role_permissions(old.id, old.code))
       or (tg_op <> 'DELETE' and (new.code in ('SUPER_ADMIN', 'TENANT_ADMIN', 'admin')
                                  or not minhas @> new.permissions)) then
      raise exception 'Você não pode gerenciar um perfil com mais permissões que o seu.' using errcode = '42501';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$ language plpgsql security definer set search_path = '';

drop trigger if exists guard_roles_write on public.roles;
create trigger guard_roles_write
  before insert or update or delete on public.roles
  for each row execute function public.guard_roles_write();

-- Autor e horário da auditoria vêm da sessão, não do que o navegador enviar.
create or replace function public.stamp_audit_author()
returns trigger as $$
begin
  if auth.uid() is not null then
    new.created_at := now();
    select u.id, u.full_name, u.email
      into new.user_id, new.user_name, new.user_email
      from public.users u where u.id = auth.uid();
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

drop trigger if exists stamp_audit_author on public.audit_logs;
create trigger stamp_audit_author
  before insert on public.audit_logs
  for each row execute function public.stamp_audit_author();

-- Excluir paciente apaga prontuário e pagamentos em cascata, e cascata ignora RLS.
-- Havendo histórico, só administrador exclui; os demais devem inativar.
create or replace function public.guard_pacientes_delete()
returns trigger as $$
begin
  if auth.uid() is not null and not public.current_user_is_admin() and (
    exists (select 1 from public.evolucoes where paciente_id = old.id)
    or exists (select 1 from public.anamneses where paciente_id = old.id)
    or exists (select 1 from public.relatorios_gerados where paciente_id = old.id)
    or exists (select 1 from public.paciente_arquivos where paciente_id = old.id)
    or exists (select 1 from public.pagamentos where paciente_id = old.id)
  ) then
    raise exception 'Paciente com prontuário ou pagamentos não pode ser excluído. Inative o cadastro.' using errcode = '42501';
  end if;
  return old;
end;
$$ language plpgsql security definer set search_path = '';

drop trigger if exists guard_pacientes_delete on public.pacientes;
create trigger guard_pacientes_delete
  before delete on public.pacientes
  for each row execute function public.guard_pacientes_delete();

-- Agendar com um profissional libera o paciente para ele. Só vale quando quem agenda
-- enxerga todos os pacientes: assim ninguém libera acesso para si mesmo pela agenda.
create or replace function public.link_agendamento_acesso()
returns trigger as $$
begin
  if new.paciente_id is null or new.profissional_id is null or new.status = 'cancelado'
     or (tg_op = 'UPDATE' and (new.paciente_id, new.profissional_id)
         is not distinct from (old.paciente_id, old.profissional_id))
     or (auth.uid() is not null and not public.current_user_has_permission('pacientes.view_all')) then
    return new;
  end if;
  insert into public.paciente_acessos (paciente_id, profissional_id, tipo)
  values (new.paciente_id, new.profissional_id, 'atendimento')
  on conflict (paciente_id, profissional_id) do update set tipo = 'atendimento';
  return new;
end;
$$ language plpgsql security definer set search_path = '';

drop trigger if exists link_agendamento_acesso on public.agendamentos;
create trigger link_agendamento_acesso
  after insert or update on public.agendamentos
  for each row execute function public.link_agendamento_acesso();

-- Quem cadastra um paciente sem enxergar todos passa a atendê-lo.
create or replace function public.stamp_paciente_criador()
returns trigger as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.criado_por := old.criado_por;
  elsif tg_when = 'BEFORE' then
    new.criado_por := auth.uid();
  elsif not public.current_user_has_permission('pacientes.view_all') then
    insert into public.paciente_acessos (paciente_id, profissional_id, tipo)
    values (new.id, auth.uid(), 'atendimento') on conflict do nothing;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

drop trigger if exists stamp_paciente_criador on public.pacientes;
create trigger stamp_paciente_criador
  before insert or update on public.pacientes
  for each row execute function public.stamp_paciente_criador();
drop trigger if exists link_paciente_criador on public.pacientes;
create trigger link_paciente_criador
  after insert on public.pacientes
  for each row execute function public.stamp_paciente_criador();

create or replace function public.stamp_acesso_autor()
returns trigger as $$
begin
  if auth.uid() is not null then
    new.concedido_por := auth.uid();
    new.created_at := now();
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

drop trigger if exists stamp_acesso_autor on public.paciente_acessos;
create trigger stamp_acesso_autor
  before insert on public.paciente_acessos
  for each row execute function public.stamp_acesso_autor();

-- -----------------------------------------------------------------------------
-- Regras dos módulos corporativos (espelhadas no modo local por src/api/localModulos.js)
-- -----------------------------------------------------------------------------

-- Autor vem da sessão; em edição, o autor original não muda.
create or replace function public.stamp_autor()
returns trigger as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.autor_id := old.autor_id;
    new.autor_nome := old.autor_nome;
  else
    new.autor_id := auth.uid();
    select full_name into new.autor_nome from public.users where id = auth.uid();
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.prioridade_chamado(p_impacto text, p_urgencia text)
returns text as $$
  select case (case p_impacto when 'alto' then 0 when 'medio' then 1 else 2 end)
            + (case p_urgencia when 'alta' then 0 when 'media' then 1 else 2 end)
    when 0 then 'critica' when 1 then 'alta' when 2 then 'media' else 'baixa' end;
$$ language sql immutable set search_path = '';

create or replace function public.guard_chamados()
returns trigger as $$
declare
  atende boolean := auth.uid() is null or public.current_user_has_permission('chamados.atender');
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.aberto_por := auth.uid();
      new.created_at := now();
      select full_name into new.aberto_por_nome from public.users where id = auth.uid();
    end if;
    new.status := 'aberto';
    new.responsavel_id := null;
    new.responsavel_nome := null;
    new.primeira_resposta_em := null;
    new.pausado_em := null;
    new.pausa_segundos := 0;
    new.resolvido_em := null;
    new.encerrado_em := null;
    new.solucao := null;
    new.nota := null;
    new.nota_comentario := null;
    new.prioridade := public.prioridade_chamado(new.impacto, new.urgencia);
    return new;
  end if;

  -- Campos que ninguém informa: são calculados aqui.
  new.numero := old.numero;
  new.aberto_por := old.aberto_por;
  new.aberto_por_nome := old.aberto_por_nome;
  new.created_at := old.created_at;
  new.pausado_em := old.pausado_em;
  new.pausa_segundos := old.pausa_segundos;
  new.resolvido_em := old.resolvido_em;
  new.encerrado_em := old.encerrado_em;
  new.primeira_resposta_em := old.primeira_resposta_em;
  new.prioridade := public.prioridade_chamado(new.impacto, new.urgencia);
  new.responsavel_nome := (select full_name from public.users where id = new.responsavel_id);

  if new.responsavel_id is distinct from old.responsavel_id and new.responsavel_id is not null then
    if not exists (select 1 from public.users u where u.id = new.responsavel_id and u.status = 'ativo'
        and public.role_permissions(u.role_id, u.role) ?| array['*', 'chamados.atender']) then
      raise exception 'O responsável precisa ter permissão para atender chamados.' using errcode = '42501';
    end if;
    if old.status = 'aberto' and new.status = 'aberto' then
      new.status := 'em_atendimento';
    end if;
  end if;

  -- Quem só abriu: responde ao pedido de informação, avalia e encerra, ou reabre.
  if not atende then
    if old.aberto_por is distinct from auth.uid()
       or (to_jsonb(new) - array['status', 'nota', 'nota_comentario', 'responsavel_nome', 'updated_at'])
          is distinct from (to_jsonb(old) - array['status', 'nota', 'nota_comentario', 'responsavel_nome', 'updated_at'])
       or not ((old.status = 'resolvido' and new.status in ('encerrado', 'aberto'))
            or (old.status = 'aguardando_solicitante' and new.status = 'em_atendimento'
                and (new.nota, new.nota_comentario) is not distinct from (old.nota, old.nota_comentario))) then
      raise exception 'Só a equipe de atendimento pode alterar este chamado.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'resolvido' and coalesce(trim(new.solucao), '') = '' then
      raise exception 'Descreva a solução antes de resolver.' using errcode = '23514';
    end if;
    if new.status = 'encerrado' and old.status <> 'resolvido' then
      raise exception 'Resolva o chamado antes de encerrar.' using errcode = '23514';
    end if;
    -- Reaberto volta para quem atendia.
    if old.status in ('resolvido', 'encerrado') and new.status = 'aberto' and new.responsavel_id is not null then
      new.status := 'em_atendimento';
    end if;
    -- O prazo não corre enquanto espera o solicitante nem enquanto estava resolvido.
    if old.status = 'aguardando_solicitante' then
      new.pausa_segundos := old.pausa_segundos + extract(epoch from now() - old.pausado_em)::bigint;
      new.pausado_em := null;
    end if;
    if old.resolvido_em is not null and new.status not in ('resolvido', 'encerrado') then
      new.pausa_segundos := new.pausa_segundos + extract(epoch from now() - old.resolvido_em)::bigint;
      new.resolvido_em := null;
      new.encerrado_em := null;
    end if;
    if new.status = 'aguardando_solicitante' then
      new.pausado_em := now();
    elsif new.status = 'resolvido' then
      new.resolvido_em := now();
      new.encerrado_em := null;
    elsif new.status = 'encerrado' then
      new.encerrado_em := now();
    end if;
  end if;
  if new.primeira_resposta_em is null and (new.responsavel_id is not null or new.status <> 'aberto') then
    new.primeira_resposta_em := now();
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.log_chamado()
returns trigger as $$
begin
  if tg_op = 'INSERT' then
    insert into public.chamado_eventos (chamado_id, tipo, texto) values (new.id, 'abertura', 'Chamado aberto');
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into public.chamado_eventos (chamado_id, tipo, texto)
    values (new.id, 'status', case new.status when 'aberto' then 'Na fila' when 'em_atendimento' then 'Em atendimento'
      when 'aguardando_solicitante' then 'Aguardando solicitante' when 'resolvido' then 'Resolvido' else 'Encerrado' end);
  end if;
  if new.responsavel_id is distinct from old.responsavel_id then
    insert into public.chamado_eventos (chamado_id, tipo, texto)
    values (new.id, 'responsavel', coalesce('Responsável: ' || new.responsavel_nome, 'Sem responsável'));
  end if;
  if new.prioridade is distinct from old.prioridade then
    insert into public.chamado_eventos (chamado_id, tipo, texto)
    values (new.id, 'prioridade', 'Prioridade: ' || old.prioridade || ' → ' || new.prioridade);
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

-- Resposta de quem abriu retoma o atendimento.
create or replace function public.retomar_chamado()
returns trigger as $$
begin
  if new.tipo = 'comentario' and not new.interno then
    update public.chamados set status = 'em_atendimento'
      where id = new.chamado_id and status = 'aguardando_solicitante' and aberto_por = new.autor_id;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.guard_titulos()
returns trigger as $$
declare
  pode_aprovar boolean := auth.uid() is null or public.current_user_has_permission('financeiro.aprovar');
  pode_gerir boolean := auth.uid() is null or public.current_user_has_permission('financeiro.manage');
  baixado numeric;
begin
  if tg_op = 'UPDATE' then
    if not pode_gerir and (to_jsonb(new) - array['aprovado', 'aprovado_por_nome', 'aprovado_em', 'updated_at'])
        is distinct from (to_jsonb(old) - array['aprovado', 'aprovado_por_nome', 'aprovado_em', 'updated_at']) then
      raise exception 'Você só pode aprovar o título.' using errcode = '42501';
    end if;
    select coalesce(sum(valor + desconto), 0) into baixado from public.titulo_baixas where titulo_id = new.id;
    if baixado > 0 and (new.cancelado or new.lado <> old.lado or new.valor < baixado or not new.aprovado and old.aprovado) then
      raise exception 'O título já tem baixa. Estorne a baixa antes.' using errcode = '23514';
    end if;
    -- Mudou o valor ou o favorecido: precisa de nova aprovação.
    if old.aprovado and not pode_aprovar
       and (new.valor, new.empresa_id, new.lado) is distinct from (old.valor, old.empresa_id, old.lado) then
      if baixado > 0 then
        raise exception 'O título já tem baixa. Estorne a baixa antes.' using errcode = '23514';
      end if;
      new.aprovado := false;
    end if;
    if new.aprovado and not old.aprovado and not pode_aprovar then
      raise exception 'Você não pode aprovar pagamentos.' using errcode = '42501';
    end if;
  elsif new.aprovado and not pode_aprovar then
    raise exception 'Você não pode aprovar pagamentos.' using errcode = '42501';
  end if;

  if not new.aprovado then
    new.aprovado_em := null;
    new.aprovado_por_nome := null;
  elsif tg_op = 'UPDATE' and old.aprovado then
    new.aprovado_em := old.aprovado_em;
    new.aprovado_por_nome := old.aprovado_por_nome;
  else
    new.aprovado_em := now();
    new.aprovado_por_nome := (select full_name from public.users where id = auth.uid());
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.guard_titulo_baixas()
returns trigger as $$
declare
  t public.titulos;
  baixado numeric;
begin
  -- Trava o título: duas baixas ao mesmo tempo não passam do saldo.
  select * into t from public.titulos where id = new.titulo_id for update;
  if t.cancelado then
    raise exception 'Título cancelado não recebe baixa.' using errcode = '23514';
  end if;
  if t.lado = 'PAGAR' and not t.aprovado then
    raise exception 'O pagamento precisa ser aprovado antes da baixa.' using errcode = '23514';
  end if;
  select coalesce(sum(valor + desconto), 0) into baixado from public.titulo_baixas where titulo_id = new.titulo_id;
  if baixado + new.valor + new.desconto > t.valor then
    raise exception 'A baixa passa do saldo do título.' using errcode = '23514';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

drop trigger if exists guard_chamados on public.chamados;
create trigger guard_chamados before insert or update on public.chamados
  for each row execute function public.guard_chamados();
drop trigger if exists log_chamado on public.chamados;
create trigger log_chamado after insert or update on public.chamados
  for each row execute function public.log_chamado();
drop trigger if exists retomar_chamado on public.chamado_eventos;
create trigger retomar_chamado after insert on public.chamado_eventos
  for each row execute function public.retomar_chamado();
drop trigger if exists guard_titulos on public.titulos;
create trigger guard_titulos before insert or update on public.titulos
  for each row execute function public.guard_titulos();
drop trigger if exists guard_titulo_baixas on public.titulo_baixas;
create trigger guard_titulo_baixas before insert on public.titulo_baixas
  for each row execute function public.guard_titulo_baixas();

do $$
declare
  t text;
begin
  foreach t in array array['empresa_interacoes', 'chamado_eventos', 'publicacoes', 'publicacao_curtidas', 'publicacao_comentarios'] loop
    execute format('drop trigger if exists stamp_autor on public.%I', t);
    execute format('create trigger stamp_autor before insert or update on public.%I for each row execute function public.stamp_autor()', t);
  end loop;
  foreach t in array array['empresas', 'empresa_contatos', 'empresa_contas', 'empresa_interacoes', 'integracoes',
      'integracao_endpoints', 'chamados', 'centros_custo', 'plano_contas', 'contas_bancarias', 'despesas_recorrentes',
      'titulos', 'movimentos_bancarios', 'orcamentos', 'publicacoes', 'google_conexoes'] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- Quem pode ser responsável por um chamado: só nome, sem expor a tabela users.
create or replace function public.listar_atendentes()
returns table (id uuid, full_name text) as $$
  select u.id, u.full_name from public.users u
  where u.status = 'ativo' and public.role_permissions(u.role_id, u.role) ?| array['*', 'chamados.atender']
    and public.current_user_has_permission('chamados.atender')
  order by u.full_name;
$$ language sql security definer stable set search_path = '';
revoke execute on function public.listar_atendentes() from public, anon;
grant execute on function public.listar_atendentes() to authenticated;

-- -----------------------------------------------------------------------------
-- Row Level Security (RLS)
-- Padrão: `<tabela>_select` para leitura e `<tabela>_write` (insert/update/delete)
-- exigindo permissão *.manage. Nunca use `for all` com permissão *.view: no DELETE
-- o Postgres avalia apenas o USING, e quem só lê passaria a poder apagar.
-- -----------------------------------------------------------------------------
alter table public.roles enable row level security;
alter table public.users enable row level security;
alter table public.password_policies enable row level security;
alter table public.audit_logs enable row level security;
alter table public.pacientes enable row level security;
alter table public.profissionais enable row level security;
alter table public.agendamentos enable row level security;
alter table public.contratos enable row level security;
alter table public.contratos_modelo enable row level security;
alter table public.pacotes_servico enable row level security;
alter table public.contratos_pacote enable row level security;
alter table public.pagamentos enable row level security;
alter table public.notas_fiscais enable row level security;
alter table public.anamneses enable row level security;
alter table public.evolucoes enable row level security;
alter table public.relatorios_gerados enable row level security;
alter table public.atividades enable row level security;
alter table public.estoque_itens enable row level security;
alter table public.paciente_acessos enable row level security;
alter table public.paciente_arquivos enable row level security;

-- Remove políticas de versões anteriores (políticas permissivas se somam com OR).
drop policy if exists "users_update_self" on public.users;
drop policy if exists "users_insert_admin" on public.users;
drop policy if exists "policy_select" on public.password_policies;
drop policy if exists "policy_write" on public.password_policies;
drop policy if exists "pacientes_access" on public.pacientes;
drop policy if exists "agendamentos_access" on public.agendamentos;
drop policy if exists "prontuario_anamneses_access" on public.anamneses;
drop policy if exists "prontuario_evolucoes_access" on public.evolucoes;
drop policy if exists "relatorios_access" on public.relatorios_gerados;
drop policy if exists "financeiro_pagamentos_access" on public.pagamentos;
drop policy if exists "financeiro_nf_access" on public.notas_fiscais;
drop policy if exists "contratos_access" on public.contratos;
drop policy if exists "contrato_modelos_access" on public.contratos_modelo;
drop policy if exists "pacotes_access" on public.pacotes_servico;
drop policy if exists "estoque_access" on public.estoque_itens;
drop policy if exists "atividades_access" on public.atividades;
drop policy if exists "profissionais_access" on public.profissionais;

-- Perfis: leitura autenticada; escrita com security.roles.manage (ver guard_roles_write)

drop policy if exists "roles_select" on public.roles;
create policy "roles_select" on public.roles for select to authenticated
  using (true);

drop policy if exists "roles_write" on public.roles;
create policy "roles_write" on public.roles for all to authenticated
  using ((select public.current_user_has_any('security.roles.manage')))
  with check ((select public.current_user_has_any('security.roles.manage')));

-- Usuários: cada um vê e edita o próprio perfil (colunas limitadas em guard_users_write)

drop policy if exists "users_select" on public.users;
create policy "users_select" on public.users for select to authenticated
  using (id = (select auth.uid())
    or (select public.current_user_has_any('security.users.manage', 'profissionais.view')));

drop policy if exists "users_insert" on public.users;
create policy "users_insert" on public.users for insert to authenticated
  with check ((select public.current_user_has_any('security.users.manage')));

drop policy if exists "users_update" on public.users;
create policy "users_update" on public.users for update to authenticated
  using (id = (select auth.uid()) or (select public.current_user_has_any('security.users.manage')))
  with check (id = (select auth.uid()) or (select public.current_user_has_any('security.users.manage')));

-- Auditoria: imutável. Sem política de update/delete, ninguém altera nem apaga pela API

drop policy if exists "audit_select" on public.audit_logs;
create policy "audit_select" on public.audit_logs for select to authenticated
  using ((select public.current_user_has_any('audit.view')));

drop policy if exists "audit_insert" on public.audit_logs;
create policy "audit_insert" on public.audit_logs for insert to authenticated
  with check (user_id = (select auth.uid()));

-- Política de senhas

drop policy if exists "password_policies_select" on public.password_policies;
create policy "password_policies_select" on public.password_policies for select to authenticated
  using (true);

drop policy if exists "password_policies_write" on public.password_policies;
create policy "password_policies_write" on public.password_policies for all to authenticated
  using ((select public.current_user_has_any('security.password_policy.manage')))
  with check ((select public.current_user_has_any('security.password_policy.manage')));

-- Pacientes e agenda (portal: somente os próprios registros)

drop policy if exists "pacientes_select" on public.pacientes;
create policy "pacientes_select" on public.pacientes for select to authenticated
  using (((select public.current_user_has_any('pacientes.view', 'pacientes.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or id in (select public.current_user_pacientes_acesso())
      or criado_por = (select auth.uid())))
    or ((select public.current_user_has_any('area.paciente.view', 'portal.agendamentos.view', 'portal.prontuario.view', 'portal.pagamentos.view'))
      and id in (select public.current_user_paciente_ids())));

drop policy if exists "pacientes_write" on public.pacientes;
create policy "pacientes_write" on public.pacientes for all to authenticated
  using ((select public.current_user_has_any('pacientes.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or id in (select public.current_user_pacientes_acesso())))
  with check ((select public.current_user_has_any('pacientes.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or id in (select public.current_user_pacientes_acesso())));

drop policy if exists "pacientes_insert" on public.pacientes;
create policy "pacientes_insert" on public.pacientes for insert to authenticated
  with check ((select public.current_user_has_any('pacientes.manage')));

-- Acesso por paciente: admin gerencia tudo; quem atende compartilha e desfaz o
-- compartilhamento, mas não cria vínculo de atendimento nem repassa o que recebeu.
drop policy if exists "paciente_acessos_select" on public.paciente_acessos;
create policy "paciente_acessos_select" on public.paciente_acessos for select to authenticated
  using ((select public.current_user_has_any('pacientes.acessos.manage'))
    or ((select public.current_user_has_any('prontuarios.view', 'prontuarios.manage'))
      and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso()))));

drop policy if exists "paciente_acessos_insert" on public.paciente_acessos;
create policy "paciente_acessos_insert" on public.paciente_acessos for insert to authenticated
  with check ((select public.current_user_has_any('pacientes.acessos.manage'))
    or (tipo = 'compartilhado' and (select public.current_user_has_any('prontuarios.compartilhar'))
      and paciente_id in (select public.current_user_pacientes_acesso('atendimento'))));

drop policy if exists "paciente_acessos_delete" on public.paciente_acessos;
create policy "paciente_acessos_delete" on public.paciente_acessos for delete to authenticated
  using ((select public.current_user_has_any('pacientes.acessos.manage'))
    or (tipo = 'compartilhado' and (select public.current_user_has_any('prontuarios.compartilhar'))
      and paciente_id in (select public.current_user_pacientes_acesso('atendimento'))));

drop policy if exists "agendamentos_select" on public.agendamentos;
create policy "agendamentos_select" on public.agendamentos for select to authenticated
  using (((select public.current_user_has_any('agenda.view', 'agenda.manage', 'agendamentos.view', 'agendamentos.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())
      or profissional_id = (select auth.uid())))
    or ((select public.current_user_has_any('portal.agendamentos.view'))
      and paciente_id in (select public.current_user_paciente_ids())));

drop policy if exists "agendamentos_write" on public.agendamentos;
create policy "agendamentos_write" on public.agendamentos for all to authenticated
  using ((select public.current_user_has_any('agenda.manage', 'agendamentos.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or (profissional_id = (select auth.uid())
        and paciente_id in (select public.current_user_pacientes_acesso()))))
  with check ((select public.current_user_has_any('agenda.manage', 'agendamentos.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or (profissional_id = (select auth.uid())
        and paciente_id in (select public.current_user_pacientes_acesso()))));

-- Prontuário (portal: somente os próprios registros)

drop policy if exists "anamneses_select" on public.anamneses;
create policy "anamneses_select" on public.anamneses for select to authenticated
  using (((select public.current_user_has_any('prontuarios.view', 'prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())))
    or ((select public.current_user_has_any('portal.prontuario.view'))
      and paciente_id in (select public.current_user_paciente_ids())));

drop policy if exists "anamneses_write" on public.anamneses;
create policy "anamneses_write" on public.anamneses for all to authenticated
  using ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())))
  with check ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

drop policy if exists "evolucoes_select" on public.evolucoes;
create policy "evolucoes_select" on public.evolucoes for select to authenticated
  using (((select public.current_user_has_any('prontuarios.view', 'prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())))
    or ((select public.current_user_has_any('portal.prontuario.view'))
      and paciente_id in (select public.current_user_paciente_ids())));

drop policy if exists "evolucoes_write" on public.evolucoes;
create policy "evolucoes_write" on public.evolucoes for all to authenticated
  using ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())))
  with check ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

drop policy if exists "paciente_arquivos_select" on public.paciente_arquivos;
create policy "paciente_arquivos_select" on public.paciente_arquivos for select to authenticated
  using ((select public.current_user_has_any('prontuarios.view', 'prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

-- O caminho precisa ser da pasta do próprio paciente: impede registrar arquivo alheio.
drop policy if exists "paciente_arquivos_insert" on public.paciente_arquivos;
create policy "paciente_arquivos_insert" on public.paciente_arquivos for insert to authenticated
  with check ((select public.current_user_has_any('prontuarios.manage'))
    and caminho like 'pacientes/' || paciente_id || '/prontuario/%'
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

drop policy if exists "paciente_arquivos_delete" on public.paciente_arquivos;
create policy "paciente_arquivos_delete" on public.paciente_arquivos for delete to authenticated
  using ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

drop policy if exists "relatorios_gerados_select" on public.relatorios_gerados;
create policy "relatorios_gerados_select" on public.relatorios_gerados for select to authenticated
  using (((select public.current_user_has_any('prontuarios.view', 'prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso()))));

drop policy if exists "relatorios_gerados_write" on public.relatorios_gerados;
create policy "relatorios_gerados_write" on public.relatorios_gerados for all to authenticated
  using ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())))
  with check ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

drop policy if exists "relatorios_gerados_insert_ia" on public.relatorios_gerados;
create policy "relatorios_gerados_insert_ia" on public.relatorios_gerados for insert to authenticated
  with check ((select public.current_user_has_any('relatorios.ai.generate'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

-- Financeiro (portal: somente os próprios pagamentos)

drop policy if exists "pagamentos_select" on public.pagamentos;
create policy "pagamentos_select" on public.pagamentos for select to authenticated
  using ((select public.current_user_has_any('financeiro.view', 'financeiro.manage'))
    or ((select public.current_user_has_any('portal.pagamentos.view'))
      and paciente_id in (select public.current_user_paciente_ids())));

drop policy if exists "pagamentos_write" on public.pagamentos;
create policy "pagamentos_write" on public.pagamentos for all to authenticated
  using ((select public.current_user_has_any('financeiro.manage')))
  with check ((select public.current_user_has_any('financeiro.manage')));

drop policy if exists "notas_fiscais_select" on public.notas_fiscais;
create policy "notas_fiscais_select" on public.notas_fiscais for select to authenticated
  using ((select public.current_user_has_any('financeiro.view', 'notafiscal.manage')));

drop policy if exists "notas_fiscais_write" on public.notas_fiscais;
create policy "notas_fiscais_write" on public.notas_fiscais for all to authenticated
  using ((select public.current_user_has_any('notafiscal.manage')))
  with check ((select public.current_user_has_any('notafiscal.manage')));

-- Contratos e pacotes

drop policy if exists "contratos_select" on public.contratos;
create policy "contratos_select" on public.contratos for select to authenticated
  using ((select public.current_user_has_any('contratos.view', 'contratos.manage')));

drop policy if exists "contratos_write" on public.contratos;
create policy "contratos_write" on public.contratos for all to authenticated
  using ((select public.current_user_has_any('contratos.manage')))
  with check ((select public.current_user_has_any('contratos.manage')));

drop policy if exists "contratos_modelo_select" on public.contratos_modelo;
create policy "contratos_modelo_select" on public.contratos_modelo for select to authenticated
  using ((select public.current_user_has_any('contratos.view', 'contratos.manage', 'contrato_modelos.manage')));

drop policy if exists "contratos_modelo_write" on public.contratos_modelo;
create policy "contratos_modelo_write" on public.contratos_modelo for all to authenticated
  using ((select public.current_user_has_any('contrato_modelos.manage')))
  with check ((select public.current_user_has_any('contrato_modelos.manage')));

drop policy if exists "pacotes_servico_select" on public.pacotes_servico;
create policy "pacotes_servico_select" on public.pacotes_servico for select to authenticated
  using ((select public.current_user_has_any('pacotes.view', 'pacotes.manage')));

drop policy if exists "pacotes_servico_write" on public.pacotes_servico;
create policy "pacotes_servico_write" on public.pacotes_servico for all to authenticated
  using ((select public.current_user_has_any('pacotes.manage')))
  with check ((select public.current_user_has_any('pacotes.manage')));

drop policy if exists "contratos_pacote_select" on public.contratos_pacote;
create policy "contratos_pacote_select" on public.contratos_pacote for select to authenticated
  using ((select public.current_user_has_any('pacotes.view', 'pacotes.manage', 'contratos.view', 'contratos.manage')));

drop policy if exists "contratos_pacote_write" on public.contratos_pacote;
create policy "contratos_pacote_write" on public.contratos_pacote for all to authenticated
  using ((select public.current_user_has_any('pacotes.manage', 'contratos.manage')))
  with check ((select public.current_user_has_any('pacotes.manage', 'contratos.manage')));

-- Operação

drop policy if exists "estoque_itens_select" on public.estoque_itens;
create policy "estoque_itens_select" on public.estoque_itens for select to authenticated
  using ((select public.current_user_has_any('estoque.view', 'estoque.manage')));

drop policy if exists "estoque_itens_write" on public.estoque_itens;
create policy "estoque_itens_write" on public.estoque_itens for all to authenticated
  using ((select public.current_user_has_any('estoque.manage')))
  with check ((select public.current_user_has_any('estoque.manage')));

drop policy if exists "atividades_select" on public.atividades;
create policy "atividades_select" on public.atividades for select to authenticated
  using (((select public.current_user_has_any('atividades.view', 'atividades.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso()))));

drop policy if exists "atividades_write" on public.atividades;
create policy "atividades_write" on public.atividades for all to authenticated
  using ((select public.current_user_has_any('atividades.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())))
  with check ((select public.current_user_has_any('atividades.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

drop policy if exists "profissionais_select" on public.profissionais;
create policy "profissionais_select" on public.profissionais for select to authenticated
  using ((select public.current_user_has_any('profissionais.view', 'profissionais.manage')));

drop policy if exists "profissionais_write" on public.profissionais;
create policy "profissionais_write" on public.profissionais for all to authenticated
  using ((select public.current_user_has_any('profissionais.manage')))
  with check ((select public.current_user_has_any('profissionais.manage')));

-- Módulos corporativos: leitura e escrita por permissão.
do $$
declare
  r record;
begin
  for r in select * from (values
    ('empresas', '''empresas.view'', ''empresas.manage''', '''empresas.manage'''),
    ('empresa_contatos', '''empresas.view'', ''empresas.manage''', '''empresas.manage'''),
    ('empresa_contas', '''empresas.manage'', ''financeiro.manage''', '''empresas.manage'''),
    ('empresa_interacoes', '''empresas.view'', ''empresas.manage''', '''empresas.manage'''),
    ('integracoes', '''integracoes.manage''', '''integracoes.manage'''),
    ('integracao_endpoints', '''integracoes.manage''', '''integracoes.manage'''),
    ('integracao_logs', '''integracoes.manage''', '''integracoes.manage'''),
    ('centros_custo', '''financeiro.view'', ''financeiro.manage'', ''financeiro.aprovar'', ''controladoria.view'', ''controladoria.manage''', '''controladoria.manage'''),
    ('plano_contas', '''financeiro.view'', ''financeiro.manage'', ''financeiro.aprovar'', ''controladoria.view'', ''controladoria.manage''', '''controladoria.manage'''),
    ('orcamentos', '''controladoria.view'', ''controladoria.manage''', '''controladoria.manage'''),
    ('contas_bancarias', '''financeiro.view'', ''financeiro.manage'', ''controladoria.view''', '''financeiro.manage'''),
    ('despesas_recorrentes', '''financeiro.view'', ''financeiro.manage''', '''financeiro.manage'''),
    ('titulos', '''financeiro.view'', ''financeiro.manage'', ''financeiro.aprovar'', ''controladoria.view''', '''financeiro.manage'''),
    ('titulo_baixas', '''financeiro.view'', ''financeiro.manage'', ''financeiro.aprovar'', ''controladoria.view''', '''financeiro.manage'''),
    ('movimentos_bancarios', '''financeiro.view'', ''financeiro.manage'', ''controladoria.view''', '''financeiro.manage''')
  ) v(tabela, le, grava) loop
    execute format('alter table public.%I enable row level security', r.tabela);
    execute format('drop policy if exists %I on public.%I', r.tabela || '_select', r.tabela);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.current_user_has_any(%s)))',
      r.tabela || '_select', r.tabela, r.le);
    execute format('drop policy if exists %I on public.%I', r.tabela || '_write', r.tabela);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.current_user_has_any(%s))) with check ((select public.current_user_has_any(%s)))',
      r.tabela || '_write', r.tabela, r.grava, r.grava);
  end loop;
end $$;

-- Baixa não se edita: estorna (exclui) e lança de novo. Assim a conferência de saldo sempre roda.
drop policy if exists "titulo_baixas_write" on public.titulo_baixas;
drop policy if exists "titulo_baixas_insert" on public.titulo_baixas;
create policy "titulo_baixas_insert" on public.titulo_baixas for insert to authenticated
  with check ((select public.current_user_has_any('financeiro.manage')));
drop policy if exists "titulo_baixas_delete" on public.titulo_baixas;
create policy "titulo_baixas_delete" on public.titulo_baixas for delete to authenticated
  using ((select public.current_user_has_any('financeiro.manage')));

-- Quem só aprova altera apenas a aprovação (ver guard_titulos).
drop policy if exists "titulos_aprovar" on public.titulos;
create policy "titulos_aprovar" on public.titulos for update to authenticated
  using ((select public.current_user_has_any('financeiro.aprovar')))
  with check ((select public.current_user_has_any('financeiro.aprovar')));

-- A DRE e o fluxo de caixa somam as mensalidades dos pacientes.
drop policy if exists "pagamentos_controladoria" on public.pagamentos;
create policy "pagamentos_controladoria" on public.pagamentos for select to authenticated
  using ((select public.current_user_has_any('controladoria.view', 'controladoria.manage')));

-- Chamados: quem abre vê os seus; quem atende vê todos. Sem exclusão.
alter table public.chamados enable row level security;
drop policy if exists "chamados_select" on public.chamados;
create policy "chamados_select" on public.chamados for select to authenticated
  using ((select public.current_user_has_any('chamados.atender'))
    or (aberto_por = (select auth.uid()) and (select public.current_user_has_any('chamados.abrir'))));
drop policy if exists "chamados_insert" on public.chamados;
create policy "chamados_insert" on public.chamados for insert to authenticated
  with check ((select public.current_user_has_any('chamados.abrir', 'chamados.atender')));
drop policy if exists "chamados_update" on public.chamados;
create policy "chamados_update" on public.chamados for update to authenticated
  using ((select public.current_user_has_any('chamados.atender'))
    or (aberto_por = (select auth.uid()) and (select public.current_user_has_any('chamados.abrir'))));

alter table public.chamado_eventos enable row level security;
drop policy if exists "chamado_eventos_select" on public.chamado_eventos;
create policy "chamado_eventos_select" on public.chamado_eventos for select to authenticated
  using ((select public.current_user_has_any('chamados.atender'))
    or (not interno and chamado_id in (select c.id from public.chamados c)));
drop policy if exists "chamado_eventos_insert" on public.chamado_eventos;
create policy "chamado_eventos_insert" on public.chamado_eventos for insert to authenticated
  with check (tipo = 'comentario' and chamado_id in (select c.id from public.chamados c)
    and (not interno or (select public.current_user_has_any('chamados.atender'))));

-- Clinic Social: cada um edita o que publicou; moderação apaga e fixa.
alter table public.publicacoes enable row level security;
alter table public.publicacao_curtidas enable row level security;
alter table public.publicacao_comentarios enable row level security;
drop policy if exists "publicacoes_select" on public.publicacoes;
create policy "publicacoes_select" on public.publicacoes for select to authenticated
  using ((select public.current_user_has_any('social.view', 'social.post', 'social.moderar')));
drop policy if exists "publicacoes_insert" on public.publicacoes;
create policy "publicacoes_insert" on public.publicacoes for insert to authenticated
  with check ((select public.current_user_has_any('social.moderar'))
    or (not fixada and (select public.current_user_has_any('social.post'))));
drop policy if exists "publicacoes_update" on public.publicacoes;
create policy "publicacoes_update" on public.publicacoes for update to authenticated
  using ((select public.current_user_has_any('social.moderar'))
    or (not fixada and autor_id = (select auth.uid()) and (select public.current_user_has_any('social.post'))))
  with check ((select public.current_user_has_any('social.moderar'))
    or (not fixada and autor_id = (select auth.uid())));
drop policy if exists "publicacoes_delete" on public.publicacoes;
create policy "publicacoes_delete" on public.publicacoes for delete to authenticated
  using ((select public.current_user_has_any('social.moderar'))
    or (autor_id = (select auth.uid()) and (select public.current_user_has_any('social.post'))));

do $$
declare
  t text;
begin
  foreach t in array array['publicacao_curtidas', 'publicacao_comentarios'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.current_user_has_any(''social.view'', ''social.post'', ''social.moderar'')))', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select public.current_user_has_any(''social.view'', ''social.post'', ''social.moderar'')))', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select public.current_user_has_any(''social.moderar'')) or (autor_id = (select auth.uid()) and (select public.current_user_has_any(''social.view'', ''social.post''))))', t || '_delete', t);
  end loop;
end $$;

-- Ninguém acessa pelo navegador, nem administrador.
alter table public.google_conexoes enable row level security;
drop policy if exists "google_conexoes_ninguem" on public.google_conexoes;
create policy "google_conexoes_ninguem" on public.google_conexoes for all to authenticated using (false) with check (false);

-- -----------------------------------------------------------------------------
-- Armazenamento: bucket privado "uploads"
--   pacientes/<paciente_id>/foto/...        segue o acesso ao cadastro
--   pacientes/<paciente_id>/prontuario/...  segue o acesso ao prontuário
-- Arquivos antigos, fora dessas pastas, seguem o paciente a que estão vinculados.
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uploads', 'uploads', false, 20971520, array[
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.storage_pode(p_nome text, p_gravar boolean)
returns boolean as $$
declare
  pac uuid;
  pasta text;
begin
  if p_nome ~ '^pacientes/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/(foto|prontuario)/[^/]+$' then
    pac := split_part(p_nome, '/', 2)::uuid;
    pasta := split_part(p_nome, '/', 3);
  else
    if p_gravar and not public.current_user_is_admin() then
      return false;
    end if;
    -- Documento tem precedência: não pode ser lido como se fosse foto.
    select a.paciente_id, 'prontuario' into pac, pasta
      from public.paciente_arquivos a where a.caminho = p_nome;
    if pac is null then
      select p.id, 'foto' into pac, pasta
        from public.pacientes p where p.foto_url like '%/object/public/uploads/' || p_nome limit 1;
    end if;
  end if;

  if public.current_user_is_admin() then
    return true;
  end if;
  if not exists (select 1 from public.pacientes where id = pac) then
    return false;
  end if;
  if pasta = 'foto' and not p_gravar and pac in (select public.current_user_paciente_ids()) then
    return true;
  end if;
  return (public.current_user_has_permission('pacientes.view_all')
          or pac in (select public.current_user_pacientes_acesso()))
    and case
      when pasta = 'foto' and p_gravar then public.current_user_has_permission('pacientes.manage')
      when pasta = 'foto' then public.current_user_has_any('pacientes.view', 'pacientes.manage')
      when p_gravar then public.current_user_has_permission('prontuarios.manage')
      else public.current_user_has_any('prontuarios.view', 'prontuarios.manage')
    end;
end;
$$ language plpgsql security definer stable set search_path = '';
revoke execute on function public.storage_pode(text, boolean) from public, anon;
grant execute on function public.storage_pode(text, boolean) to authenticated;

drop policy if exists "uploads_select" on storage.objects;
create policy "uploads_select" on storage.objects for select to authenticated
  using (bucket_id = 'uploads' and public.storage_pode(name, false));

drop policy if exists "uploads_insert" on storage.objects;
create policy "uploads_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and public.storage_pode(name, true));

-- Sem política de update: arquivo enviado não é sobrescrito.
drop policy if exists "uploads_delete" on storage.objects;
create policy "uploads_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and public.storage_pode(name, true));

-- -----------------------------------------------------------------------------
-- Seed inicial de Perfis de Acesso padrão (idempotente)
-- -----------------------------------------------------------------------------
insert into public.roles (code, name, description, is_system, permissions) values
  ('SUPER_ADMIN', 'Administrador', 'Acesso total irrestrito ao CliniCare OS.', true, '["*"]'::jsonb),
  ('DIRETORIA', 'Diretoria Clínica', 'Visão executiva, prontuários, contratos, financeiro e auditoria.', true, '["dashboard.view","agenda.view","agendamentos.view","atividades.view","pacientes.view","pacientes.view_all","prontuarios.view","contratos.view","pacotes.view","financeiro.view","profissionais.view","estoque.view","audit.view","empresas.view","chamados.abrir","financeiro.aprovar","controladoria.view","mail.use","social.view","social.post"]'::jsonb),
  ('PROFISSIONAL', 'Profissional / Terapeuta', 'Agenda, prontuários, evoluções, anamnese e relatórios IA.', true, '["area.profissional.view","agenda.view","agenda.manage","agendamentos.view","agendamentos.manage","atividades.view","atividades.manage","pacientes.view","prontuarios.view","prontuarios.manage","prontuarios.compartilhar","relatorios.ai.generate","chamados.abrir","mail.use","social.view","social.post"]'::jsonb),
  ('SECRETARIA', 'Recepção / Secretária', 'Recepção, agenda, pacientes, contratos e pacotes.', true, '["dashboard.view","area.secretaria.view","agenda.view","agenda.manage","agendamentos.view","agendamentos.manage","pacientes.view","pacientes.view_all","pacientes.manage","contratos.view","contratos.manage","pacotes.view","profissionais.view","estoque.view","empresas.view","chamados.abrir","mail.use","social.view","social.post"]'::jsonb),
  ('FINANCEIRO', 'Financeiro', 'Cobranças, recebimentos, notas fiscais e contratos.', true, '["dashboard.view","financeiro.view","financeiro.manage","notafiscal.manage","contratos.view","contratos.manage","contrato_modelos.manage","pacotes.view","pacotes.manage","pacientes.view","pacientes.view_all","empresas.view","empresas.manage","chamados.abrir","controladoria.view","controladoria.manage","mail.use","social.view","social.post"]'::jsonb),
  ('PACIENTE', 'Paciente', 'Acesso exclusivo ao Portal do Paciente.', true, '["area.paciente.view","portal.agendamentos.view","portal.prontuario.view","portal.pagamentos.view"]'::jsonb)
on conflict (code) do nothing;

insert into public.password_policies (min_length, require_uppercase, require_number, require_special, force_change_first_login, expiration_days, max_attempts)
select 6, false, true, false, true, 90, 5
where not exists (select 1 from public.password_policies);

-- Faz a API do Supabase enxergar as colunas novas imediatamente.
notify pgrst, 'reload schema';
