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
-- Clínicas: cada empresa que usa o CliniCare. O banco é um só; tudo que uma clínica grava
-- leva o seu clinica_id, e as demais não enxergam (ver "Separação entre clínicas").
-- -----------------------------------------------------------------------------
create table if not exists public.clinicas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) > 0),
  razao_social text,
  documento text,
  regime_tributario text,
  inscricao_estadual text,
  inscricao_municipal text,
  responsavel_tecnico text,
  registro_responsavel text,
  email text,
  telefone text,
  site text,
  cep text,
  endereco text,
  cidade text,
  estado text,
  -- 'suspensa' bloqueia o acesso de toda a equipe sem apagar nada. Só o Super Admin muda.
  status text not null default 'ativa',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- 'arquivada': cliente que saiu. Bloqueia como a suspensa e sai da lista e dos totais, com tudo guardado.
alter table public.clinicas drop constraint if exists clinicas_status_check;
alter table public.clinicas add constraint clinicas_status_check check (status in ('ativa', 'suspensa', 'arquivada'));
insert into public.clinicas (nome) select 'Minha clínica' where not exists (select 1 from public.clinicas);

-- Administradora: a empresa dona do CliniCare. Só existe uma, e só o SQL Editor a define.
alter table public.clinicas add column if not exists administradora boolean not null default false;
create unique index if not exists clinicas_uma_administradora on public.clinicas (administradora) where administradora;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clinicas_administradora_ativa') then
    alter table public.clinicas add constraint clinicas_administradora_ativa check (not administradora or status = 'ativa');
  end if;
end $$;

-- Suporte: em qual empresa cliente cada Super Admin está agora. Uma por vez e com prazo.
create table if not exists public.suporte_acessos (
  user_id uuid primary key,
  clinica_id uuid not null references public.clinicas(id) on delete cascade,
  expira_em timestamptz not null
);

-- Empresa suspensa ou com assinatura vencida perde o acesso, sem apagar nada; o suporte entra.
-- Clínica de quem está logado ou, no suporte, a empresa em que o Super Admin entrou. Sem login
-- (SQL Editor, service role, cadastro no Auth), só responde quando existe uma única empresa
-- cliente: com duas ou mais, clinica_id precisa ser informado.
-- A empresa pode usar o sistema? Vale até o fim do último dia da assinatura; sem assinatura cadastrada, não usa.
-- Ficam de fora a Administradora e a instalação que ainda não tem uma: só ela cadastra assinaturas.
create or replace function public.assinatura_em_dia(p_clinica uuid)
returns boolean as $$
begin
  return coalesce((select a.fim >= public.hoje() from public.assinaturas a where a.clinica_id = p_clinica),
    not exists (select 1 from public.clinicas c where c.administradora and c.id <> p_clinica));
end;
$$ language plpgsql security definer stable set search_path = '';
revoke execute on function public.assinatura_em_dia(uuid) from public, anon, authenticated;

create or replace function public.clinica_atual()
returns uuid as $$
begin
  if auth.uid() is null then
    return (select case when count(*) = 1 then (array_agg(id))[1] end from public.clinicas where not administradora);
  end if;
  return coalesce(
    (select s.clinica_id from public.suporte_acessos s
      where s.user_id = auth.uid() and s.expira_em > now() and public.plataforma_admin()),
    (select c.id from public.users u join public.clinicas c on c.id = u.clinica_id
      where u.id = auth.uid() and u.status = 'ativo' and c.status = 'ativa' and public.assinatura_em_dia(c.id)));
end;
$$ language plpgsql security definer stable set search_path = '';
revoke execute on function public.clinica_atual() from public, anon;
grant execute on function public.clinica_atual() to authenticated;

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

-- Em bancos antigos, profissionais era uma view de users, que ignora as políticas de acesso.
-- A view não guarda dados próprios; os profissionais são copiados de users logo abaixo.
do $$
begin
  if exists (select 1 from pg_class where oid = to_regclass('public.profissionais') and relkind = 'v') then
    drop view public.profissionais;
    perform set_config('clinicare.copiar_profissionais', 'sim', false);
  end if;
end $$;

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
-- Bancos criados antes deste arquivo: `create table if not exists` não completa tabela que
-- já existe. Aqui entram as colunas básicas que faltarem e os tipos que mudaram.
-- Colunas obrigatórias sem valor padrão entram como opcionais, pois já pode haver registros.
-- -----------------------------------------------------------------------------

alter table public.users
  add column if not exists email text,
  add column if not exists full_name text,
  add column if not exists role text not null default 'PACIENTE',
  add column if not exists role_id uuid references public.roles(id) on delete set null,
  add column if not exists especialidade text,
  add column if not exists registro_conselho text,
  add column if not exists status text not null default 'ativo' check (status in ('ativo', 'inativo')),
  add column if not exists must_change_password boolean not null default false,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.pacientes
  add column if not exists nome_completo text,
  add column if not exists email text,
  add column if not exists telefone text,
  add column if not exists cpf text,
  add column if not exists data_nascimento date,
  add column if not exists status text not null default 'ativo',
  add column if not exists responsavel_nome text,
  add column if not exists responsavel_financeiro_nome text,
  add column if not exists valor_sessao numeric(12,2) default 0,
  add column if not exists usuario_id uuid references public.users(id) on delete set null,
  add column if not exists acesso_plataforma_ativo boolean not null default false,
  add column if not exists dados jsonb not null default '{}'::jsonb,
  add column if not exists created_date date not null default public.hoje(),
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.profissionais
  add column if not exists user_id uuid references public.users(id) on delete set null,
  add column if not exists full_name text,
  add column if not exists email text,
  add column if not exists especialidade text,
  add column if not exists registro_conselho text,
  add column if not exists status text not null default 'ativo',
  add column if not exists dados jsonb not null default '{}'::jsonb,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.agendamentos
  add column if not exists paciente_id uuid references public.pacientes(id) on delete cascade,
  add column if not exists profissional_id uuid references public.users(id) on delete set null,
  add column if not exists data date,
  add column if not exists horario text,
  add column if not exists duracao int not null default 50,
  add column if not exists tipo_consulta text,
  add column if not exists status text not null default 'agendado',
  add column if not exists valor numeric(12,2) default 0,
  add column if not exists observacoes text,
  add column if not exists recorrencia_tipo text,
  add column if not exists recorrencia_grupo_id text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.contratos_modelo
  add column if not exists titulo text,
  add column if not exists categoria text,
  add column if not exists conteudo text,
  add column if not exists ativo boolean not null default true,
  add column if not exists created_date date not null default public.hoje(),
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.contratos
  add column if not exists paciente_id uuid references public.pacientes(id) on delete cascade,
  add column if not exists titulo text,
  add column if not exists valor_mensal numeric(12,2) default 0,
  add column if not exists valor_sessao numeric(12,2) default 0,
  add column if not exists frequencia text,
  add column if not exists status text not null default 'ativo',
  add column if not exists data_inicio date,
  add column if not exists data_fim date,
  add column if not exists conteudo text,
  add column if not exists created_date date not null default public.hoje(),
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.pacotes_servico
  add column if not exists nome text,
  add column if not exists descricao text,
  add column if not exists quantidade_sessoes int not null default 1,
  add column if not exists valor_total numeric(12,2) not null default 0,
  add column if not exists ativo boolean not null default true,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.pagamentos
  add column if not exists paciente_id uuid references public.pacientes(id) on delete cascade,
  add column if not exists descricao text,
  add column if not exists valor numeric(12,2) not null default 0,
  add column if not exists valor_pago numeric(12,2) not null default 0,
  add column if not exists data_vencimento date,
  add column if not exists data_pagamento date,
  add column if not exists status text not null default 'pendente',
  add column if not exists forma_pagamento text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.notas_fiscais
  add column if not exists paciente_id uuid references public.pacientes(id) on delete set null,
  add column if not exists paciente_nome text,
  add column if not exists numero_nota text,
  add column if not exists mes_referencia text,
  add column if not exists data_emissao date,
  add column if not exists valor_total numeric(12,2) default 0,
  add column if not exists quantidade_consultas int default 0,
  add column if not exists descricao_servicos text,
  add column if not exists status text not null default 'emitida',
  add column if not exists observacoes text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.evolucoes
  add column if not exists paciente_id uuid references public.pacientes(id) on delete cascade,
  add column if not exists profissional_id uuid references public.users(id) on delete set null,
  add column if not exists data_atendimento date not null default public.hoje(),
  add column if not exists descricao text,
  add column if not exists valor_sessao numeric(12,2) default 0,
  add column if not exists status text not null default 'concluido',
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.relatorios_gerados
  add column if not exists paciente_id uuid references public.pacientes(id) on delete cascade,
  add column if not exists profissional_id uuid references public.users(id) on delete set null,
  add column if not exists tipo_relatorio text,
  add column if not exists conteudo text,
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists created_at timestamptz not null default now();

alter table public.atividades
  add column if not exists paciente_id uuid references public.pacientes(id) on delete cascade,
  add column if not exists titulo text,
  add column if not exists descricao text,
  add column if not exists tipo text,
  add column if not exists status text not null default 'pendente',
  add column if not exists data_limite date,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.estoque_itens
  add column if not exists nome text,
  add column if not exists categoria text,
  add column if not exists quantidade numeric(12,2) not null default 0,
  add column if not exists estoque_minimo numeric(12,2) not null default 0,
  add column if not exists unidade text,
  add column if not exists valor_unitario numeric(12,2) default 0,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();


do $$
declare
  c record;
begin
  -- Data de criação com hora: guarda o momento em created_at e passa a valer o dia da clínica.
  for c in select table_name t from information_schema.columns
      where table_schema = 'public' and column_name = 'created_date' and data_type = 'timestamp with time zone' loop
    execute format('alter table public.%I add column if not exists created_at timestamptz not null default now()', c.t);
    execute format('update public.%I set created_at = created_date where created_date is not null', c.t);
    execute format('alter table public.%I alter column created_date drop default', c.t);
    execute format('alter table public.%I alter column created_date type date using (created_date at time zone ''America/Sao_Paulo'')::date', c.t);
  end loop;
  for c in select * from (values
      ('agendamentos', 'horario', 'time without time zone', 'text', 'to_char(horario, ''HH24:MI'')'),
      ('evolucoes', 'peso', 'numeric', 'text', 'peso::text'),
      ('estoque_itens', 'quantidade', 'integer', 'numeric(12,2)', 'quantidade::numeric')
    ) v(t, coluna, antigo, novo, conversao)
    where exists (select 1 from information_schema.columns i where i.table_schema = 'public'
      and i.table_name = v.t and i.column_name = v.coluna and i.data_type = v.antigo) loop
    execute format('alter table public.%I alter column %I drop default', c.t, c.coluna);
    execute format('alter table public.%I alter column %I type %s using %s', c.t, c.coluna, c.novo, c.conversao);
  end loop;
end $$;
alter table public.estoque_itens alter column quantidade set default 0;

insert into public.profissionais (user_id, full_name, email, especialidade)
select id, coalesce(full_name, email), email, especialidade from public.users
where current_setting('clinicare.copiar_profissionais', true) = 'sim' and lower(role) = 'profissional';
select set_config('clinicare.copiar_profissionais', '', false);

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

-- Paciente livre: cadastrado sem profissional, qualquer profissional da clínica atende. É uma escolha
-- registrada, não a simples falta de vínculo: excluir o último profissional não abre o prontuário a todos.
do $$
begin
  if exists (select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'pacientes' and column_name = 'atendimento_livre') then
    return;
  end if;
  alter table public.pacientes add column atendimento_livre boolean not null default false;
  -- Carga única: o profissional passa a cadastrar os próprios pacientes.
  update public.roles set permissions = permissions || '["pacientes.manage"]'
    where code = 'PROFISSIONAL' and not permissions ? 'pacientes.manage';
end $$;

-- -----------------------------------------------------------------------------
-- Separação entre clínicas
-- Toda tabela de `public` pertence a uma clínica, menos as exceções abaixo. Tabela nova
-- entra sozinha. Além das políticas restritivas (mais adiante), as chaves estrangeiras incluem
-- a clínica: um registro nunca aponta para dado de outra, nem por função que ignora a RLS.
-- -----------------------------------------------------------------------------

-- Convite de login: o cadastro feito com este e-mail, em até 1 hora, entra nesta clínica.
create table if not exists public.convites (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table public.convites add column if not exists perfil text;

-- Empresa nova à espera da conta do administrador (ver empresa_preparar e handle_new_user).
create table if not exists public.empresas_pendentes (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  admin_nome text not null,
  dados jsonb not null,
  criado_por uuid not null,
  created_at timestamptz not null default now()
);
alter table public.empresas_pendentes enable row level security;
revoke all on public.empresas_pendentes from public, anon, authenticated;
drop policy if exists "empresas_pendentes_ninguem" on public.empresas_pendentes;
create policy "empresas_pendentes_ninguem" on public.empresas_pendentes for all to authenticated using (false) with check (false);

-- Assinatura do CliniCare de cada empresa. Só o Super Admin grava (empresa_salvar). Vencida,
-- bloqueia o acesso da empresa até a renovação (ver clinica_atual).
create table if not exists public.assinaturas (
  id uuid primary key default gen_random_uuid(),
  plano text not null check (length(trim(plano)) > 0),
  ciclo text not null default 'mensal' check (ciclo in ('mensal', 'trimestral', 'semestral', 'anual')),
  valor numeric(12, 2) check (valor >= 0),
  inicio date not null,
  fim date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint assinaturas_periodo check (fim >= inicio)
);
-- limite_usuarios: equipe ativa, sem contar pacientes; vazio = sem limite.
-- cancelada_em: não será renovada; o acesso continua até o fim da validade.
alter table public.assinaturas
  add column if not exists limite_usuarios int check (limite_usuarios > 0),
  add column if not exists cancelada_em date;

-- Cobranças de cada ciclo. O atraso é mostrado, mas quem bloqueia é o fim da validade.
create table if not exists public.assinatura_cobrancas (
  id uuid primary key default gen_random_uuid(),
  vencimento date not null,
  valor numeric(12, 2) not null check (valor > 0),
  pago_em date,
  forma text,
  isenta boolean not null default false,
  created_at timestamptz not null default now(),
  constraint assinatura_cobrancas_situacao check (not (isenta and pago_em is not null))
);

-- Histórico da assinatura, com o motivo de cada mudança. Só o Super Admin lê; ninguém altera.
create table if not exists public.assinatura_eventos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  motivo text,
  antes jsonb,
  depois jsonb,
  autor_nome text,
  autor_email text,
  created_at timestamptz not null default now()
);

-- Especialidades da empresa. Definem quais modelos cada profissional encontra.
create table if not exists public.especialidades (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) > 0),
  conselho text,
  cor text not null default 'azul',
  odontograma boolean not null default false,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- uso: onde os modelos do tipo aparecem. Fichas (anamnese, atendimento) têm perguntas; documento, texto.
create table if not exists public.tipos_modelo (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) > 0),
  uso text not null check (uso in ('anamnese', 'atendimento', 'documento')),
  aviso text,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- especialidades (em todas as tabelas): ids; conferidos por conferir_especialidades. Vazio = todas.
-- campos: perguntas de anamnese e atendimento; conteudo: texto dos documentos, com {variaveis}.
create table if not exists public.modelos_clinicos (
  id uuid primary key default gen_random_uuid(),
  tipo_id uuid not null references public.tipos_modelo(id) on delete restrict,
  nome text not null check (length(trim(nome)) > 0),
  especialidades uuid[] not null default '{}',
  campos jsonb not null default '[]' check (jsonb_typeof(campos) = 'array'),
  conteudo text,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Documento emitido não muda nem é apagado: só cancelado, com motivo (ver guard_documentos_clinicos).
create table if not exists public.documentos_clinicos (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  profissional_id uuid references public.users(id) on delete set null,
  tipo text not null, -- nome do tipo na emissão
  titulo text not null check (length(trim(titulo)) > 0),
  conteudo text not null check (length(trim(conteudo)) > 0),
  paciente_nome text,
  emissor jsonb not null default '{}',
  created_at timestamptz not null default now(),
  cancelado_em timestamptz,
  cancelado_por text,
  cancelado_motivo text
);
-- referencia: norma ou prática em que o modelo se baseia.
alter table public.modelos_clinicos add column if not exists referencia text;
create index if not exists idx_documentos_clinicos_paciente on public.documentos_clinicos (paciente_id, created_at desc);
-- Mapa dos dentes: cada linha é uma marcação; a situação atual é a soma delas (src/lib/modulos/odontograma.js).
-- Dentes na numeração FDI: 11 a 48 permanentes, 51 a 85 decíduos. Erro se corrige anulando, com motivo.
create table if not exists public.odontograma_registros (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  profissional_id uuid references public.users(id) on delete set null,
  evolucao_id uuid references public.evolucoes(id) on delete set null,
  dente smallint not null check (dente between 11 and 85 and dente % 10 between 1 and (case when dente < 50 then 8 else 5 end)),
  situacao text not null check (situacao in ('carie', 'fratura', 'restauracao_defeito', 'restauracao', 'selante', 'canal_indicado', 'canal',
    'coroa_indicada', 'coroa', 'extracao_indicada', 'implante', 'ausente', 'incluso', 'higido')),
  faces text[] not null default '{}' check (faces <@ array['V', 'L', 'M', 'D', 'O']),
  observacao text,
  profissional_nome text,
  created_at timestamptz not null default now(),
  anulado_em timestamptz,
  anulado_por text,
  anulado_motivo text,
  constraint odontograma_faces_check check (situacao = 'higido'
    or (cardinality(faces) > 0) = (situacao in ('carie', 'fratura', 'restauracao_defeito', 'restauracao', 'selante')))
);
create index if not exists idx_odontograma_registros_paciente on public.odontograma_registros (paciente_id, created_at desc);
create index if not exists idx_odontograma_registros_evolucao on public.odontograma_registros (evolucao_id);
alter table public.users add column if not exists especialidades uuid[] not null default '{}';
alter table public.contratos_modelo add column if not exists especialidades uuid[] not null default '{}';
-- ficha: cópia das perguntas da especialidade com as respostas; mudar o modelo não mexe no que já foi escrito.
alter table public.anamneses add column if not exists ficha jsonb;
alter table public.evolucoes add column if not exists ficha jsonb;

-- Painel de chamada: quem chegou hoje, em que situação está e para que sala foi chamado.
-- horario vazio = chegou sem agendamento. Os nomes são cópias, para o histórico não depender dos cadastros.
do $$
begin
  if to_regclass('public.fila_atendimento') is not null then
    return;
  end if;
  create table public.salas (
    id uuid primary key default gen_random_uuid(),
    nome text not null check (length(trim(nome)) > 0),
    ativo boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create table public.fila_atendimento (
    id uuid primary key default gen_random_uuid(),
    agendamento_id uuid not null unique references public.agendamentos(id) on delete cascade,
    paciente_id uuid not null references public.pacientes(id) on delete cascade,
    profissional_id uuid references public.users(id) on delete set null,
    sala_id uuid references public.salas(id) on delete set null,
    paciente_nome text not null,
    profissional_nome text,
    sala_nome text,
    horario text,
    prioridade text not null default 'normal' check (prioridade in ('normal', 'prioritario')),
    situacao text not null default 'aguardando' check (situacao in ('aguardando', 'chamado', 'em_atendimento', 'finalizado', 'retirado')),
    chegou_em timestamptz not null default now(),
    chamado_em timestamptz,
    chamadas int not null default 0,
    iniciado_em timestamptz,
    encerrado_em timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  -- Carga única: permissões novas nos perfis padrão que já existiam.
  update public.roles set permissions = permissions || '["painel.view"]'
    where code in ('SECRETARIA', 'DIRETORIA') and not permissions ? 'painel.view';
  update public.roles set permissions = permissions || '["salas.manage"]'
    where code = 'SECRETARIA' and not permissions ? 'salas.manage';
end $$;

-- Atendimento: rascunho enquanto o profissional escreve; concluído, não muda mais (ver guard_evolucoes).
-- Correção entra como complemento, com autor e data. Registros antigos têm concluido_em vazio e seguem editáveis.
alter table public.evolucoes add column if not exists concluido_em timestamptz;
create table if not exists public.evolucao_complementos (
  id uuid primary key default gen_random_uuid(),
  evolucao_id uuid not null references public.evolucoes(id) on delete cascade,
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  texto text not null check (length(trim(texto)) > 0),
  autor_id uuid references public.users(id) on delete set null,
  autor_nome text,
  created_at timestamptz not null default now()
);
create index if not exists idx_evolucao_complementos_paciente on public.evolucao_complementos (paciente_id);
-- liberado_em: o paciente vê o documento no portal. paciente_cpf: cópia do cadastro na emissão.
alter table public.documentos_clinicos
  add column if not exists evolucao_id uuid references public.evolucoes(id) on delete set null,
  add column if not exists liberado_em timestamptz,
  add column if not exists paciente_cpf text;

-- Quando cada profissional atende (0 = domingo). Serve para mostrar os horários livres; `online` = o paciente
-- também pode escolher pelo portal. Horas em texto HH:MM, como em agendamentos.
create table if not exists public.horarios_atendimento (
  id uuid primary key default gen_random_uuid(),
  profissional_id uuid not null references public.users(id) on delete cascade,
  dia_semana smallint not null check (dia_semana between 0 and 6),
  inicio text not null check (inicio ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  fim text not null check (fim ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  duracao int not null default 50 check (duracao between 5 and 480),
  online boolean not null default false,
  created_at timestamptz not null default now(),
  constraint horarios_atendimento_periodo check (fim > inicio)
);
create index if not exists idx_horarios_atendimento_profissional on public.horarios_atendimento (profissional_id, dia_semana);
-- Férias, feriado, curso. Sem profissional = a clínica toda; sem horas = o dia inteiro.
create table if not exists public.agenda_bloqueios (
  id uuid primary key default gen_random_uuid(),
  profissional_id uuid references public.users(id) on delete cascade,
  inicio date not null,
  fim date not null,
  hora_inicio text check (hora_inicio ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  hora_fim text check (hora_fim ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  motivo text not null check (length(trim(motivo)) > 0),
  created_at timestamptz not null default now(),
  constraint agenda_bloqueios_periodo check (fim >= inicio),
  constraint agenda_bloqueios_horas check ((hora_inicio is null) = (hora_fim is null) and (hora_inicio is null or hora_fim > hora_inicio))
);
-- encaixe: marcado de propósito fora dos horários livres. origem online: o paciente marcou pelo portal.
alter table public.agendamentos
  add column if not exists encaixe boolean not null default false,
  add column if not exists origem text not null default 'clinica' check (origem in ('clinica', 'online')),
  add column if not exists motivo text,
  add column if not exists cancelado_motivo text,
  add column if not exists lembrete_em timestamptz;
create index if not exists idx_agendamentos_profissional_dia on public.agendamentos (profissional_id, data);

-- Central de Integração: um provedor por serviço em cada empresa. A chave não fica aqui: ver integracao_segredos.
create table if not exists public.integracao_configs (
  id uuid primary key default gen_random_uuid(),
  servico text not null, -- ver integracao_configs_servico_check
  provedor text not null check (provedor ~ '^[a-z0-9_]{2,30}$'),
  opcoes jsonb not null default '{}' check (jsonb_typeof(opcoes) = 'object'),
  ativo boolean not null default false,
  aceite boolean not null default false,
  limite_mes bigint check (limite_mes > 0), -- IA: tokens; transcrição: minutos; WhatsApp: mensagens. Vazio: sem limite.
  limite_usuario_mes bigint check (limite_usuario_mes > 0),
  limite_resposta int not null default 16000 check (limite_resposta between 1000 and 32000),
  -- Daqui para baixo quem preenche é o servidor (ver guard_integracao_configs).
  chave_final text,
  chave_em timestamptz,
  testado_em timestamptz,
  teste_ok boolean,
  teste_mensagem text,
  aceite_em timestamptz,
  aceite_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.integracao_configs drop constraint if exists integracao_configs_servico_check;
alter table public.integracao_configs add constraint integracao_configs_servico_check check (servico in ('ia', 'transcricao', 'whatsapp', 'assinatura'));
-- Chave do provedor, cifrada. Sem política de acesso: só as Edge Functions leem (service role).
create table if not exists public.integracao_segredos (
  id uuid primary key default gen_random_uuid(),
  config_id uuid not null unique references public.integracao_configs(id) on delete cascade,
  cifrado text not null,
  created_at timestamptz not null default now()
);
-- Tokens de cada pedido à IA. Nunca guarda o texto enviado nem a resposta.
create table if not exists public.ia_uso (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid, -- vazio quando é o suporte
  usuario_nome text,
  provedor text not null,
  modelo text not null,
  situacao text not null default 'reservado' check (situacao in ('reservado', 'concluido', 'erro')),
  tokens_reservados int not null default 0,
  tokens_entrada int not null default 0,
  tokens_saida int not null default 0,
  -- Pedido sem retorno conta pelo máximo que poderia ter gasto.
  tokens_total int generated always as (case when situacao = 'reservado' then tokens_reservados else tokens_entrada + tokens_saida end) stored,
  created_at timestamptz not null default now()
);
create table if not exists public.whatsapp_envios (
  id uuid primary key default gen_random_uuid(),
  agendamento_id uuid not null references public.agendamentos(id) on delete cascade,
  data date not null,
  horario text not null,
  situacao text not null default 'enviando' check (situacao in ('enviando', 'enviado', 'erro')),
  automatico boolean not null default false,
  usuario_nome text,
  mensagem_id text,
  erro text,
  created_at timestamptz not null default now()
);
-- Gravação da sessão: quem autorizou e a transcrição, que só existe enquanto o atendimento é rascunho.
-- O áudio nunca é guardado. A linha fica como prova da autorização.
create table if not exists public.sessao_gravacoes (
  id uuid primary key default gen_random_uuid(),
  evolucao_id uuid not null references public.evolucoes(id) on delete cascade,
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  profissional_id uuid references public.users(id) on delete set null,
  profissional_nome text,
  autorizado_por text not null check (autorizado_por in ('paciente', 'responsavel')),
  autorizado_nome text not null check (length(trim(autorizado_nome)) > 2),
  autorizado_forma text not null check (autorizado_forma in ('verbal', 'escrita')),
  autorizado_em timestamptz not null default now(),
  retirada_em timestamptz, -- o paciente voltou atrás
  created_at timestamptz not null default now()
);
create index if not exists idx_sessao_gravacoes_evolucao on public.sessao_gravacoes (evolucao_id);
-- Aviso, no prontuário, de que houve gravação e IA. Quem escreve é o banco (ver guard_evolucoes).
alter table public.evolucoes add column if not exists apoio_ia text;
-- Quando um texto escrito pela IA entrou neste atendimento.
alter table public.evolucoes add column if not exists ia_em timestamptz;
-- Segundos de cada áudio enviado para transcrever. O áudio e o texto ficam em paciente_arquivos.
create table if not exists public.transcricao_uso (
  id uuid primary key default gen_random_uuid(),
  gravacao_id uuid references public.sessao_gravacoes(id) on delete set null,
  usuario_id uuid,
  usuario_nome text,
  provedor text not null,
  modelo text not null,
  situacao text not null default 'reservado' check (situacao in ('reservado', 'concluido', 'erro')),
  segundos int not null check (segundos > 0),
  created_at timestamptz not null default now()
);
-- Um lembrete por horário marcado: remarcar permite outro.
create unique index if not exists whatsapp_envios_um_por_horario on public.whatsapp_envios (agendamento_id, data, horario) where situacao <> 'erro';
alter table public.pacientes add column if not exists sem_lembrete_whatsapp boolean not null default false;
-- Arquivo ligado a um atendimento. Som e vídeo identificam a pessoa: guardam quem autorizou (LGPD, art. 11).
alter table public.paciente_arquivos
  add column if not exists evolucao_id uuid references public.evolucoes(id) on delete set null,
  add column if not exists descricao text,
  add column if not exists autorizado_por text;
-- Áudio gravado na tela: 'relato' é só a voz do profissional; 'conversa' é a sessão, com autorização em sessao_gravacoes.
-- A transcrição é a original do provedor e ninguém a altera; o texto corrigido vai para o atendimento ou o relatório.
alter table public.paciente_arquivos
  add column if not exists origem text check (origem in ('relato', 'conversa')),
  add column if not exists gravacao_id uuid references public.sessao_gravacoes(id) on delete set null,
  add column if not exists segundos int check (segundos > 0),
  add column if not exists transcricao text check (length(transcricao) <= 400000),
  add column if not exists transcrito_em timestamptz;
create index if not exists idx_paciente_arquivos_gravacao on public.paciente_arquivos (gravacao_id) where gravacao_id is not null;
alter table public.transcricao_uso add column if not exists arquivo_id uuid references public.paciente_arquivos(id) on delete set null;
create index if not exists idx_transcricao_uso_arquivo on public.transcricao_uso (arquivo_id);
create index if not exists idx_paciente_arquivos_evolucao on public.paciente_arquivos (evolucao_id);
-- Como a pessoa quer ser chamada. O nome civil continua em nome_completo, para recibo, nota, contrato e autorização.
alter table public.pacientes add column if not exists nome_social text;
-- Cópia do nome social na emissão; mostrar_nome_civil = o impresso traz os dois nomes.
alter table public.documentos_clinicos
  add column if not exists paciente_nome_social text,
  add column if not exists mostrar_nome_civil boolean not null default true;
-- PDF assinado fora do sistema (certificado digital ou gov.br) e anexado ao documento emitido.
alter table public.documentos_clinicos
  add column if not exists assinado_caminho text,
  add column if not exists assinado_em timestamptz,
  add column if not exists assinado_por text;

-- Recibo, cobrança e repasse. Quem recebe o repasse de cada pagamento é o profissional da consulta.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pagamentos' and column_name = 'profissional_id') then
    alter table public.pagamentos add column profissional_id uuid references public.users(id) on delete set null;
    alter table public.pagamentos add column profissional_nome text;
    -- Só na primeira vez: depois, o que a clínica mudar fica como ela deixou.
    update public.pagamentos p set profissional_id = u.id, profissional_nome = u.full_name
      from public.agendamentos a join public.users u on u.id = a.profissional_id where a.id = p.agendamento_id;
  end if;
end $$;
alter table public.pagamentos add column if not exists cobrado_em timestamptz;
alter table public.clinicas add column if not exists chave_pix text;
-- O recibo guarda uma cópia de tudo que imprime: mudar o cadastro depois não muda o que foi entregue.
-- Só as funções recibo_* gravam aqui.
create table if not exists public.recibos (
  id uuid primary key default gen_random_uuid(),
  numero int not null,
  pagamento_id uuid not null references public.pagamentos(id) on delete restrict,
  paciente_id uuid not null references public.pacientes(id) on delete restrict,
  profissional_id uuid references public.users(id) on delete set null,
  paciente_nome text not null,
  paciente_cpf text,
  pagador_nome text not null,
  pagador_documento text,
  valor numeric(12, 2) not null check (valor > 0),
  data_pagamento date not null,
  forma_pagamento text,
  descricao text not null,
  emissor jsonb not null,
  emitido_por text,
  receita_saude_em timestamptz, -- saiu no arquivo para o Carnê-Leão
  cancelado_em timestamptz,
  cancelado_por text,
  cancelado_motivo text,
  created_at timestamptz not null default now()
);
create index if not exists idx_recibos_pagamento on public.recibos (pagamento_id);
create table if not exists public.repasse_regras (
  id uuid primary key default gen_random_uuid(),
  profissional_id uuid not null references public.users(id) on delete cascade,
  tipo text not null check (tipo in ('percentual', 'fixo')),
  valor numeric(12, 2) not null check (valor > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (tipo = 'fixo' or valor <= 100)
);
create unique index if not exists repasse_regras_uma_por_profissional on public.repasse_regras (profissional_id);
-- Fechamento do período. Só as funções repasse_* gravam aqui.
create table if not exists public.repasses (
  id uuid primary key default gen_random_uuid(),
  profissional_id uuid references public.users(id) on delete set null,
  profissional_nome text not null,
  de date not null,
  ate date not null,
  regra_tipo text not null,
  regra_valor numeric(12, 2) not null,
  quantidade int not null default 0,
  recebido numeric(14, 2) not null default 0,
  valor numeric(14, 2) not null default 0,
  titulo_id uuid references public.titulos(id) on delete restrict,
  fechado_por text,
  cancelado_em timestamptz,
  cancelado_por text,
  cancelado_motivo text,
  created_at timestamptz not null default now()
);
create table if not exists public.repasse_itens (
  id uuid primary key default gen_random_uuid(),
  repasse_id uuid not null references public.repasses(id) on delete cascade,
  pagamento_id uuid not null references public.pagamentos(id) on delete restrict,
  ativo boolean not null default true,
  paciente_nome text,
  descricao text,
  data_pagamento date not null,
  recebido numeric(12, 2) not null,
  valor numeric(12, 2) not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_repasse_itens_repasse on public.repasse_itens (repasse_id);
create unique index if not exists repasse_itens_um_por_pagamento on public.repasse_itens (pagamento_id) where ativo;

create or replace function public.tabelas_da_clinica()
returns setof text as $$
  select c.relname::text from pg_catalog.pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and c.relname not in ('clinicas', 'google_conexoes', 'suporte_acessos', 'empresas_pendentes');
$$ language sql stable set search_path = '';
revoke execute on function public.tabelas_da_clinica() from public, anon, authenticated;

do $$
declare
  t text;
  f record;
  primeira uuid := (select id from public.clinicas where not administradora order by created_at, id limit 1);
begin
  for t in select * from public.tabelas_da_clinica() loop
    if not exists (select 1 from information_schema.columns
        where table_schema = 'public' and table_name = t and column_name = 'clinica_id') then
      -- O que já existia passa a ser da primeira clínica (valor constante: não dispara triggers).
      execute format('alter table public.%I add column clinica_id uuid default %L', t, primeira);
      execute format('alter table public.%I alter column clinica_id set default public.clinica_atual()', t);
      execute format('alter table public.%I add constraint %I foreign key (clinica_id) references public.clinicas(id)', t, t || '_clinica_fkey');
      -- Só o usuário pode ficar sem clínica: conta criada por fora, ainda sem vínculo.
      if t <> 'users' then
        execute format('alter table public.%I alter column clinica_id set not null', t);
      end if;
    end if;
    if not exists (select 1 from pg_constraint where conname = t || '_clinica_id_key' and conrelid = format('public.%I', t)::regclass) then
      execute format('alter table public.%I add constraint %I unique (clinica_id, id)', t, t || '_clinica_id_key');
    end if;
  end loop;

  -- Códigos e números se repetem entre clínicas.
  for f in select c.conrelid::regclass::text tabela, c.conrelid::regclass::oid oid, c.conname, a.attname
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'u' and cardinality(c.conkey) = 1
        and (c.conrelid::regclass::text, a.attname) in (values ('roles', 'code'), ('centros_custo', 'codigo'), ('plano_contas', 'codigo'), ('chamados', 'numero'),
          ('public.roles', 'code'), ('public.centros_custo', 'codigo'), ('public.plano_contas', 'codigo'), ('public.chamados', 'numero')) loop
    execute format('alter table %s drop constraint %I', f.tabela, f.conname);
    execute format('alter table %s add constraint %I unique (clinica_id, %I)', f.tabela, f.conname, f.attname);
  end loop;

  for f in select c.conrelid::regclass::text origem, c.confrelid::regclass::text destino, c.conname, a.attname,
        case c.confdeltype when 'c' then 'on delete cascade' when 'r' then 'on delete restrict'
          when 'n' then format('on delete set null (%I)', a.attname) else '' end acao
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      join pg_class o on o.oid = c.conrelid join pg_class d on d.oid = c.confrelid
      where c.contype = 'f' and cardinality(c.conkey) = 1 and a.attname <> 'clinica_id'
        and o.relnamespace = 'public'::regnamespace and d.relnamespace = 'public'::regnamespace
        and o.relname in (select * from public.tabelas_da_clinica()) and d.relname in (select * from public.tabelas_da_clinica()) loop
    execute format('alter table %s drop constraint %I', f.origem, f.conname);
    execute format('alter table %s add constraint %I foreign key (clinica_id, %I) references %s (clinica_id, id) %s',
      f.origem, f.conname, f.attname, f.destino, f.acao);
  end loop;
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

-- Super Admin da plataforma: administrador ativo da empresa Administradora.
create or replace function public.plataforma_admin()
returns boolean as $$
  select exists (
    select 1 from public.users u join public.clinicas c on c.id = u.clinica_id
    where u.id = auth.uid() and u.status = 'ativo' and c.administradora and public.role_is_admin(u.role_id, u.role)
  );
$$ language sql security definer stable set search_path = '';
revoke execute on function public.plataforma_admin() from public, anon;
grant execute on function public.plataforma_admin() to authenticated;

-- Permissões efetivas: role_id tem precedência; sem ele, vale o código do papel.
create or replace function public.role_permissions(p_role_id uuid, p_role text)
returns jsonb as $$
  select case
    when public.role_is_admin(p_role_id, p_role) then '["*"]'::jsonb
    else coalesce((
      select r.permissions from public.roles r
      where r.id = p_role_id or (lower(r.code) = lower(p_role) and r.clinica_id = public.clinica_atual())
      order by (r.id = p_role_id) desc nulls last
      limit 1
    ), '[]'::jsonb)
  end;
$$ language sql security definer stable set search_path = '';

-- Usuário inexistente, inativo, sem clínica ou de clínica suspensa não tem permissão alguma.
-- Clínica atual diferente da própria só acontece no suporte (ver clinica_atual): acesso total.
create or replace function public.current_user_permissions()
returns jsonb as $$
  select coalesce((
    select case when u.clinica_id = atual.id then public.role_permissions(u.role_id, u.role)
      when public.plataforma_admin() then '["*"]'::jsonb end
    from public.users u, (select public.clinica_atual() id) atual
    where u.id = auth.uid() and u.status = 'ativo' and atual.id is not null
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
  where au.id = auth.uid() and p.acesso_plataforma_ativo and p.clinica_id = public.clinica_atual();
$$ language sql security definer stable set search_path = '';

-- Pacientes liberados para o profissional logado (opcionalmente por tipo de vínculo) e os livres.
create or replace function public.current_user_pacientes_acesso(p_tipo text default null)
returns setof uuid as $$
  select a.paciente_id
  from public.paciente_acessos a
  where a.profissional_id = auth.uid() and (p_tipo is null or a.tipo = p_tipo)
  union
  select p.id
  from public.pacientes p
  where p_tipo is null and p.atendimento_livre and p.clinica_id = public.clinica_atual()
    and public.current_user_has_permission('prontuarios.manage');
$$ language sql security definer stable set search_path = '';

-- Equipe que atende: só nome e especialidade, para agendar e compartilhar sem
-- expor a tabela users inteira a quem não gerencia usuários.
create or replace function public.listar_profissionais()
returns table (id uuid, full_name text, especialidade text) as $$
  select u.id, u.full_name, u.especialidade
  from public.users u
  where u.status = 'ativo' and u.clinica_id = public.clinica_atual()
    and public.role_permissions(u.role_id, u.role) ?| array['*', 'prontuarios.manage']
    and public.current_user_has_any(
      'agenda.view', 'agenda.manage', 'agendamentos.view', 'agendamentos.manage',
      'prontuarios.compartilhar', 'pacientes.manage', 'pacientes.acessos.manage', 'financeiro.view', 'financeiro.manage')
  order by u.full_name;
$$ language sql security definer stable set search_path = '';

revoke execute on function
  public.role_is_admin(uuid, text), public.role_permissions(uuid, text),
  public.current_user_permissions(), public.current_user_role(),
  public.current_user_is_admin(), public.current_user_has_permission(text),
  public.current_user_has_any(text[]), public.current_user_paciente_ids(),
  public.current_user_pacientes_acesso(text), public.listar_profissionais()
  from public, anon;
-- Uso interno: responderiam sobre perfis de outra clínica.
revoke execute on function public.role_is_admin(uuid, text), public.role_permissions(uuid, text) from authenticated;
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
-- A clínica vem do convite; sem ele, da clínica que liberou o portal para o e-mail; sem nenhum
-- dos dois, fica vazia (nada é visível), a não ser que exista uma única clínica.
create or replace function public.handle_new_user()
returns trigger as $$
declare
  clinica uuid;
  pedido text := new.raw_user_meta_data ->> 'empresa_pendente';
begin
  -- Empresa nova: nasce aqui, junto com a conta. Se algo falhar, a conta também não é criada.
  if pedido is not null then
    perform public.empresa_concluir(pedido, new.id, new.email);
    return new;
  end if;
  select clinica_id into clinica from public.convites
    where email = lower(new.email) and created_at > now() - interval '1 hour' order by created_at desc limit 1;
  if clinica is null then
    select clinica_id into clinica from public.pacientes
      where lower(email) = lower(new.email) and acesso_plataforma_ativo order by created_at desc limit 1;
  end if;
  delete from public.convites where email = lower(new.email);
  insert into public.users (clinica_id, id, email, full_name, role)
  values (
    coalesce(clinica, public.clinica_atual()),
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
--   select public.criar_clinica('Nome da empresa', 'email-do-admin');
-- Em banco com uma clínica só e sem administrador:
--   update public.users set role = 'SUPER_ADMIN' where email = 'email-do-admin';

create or replace function public.guard_users_write()
returns trigger as $$
begin
  if auth.uid() is not null and tg_op = 'UPDATE' and new.clinica_id is distinct from old.clinica_id then
    -- Exceção: vincular_portal, que só dá clínica a quem não tem (não é alcançável pela API).
    if old.clinica_id is null and pg_trigger_depth() > 1 then
      return new;
    end if;
    raise exception 'O usuário não pode mudar de clínica.' using errcode = '42501';
  end if;
  if auth.uid() is null or public.current_user_is_admin() then
    return new;
  end if;
  -- Exceção: especialidade renomeada atualiza o texto dos profissionais (ver especialidade_mudou).
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1
     and (to_jsonb(new) - array['especialidade', 'updated_at']) is not distinct from (to_jsonb(old) - array['especialidade', 'updated_at']) then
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

-- Primeiro passo da função redefinir-senha: confere quem pede, registra e exige a troca no acesso.
create or replace function public.preparar_nova_senha(p_usuario uuid)
returns void as $$
declare
  alvo public.users;
begin
  select * into alvo from public.users where id = p_usuario and clinica_id = public.clinica_atual();
  if alvo.id is null or not public.current_user_has_permission('security.users.manage') then
    raise exception 'Você não pode redefinir a senha deste usuário.' using errcode = '42501';
  end if;
  if alvo.id = auth.uid() then
    raise exception 'Para a sua própria senha, use Alterar senha.' using errcode = '42501';
  end if;
  -- Quem define a senha entra como a pessoa: só vale para quem tem as mesmas permissões ou menos.
  if not public.current_user_is_admin() and not public.current_user_permissions() @> public.role_permissions(alvo.role_id, alvo.role) then
    raise exception 'Você não pode redefinir a senha de alguém com mais permissões que você.' using errcode = '42501';
  end if;
  update public.users set must_change_password = true where id = alvo.id;
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
    values (alvo.clinica_id, 'USER_PASSWORD_RESET', 'User', alvo.id::text, 'Redefiniu a senha de ' || alvo.email || '.');
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.preparar_nova_senha(uuid) from public, anon;
grant execute on function public.preparar_nova_senha(uuid) to authenticated;

-- Limite de usuários da assinatura: equipe ativa, sem contar pacientes. Reduzir o limite não tira
-- ninguém; só impede novas entradas.
create or replace function public.equipe_ativa(p_clinica uuid)
returns int as $$
  select count(*)::int from public.users where clinica_id = p_clinica and status = 'ativo' and upper(role) <> 'PACIENTE';
$$ language sql security definer stable set search_path = '';

create or replace function public.guard_limite_usuarios()
returns trigger as $$
declare
  limite int;
  novo jsonb := to_jsonb(new);
  velho jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
begin
  -- Em convites, o perfil pretendido: recusa antes de a conta de login ser criada.
  if upper(coalesce(novo ->> 'role', novo ->> 'perfil', 'PACIENTE')) = 'PACIENTE' or novo ->> 'status' = 'inativo'
     or (velho ->> 'status' = 'ativo' and upper(velho ->> 'role') <> 'PACIENTE' and velho ->> 'clinica_id' = novo ->> 'clinica_id') then
    return new;
  end if;
  select limite_usuarios into limite from public.assinaturas where clinica_id = new.clinica_id;
  if limite is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('usuarios' || new.clinica_id::text));
  if public.equipe_ativa(new.clinica_id) >= limite then
    raise exception 'A assinatura permite % usuários ativos. Bloqueie um usuário ou fale com o CliniCare para ampliar.', limite using errcode = '23514';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.equipe_ativa(uuid) from public, anon, authenticated;
drop trigger if exists guard_limite_usuarios on public.users;
create trigger guard_limite_usuarios before insert or update on public.users
  for each row execute function public.guard_limite_usuarios();
drop trigger if exists guard_limite_usuarios on public.convites;
create trigger guard_limite_usuarios before insert on public.convites
  for each row execute function public.guard_limite_usuarios();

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
  -- Nem o administrador: o recibo é comprovante de quem pagou.
  if auth.uid() is not null and (exists (select 1 from public.recibos where paciente_id = old.id)
      or exists (select 1 from public.repasse_itens i join public.pagamentos p on p.id = i.pagamento_id where p.paciente_id = old.id)) then
    raise exception 'Paciente com recibo ou repasse não pode ser excluído. Inative o cadastro.' using errcode = '42501';
  end if;
  if auth.uid() is not null and not public.current_user_is_admin() and (
    exists (select 1 from public.evolucoes where paciente_id = old.id)
    or exists (select 1 from public.anamneses where paciente_id = old.id)
    or exists (select 1 from public.relatorios_gerados where paciente_id = old.id)
    or exists (select 1 from public.paciente_arquivos where paciente_id = old.id)
    or exists (select 1 from public.documentos_clinicos where paciente_id = old.id)
    or exists (select 1 from public.odontograma_registros where paciente_id = old.id)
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

-- Agendar com um profissional libera o paciente para ele, quando quem agenda enxerga todos os
-- pacientes. O profissional que agenda com um colega compartilha o paciente, se puder; ninguém
-- libera acesso para si mesmo pela agenda. Paciente livre continua livre.
create or replace function public.link_agendamento_acesso()
returns trigger as $$
begin
  if new.paciente_id is null or new.profissional_id is null or new.status = 'cancelado'
     or (tg_op = 'UPDATE' and (new.paciente_id, new.profissional_id)
         is not distinct from (old.paciente_id, old.profissional_id))
     or exists (select 1 from public.pacientes where id = new.paciente_id and atendimento_livre) then
    return new;
  end if;
  if auth.uid() is not null and not public.current_user_has_permission('pacientes.view_all') then
    if new.profissional_id = auth.uid() or exists (select 1 from public.paciente_acessos
        where paciente_id = new.paciente_id and profissional_id = new.profissional_id) then
      return new;
    end if;
    if not public.current_user_has_permission('prontuarios.compartilhar')
       or new.paciente_id not in (select public.current_user_pacientes_acesso('atendimento')) then
      raise exception 'Este profissional não tem acesso ao paciente. Peça a quem o atende para compartilhar.' using errcode = '42501';
    end if;
    insert into public.paciente_acessos (clinica_id, paciente_id, profissional_id, tipo)
      values (new.clinica_id, new.paciente_id, new.profissional_id, 'compartilhado');
    return new;
  end if;
  insert into public.paciente_acessos (clinica_id, paciente_id, profissional_id, tipo)
  values (new.clinica_id, new.paciente_id, new.profissional_id, 'atendimento')
  on conflict (paciente_id, profissional_id) do update set tipo = 'atendimento';
  return new;
end;
$$ language plpgsql security definer set search_path = '';

drop trigger if exists link_agendamento_acesso on public.agendamentos;
create trigger link_agendamento_acesso
  after insert or update on public.agendamentos
  for each row execute function public.link_agendamento_acesso();

-- Nome usado para chamar a pessoa: agenda, fila, painel da TV e mensagens. Uso interno.
create or replace function public.nome_tratamento(p public.pacientes)
returns text as $$
  select coalesce(nullif(trim(p.nome_social), ''), p.nome_completo);
$$ language sql immutable set search_path = '';
revoke execute on function public.nome_tratamento(public.pacientes) from public, anon, authenticated;

-- O nome na consulta vem sempre do cadastro, não do que a tela enviou.
create or replace function public.carimbar_nome_paciente()
returns trigger as $$
begin
  if tg_op = 'UPDATE' and (new.paciente_id, new.paciente_nome) is not distinct from (old.paciente_id, old.paciente_nome) then
    return new;
  end if;
  new.paciente_nome := coalesce((select public.nome_tratamento(p) from public.pacientes p
    where p.id = new.paciente_id and p.clinica_id = new.clinica_id), new.paciente_nome);
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists carimbar_nome_paciente on public.agendamentos;
create trigger carimbar_nome_paciente before insert or update on public.agendamentos
  for each row execute function public.carimbar_nome_paciente();

-- Mudou o nome no cadastro: as consultas por vir e a fila passam a usar o novo. O que já passou fica como foi.
create or replace function public.propagar_nome_paciente()
returns trigger as $$
declare
  nome text := public.nome_tratamento(new);
begin
  if nome is not distinct from public.nome_tratamento(old) then
    return new;
  end if;
  update public.agendamentos set paciente_nome = nome
    where paciente_id = new.id and data >= public.hoje() and status in ('agendado', 'confirmado', 'em_atendimento');
  update public.fila_atendimento set paciente_nome = nome, updated_at = now()
    where paciente_id = new.id and situacao in ('aguardando', 'chamado', 'em_atendimento');
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists propagar_nome_paciente on public.pacientes;
create trigger propagar_nome_paciente after update of nome_completo, nome_social on public.pacientes
  for each row execute function public.propagar_nome_paciente();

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

-- Só definir_equipe_do_paciente muda a marca de paciente livre. Sem security definer de propósito:
-- current_user mostra se a gravação veio direto da API ou de dentro daquela função.
create or replace function public.guard_atendimento_livre()
returns trigger as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.atendimento_livre := false;
    else
      new.atendimento_livre := old.atendimento_livre;
    end if;
  end if;
  return new;
end;
$$ language plpgsql set search_path = '';

drop trigger if exists guard_atendimento_livre on public.pacientes;
create trigger guard_atendimento_livre
  before insert or update on public.pacientes
  for each row execute function public.guard_atendimento_livre();

-- Cadastro em lote, de uma planilha já conferida na tela: entra tudo ou nada. Quem já existe é pulado e devolvido
-- pela posição na lista. Mesma pessoa = mesmo CPF, ou mesmo nome com o mesmo nascimento ou telefone quando falta o CPF em um dos dois.
-- p_profissional: quem atende todos; nulo = qualquer profissional. Só para quem enxerga todos os pacientes.
create or replace function public.importar_pacientes(p_pacientes jsonb, p_profissional uuid default null)
returns jsonb as $$
declare
  empresa uuid := public.clinica_atual();
  pular bigint[];
  novos uuid[];
begin
  if empresa is null or not public.current_user_has_permission('pacientes.manage') or not public.current_user_has_permission('pacientes.view_all') then
    raise exception 'Só a recepção e o administrador importam pacientes.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_pacientes) is distinct from 'array' or jsonb_array_length(p_pacientes) not between 1 and 1000 then
    raise exception 'Importe de 1 a 1.000 pacientes por vez.' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_array_elements(p_pacientes) j where coalesce(trim(j ->> 'nome_completo'), '') = '') then
    raise exception 'Há paciente sem nome na lista.' using errcode = '23514';
  end if;
  if p_profissional is not null and p_profissional not in (select id from public.listar_profissionais()) then
    raise exception 'Escolha um profissional ativo da clínica.' using errcode = '23514';
  end if;
  -- Duas importações ao mesmo tempo: a segunda espera e vê o que a primeira cadastrou.
  perform pg_advisory_xact_lock(hashtextextended('importar_pacientes' || empresa::text, 0));

  with todos as materialized (
    select x.ord, lower(trim(x.nome)) nome, x.nascimento, regexp_replace(coalesce(x.cpf, ''), '\D', '', 'g') cpf, regexp_replace(coalesce(x.fone, ''), '\D', '', 'g') fone
    from (select 0::bigint ord, p.nome_completo nome, p.data_nascimento nascimento, p.cpf, p.telefone fone from public.pacientes p where p.clinica_id = empresa
      union all
      select n, j ->> 'nome_completo', nullif(j ->> 'data_nascimento', '')::date, j ->> 'cpf', j ->> 'telefone' from jsonb_array_elements(p_pacientes) with ordinality l(j, n)) x
  )
  select coalesce(array_agg(l.ord order by l.ord), '{}') into pular from todos l where l.ord > 0 and (
    exists (select 1 from todos t where t.cpf = l.cpf and t.ord < l.ord and l.cpf <> '')
    or exists (select 1 from todos t where t.nome = l.nome and t.nascimento = l.nascimento and t.ord < l.ord and (t.cpf = '' or l.cpf = ''))
    or exists (select 1 from todos t where t.nome = l.nome and t.fone = l.fone and t.ord < l.ord and l.fone <> ''
      and (t.cpf = '' or l.cpf = '') and (t.nascimento is null or l.nascimento is null)));

  with criados as (
    insert into public.pacientes (clinica_id, nome_completo, nome_social, cpf, data_nascimento, telefone, telefone_emergencia, email, endereco, cidade, estado, cep,
        convenio, numero_convenio, valor_sessao, observacoes, nome_responsavel_legal, cpf_responsavel_legal, telefone_responsavel_legal, email_responsavel_legal, parentesco,
        tipo_pagamento, responsavel_financeiro_tipo, eh_proprio_responsavel_financeiro, atendimento_livre)
      select empresa, trim(r.nome_completo), r.nome_social, r.cpf, r.data_nascimento, r.telefone, r.telefone_emergencia, r.email, r.endereco, r.cidade, r.estado, r.cep,
        r.convenio, r.numero_convenio, coalesce(r.valor_sessao, 0), r.observacoes, r.nome_responsavel_legal, r.cpf_responsavel_legal, r.telefone_responsavel_legal, r.email_responsavel_legal, r.parentesco,
        case when coalesce(r.convenio, '') = '' then 'particular' else 'convenio' end,
        case when coalesce(r.nome_responsavel_legal, '') = '' then 'proprio_paciente' else 'responsavel_legal' end, coalesce(r.nome_responsavel_legal, '') = '', p_profissional is null
      from jsonb_array_elements(p_pacientes) with ordinality l(j, n) cross join lateral jsonb_populate_record(null::public.pacientes, l.j) r
      where l.n <> all(pular) order by l.n
      returning id)
  select coalesce(array_agg(id), '{}') into novos from criados;
  if p_profissional is not null then
    insert into public.paciente_acessos (clinica_id, paciente_id, profissional_id, tipo) select empresa, x, p_profissional, 'atendimento' from unnest(novos) x
      on conflict (paciente_id, profissional_id) do nothing;
  end if;
  if cardinality(novos) > 0 then
    insert into public.audit_logs (clinica_id, action, entity, details)
      values (empresa, 'CREATE', 'Paciente', format('Importou %s paciente(s) de uma planilha.', cardinality(novos)));
  end if;
  return jsonb_build_object('criados', cardinality(novos), 'repetidos', to_jsonb(pular));
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.importar_pacientes(jsonb, uuid) from public, anon;
grant execute on function public.importar_pacientes(jsonb, uuid) to authenticated;

-- Define quem atende e com quem o paciente é compartilhado; a lista substitui a anterior.
-- Ninguém atendendo = paciente livre. A recepção e o administrador definem de qualquer paciente;
-- o profissional, só do que ele mesmo cadastrou, atende e ninguém mais atribuiu.
create or replace function public.definir_equipe_do_paciente(p_paciente uuid, p_atende uuid[], p_compartilha uuid[] default '{}')
returns void as $$
declare
  pac public.pacientes;
  atende uuid[] := coalesce(p_atende, '{}');
  compartilha uuid[] := case when cardinality(p_atende) > 0 then coalesce(p_compartilha, '{}') else '{}' end;
begin
  select * into pac from public.pacientes where id = p_paciente and clinica_id = public.clinica_atual() for update;
  if pac.id is null or not (
    public.current_user_has_permission('pacientes.acessos.manage')
    or (public.current_user_has_permission('pacientes.manage') and (
      public.current_user_has_permission('pacientes.view_all')
      or (pac.criado_por = auth.uid()
        and p_paciente in (select public.current_user_pacientes_acesso('atendimento'))
        and not exists (select 1 from public.paciente_acessos
          where paciente_id = p_paciente and tipo = 'atendimento' and concedido_por is distinct from auth.uid()))))
  ) then
    raise exception 'Você não pode definir quem atende este paciente.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(atende || compartilha) x where x is null
      or (x not in (select id from public.listar_profissionais())
        and not exists (select 1 from public.paciente_acessos where paciente_id = p_paciente and profissional_id = x))) then
    raise exception 'Escolha um profissional ativo da clínica.' using errcode = '23514';
  end if;

  delete from public.paciente_acessos where paciente_id = p_paciente and profissional_id <> all(atende || compartilha);
  insert into public.paciente_acessos (clinica_id, paciente_id, profissional_id, tipo)
    select pac.clinica_id, p_paciente, x, case when x = any(atende) then 'atendimento' else 'compartilhado' end
    from (select distinct unnest(atende || compartilha) x) e
    on conflict (paciente_id, profissional_id) do update set tipo = excluded.tipo;
  update public.pacientes set atendimento_livre = (cardinality(atende) = 0)
    where id = p_paciente and atendimento_livre <> (cardinality(atende) = 0);
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
    values (pac.clinica_id, 'UPDATE', 'PacienteAcesso', p_paciente::text, case when cardinality(atende) = 0
      then 'Liberou o paciente para qualquer profissional.'
      else format('Definiu quem atende o paciente (%s) e com quem é compartilhado (%s).', cardinality(atende), cardinality(compartilha)) end);
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.definir_equipe_do_paciente(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.definir_equipe_do_paciente(uuid, uuid[], uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- Painel de chamada. A fila só muda por estas funções e pelo agendamento; a tabela não aceita gravação direta.
-- -----------------------------------------------------------------------------
create unique index if not exists salas_nome_unico on public.salas (clinica_id, lower(trim(nome)));
create index if not exists idx_fila_atendimento_dia on public.fila_atendimento (clinica_id, chegou_em);

-- Mesma regra de quem altera a consulta (ver agendamentos_write).
create or replace function public.fila_pode(p_paciente uuid, p_profissional uuid)
returns boolean as $$
  select coalesce(public.current_user_has_any('agenda.manage', 'agendamentos.manage')
    and (public.current_user_has_permission('pacientes.view_all')
      or ((p_profissional is null or p_profissional = auth.uid())
        and p_paciente in (select public.current_user_pacientes_acesso()))), false);
$$ language sql security definer stable set search_path = '';
revoke execute on function public.fila_pode(uuid, uuid) from public, anon, authenticated;

-- Item da fila de hoje, travado até o fim da transação e já com a permissão conferida.
create or replace function public.fila_item(p_fila uuid)
returns public.fila_atendimento as $$
declare
  f public.fila_atendimento;
begin
  select * into f from public.fila_atendimento where id = p_fila and clinica_id = public.clinica_atual() for update;
  if f.id is null or not public.fila_pode(f.paciente_id, f.profissional_id) then
    raise exception 'Este paciente não está na sua fila. Atualize a página.' using errcode = '42501';
  end if;
  if (f.chegou_em at time zone 'America/Sao_Paulo')::date <> public.hoje() then
    raise exception 'Este paciente é da fila de outro dia.' using errcode = '23514';
  end if;
  return f;
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.fila_item(uuid) from public, anon, authenticated;

-- Quem vai atender: o profissional da consulta ou, se ela não tem um, quem está assumindo.
create or replace function public.fila_assumir(p_item public.fila_atendimento)
returns text as $$
declare
  nome text;
begin
  select full_name into nome from public.users where id = auth.uid() and clinica_id = p_item.clinica_id;
  if nome is null then
    raise exception 'No acesso de suporte não é possível chamar nem atender pacientes.' using errcode = '42501';
  end if;
  if not public.current_user_has_permission('prontuarios.manage') or p_item.profissional_id <> auth.uid() then
    raise exception 'Este paciente vai ser atendido por %.', coalesce(p_item.profissional_nome, 'outro profissional') using errcode = '42501';
  end if;
  return nome;
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.fila_assumir(public.fila_atendimento) from public, anon, authenticated;

-- Chegada de quem tem consulta hoje (p_agendamento) ou direto no balcão (p_paciente), que ganha uma consulta agora.
create or replace function public.fila_registrar_chegada(p_agendamento uuid default null, p_paciente uuid default null,
  p_profissional uuid default null, p_prioridade text default 'normal')
returns uuid as $$
declare
  a public.agendamentos;
  pac public.pacientes;
  item uuid;
begin
  if p_agendamento is null then
    select * into pac from public.pacientes where id = p_paciente and clinica_id = public.clinica_atual() for update;
    if pac.id is null or not public.fila_pode(pac.id, null) then
      raise exception 'Você não tem acesso a este paciente.' using errcode = '42501';
    end if;
    if p_profissional is not null and p_profissional not in (select id from public.listar_profissionais()) then
      raise exception 'Escolha um profissional ativo da clínica.' using errcode = '23514';
    end if;
    if exists (select 1 from public.fila_atendimento where paciente_id = pac.id and situacao in ('aguardando', 'chamado', 'em_atendimento')
        and (chegou_em at time zone 'America/Sao_Paulo')::date = public.hoje()) then
      raise exception 'Este paciente já está na fila de hoje.' using errcode = '23514';
    end if;
    insert into public.agendamentos (clinica_id, paciente_id, paciente_nome, profissional_id, profissional_nome, data, horario, tipo_consulta, status, valor, observacoes, encaixe)
      values (pac.clinica_id, pac.id, pac.nome_completo, p_profissional, (select full_name from public.users where id = p_profissional),
        public.hoje(), to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI'),
        case when exists (select 1 from public.agendamentos where paciente_id = pac.id) then 'retorno' else 'primeira_vez' end,
        'confirmado', 0, 'Chegou sem agendamento.', true)
      returning * into a;
  else
    select * into a from public.agendamentos where id = p_agendamento and clinica_id = public.clinica_atual() for update;
    if a.id is null or not public.fila_pode(a.paciente_id, a.profissional_id) then
      raise exception 'Você não tem acesso a esta consulta.' using errcode = '42501';
    end if;
    if a.data <> public.hoje() or a.status not in ('agendado', 'confirmado', 'faltou') then
      raise exception 'A chegada só pode ser registrada no dia da consulta, antes do atendimento.' using errcode = '23514';
    end if;
    select * into pac from public.pacientes where id = a.paciente_id;
    update public.agendamentos set status = 'confirmado' where id = a.id and status <> 'confirmado';
  end if;

  insert into public.fila_atendimento (clinica_id, agendamento_id, paciente_id, paciente_nome, profissional_id, profissional_nome, horario, prioridade)
    values (a.clinica_id, a.id, a.paciente_id, public.nome_tratamento(pac), a.profissional_id,
      coalesce((select full_name from public.users where id = a.profissional_id), a.profissional_nome),
      case when p_agendamento is not null then a.horario end, p_prioridade)
    -- Saiu e voltou: entra de novo. Se já está na fila (clique repetido), nada muda.
    on conflict (agendamento_id) do update set situacao = 'aguardando', prioridade = excluded.prioridade, chegou_em = now(),
      profissional_id = excluded.profissional_id, profissional_nome = excluded.profissional_nome, sala_id = null, sala_nome = null,
      chamado_em = null, chamadas = 0, iniciado_em = null, encerrado_em = null, updated_at = now()
      where fila_atendimento.situacao in ('finalizado', 'retirado');
  select id into item from public.fila_atendimento where agendamento_id = a.id;
  return item;
end;
$$ language plpgsql security definer set search_path = '';

-- Chama (ou chama de novo) para a sala. Consulta sem profissional passa a ser de quem chamou.
create or replace function public.fila_chamar(p_fila uuid, p_sala uuid)
returns void as $$
declare
  f public.fila_atendimento := public.fila_item(p_fila);
  nome text := public.fila_assumir(f);
  sala text;
begin
  if f.situacao not in ('aguardando', 'chamado') then
    raise exception 'Este paciente já está em atendimento ou saiu da fila.' using errcode = '23514';
  end if;
  select s.nome into sala from public.salas s where s.id = p_sala and s.clinica_id = f.clinica_id and s.ativo;
  if sala is null then
    raise exception 'Escolha a sala para onde o paciente deve ir.' using errcode = '23514';
  end if;
  if f.profissional_id is null then
    update public.agendamentos set profissional_id = auth.uid(), profissional_nome = nome where id = f.agendamento_id;
  end if;
  update public.fila_atendimento set situacao = 'chamado', sala_id = p_sala, sala_nome = sala, profissional_id = auth.uid(),
    profissional_nome = nome, chamado_em = clock_timestamp(), chamadas = chamadas + 1, updated_at = now() where id = f.id;
end;
$$ language plpgsql security definer set search_path = '';

-- p_situacao: em_atendimento (só quem atende), finalizado, aguardando (volta para a espera) ou retirado (foi embora).
create or replace function public.fila_mudar(p_fila uuid, p_situacao text default null, p_prioridade text default null)
returns void as $$
declare
  f public.fila_atendimento := public.fila_item(p_fila);
  nome text;
begin
  if not (case p_situacao
      when 'em_atendimento' then f.situacao in ('aguardando', 'chamado')
      when 'finalizado' then f.situacao = 'em_atendimento'
      when 'aguardando' then f.situacao in ('chamado', 'em_atendimento')
      when 'retirado' then f.situacao in ('aguardando', 'chamado')
      else p_situacao is null and p_prioridade is not null end) then
    raise exception 'A situação deste paciente já mudou. Atualize a página.' using errcode = '23514';
  end if;
  if p_prioridade is not null then
    update public.fila_atendimento set prioridade = p_prioridade, updated_at = now() where id = f.id;
  end if;
  -- A consulta é a referência: ao mudar, ela atualiza a fila (ver sincronizar_fila).
  if p_situacao = 'em_atendimento' then
    nome := public.fila_assumir(f);
    update public.agendamentos set status = 'em_atendimento', profissional_id = auth.uid(), profissional_nome = nome where id = f.agendamento_id;
  elsif p_situacao = 'finalizado' then
    update public.agendamentos set status = 'concluido' where id = f.agendamento_id;
  elsif p_situacao is not null then
    update public.agendamentos set status = 'confirmado' where id = f.agendamento_id and status = 'em_atendimento';
    update public.fila_atendimento set situacao = p_situacao, encerrado_em = case when p_situacao = 'retirado' then now() end, updated_at = now() where id = f.id;
  end if;
end;
$$ language plpgsql security definer set search_path = '';

-- Atender, concluir, cancelar ou transferir pela agenda também muda a fila.
create or replace function public.sincronizar_fila()
returns trigger as $$
begin
  if (new.status, new.profissional_id, new.paciente_id, new.data) is not distinct from (old.status, old.profissional_id, old.paciente_id, old.data) then
    return new;
  end if;
  update public.fila_atendimento f set
    situacao = case
      when new.status in ('cancelado', 'faltou') or new.data is distinct from old.data or new.paciente_id is null then 'retirado'
      when new.status = 'concluido' then 'finalizado'
      when new.status = 'em_atendimento' then 'em_atendimento'
      when old.status = 'em_atendimento' or (f.situacao = 'chamado' and new.profissional_id is distinct from old.profissional_id) then 'aguardando'
      else f.situacao end,
    iniciado_em = case when new.status = 'em_atendimento' then coalesce(f.iniciado_em, now()) else f.iniciado_em end,
    encerrado_em = case when new.status in ('concluido', 'cancelado', 'faltou') then now() end,
    profissional_id = new.profissional_id,
    profissional_nome = (select full_name from public.users where id = new.profissional_id),
    paciente_id = coalesce(new.paciente_id, f.paciente_id),
    paciente_nome = coalesce((select public.nome_tratamento(p) from public.pacientes p where p.id = new.paciente_id), f.paciente_nome),
    updated_at = now()
    where f.agendamento_id = new.id and f.situacao in ('aguardando', 'chamado', 'em_atendimento');
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists sincronizar_fila on public.agendamentos;
create trigger sincronizar_fila after update on public.agendamentos
  for each row execute function public.sincronizar_fila();

-- Tudo o que a TV da recepção recebe: nomes, prioridade, sala e profissional. Nada de contato, motivo ou prontuário.
-- Quem já entrou na sala some um minuto depois da chamada; quem não atendeu, depois de 15.
create or replace function public.painel_de_chamadas()
returns jsonb as $$
begin
  if not public.current_user_has_permission('painel.view') then
    raise exception 'Você não tem acesso ao painel de chamada.' using errcode = '42501';
  end if;
  return (
    with hoje as (
      select * from public.fila_atendimento where clinica_id = public.clinica_atual()
        and chegou_em >= (public.hoje()::timestamp at time zone 'America/Sao_Paulo')
    )
    select jsonb_build_object(
      'empresa', (select nome from public.clinicas where id = public.clinica_atual()),
      'chamadas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'vez', c.chamadas, 'paciente', c.paciente_nome,
          'profissional', c.profissional_nome, 'sala', c.sala_nome, 'prioridade', c.prioridade, 'chamado_em', c.chamado_em) order by c.chamado_em desc), '[]')
        from (select * from hoje where (situacao = 'chamado' and chamado_em > now() - interval '15 minutes')
          or (situacao = 'em_atendimento' and chamado_em > now() - interval '1 minute') order by chamado_em desc limit 5) c),
      'aguardando', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'paciente', e.paciente_nome, 'prioridade', e.prioridade)
          order by (e.prioridade = 'prioritario') desc, e.chegou_em), '[]') from hoje e where e.situacao = 'aguardando'))
  );
end;
$$ language plpgsql security definer stable set search_path = '';

revoke execute on function public.fila_registrar_chegada(uuid, uuid, uuid, text), public.fila_chamar(uuid, uuid),
  public.fila_mudar(uuid, text, text), public.painel_de_chamadas() from public, anon;
grant execute on function public.fila_registrar_chegada(uuid, uuid, uuid, text), public.fila_chamar(uuid, uuid),
  public.fila_mudar(uuid, text, text), public.painel_de_chamadas() to authenticated;

-- -----------------------------------------------------------------------------
-- Horários livres e conflito de agenda
-- -----------------------------------------------------------------------------

-- Horário digitado fora do padrão vira nulo e não entra na conta.
create or replace function public.hora_de(p_texto text)
returns time as $$
  select case when p_texto ~ '^([01]?\d|2[0-3]):[0-5]\d' then substring(p_texto from '^\d{1,2}:\d{2}')::time end;
$$ language sql immutable set search_path = '';

-- Por que o profissional não pode atender neste horário; nulo = pode. Uso interno.
create or replace function public.agenda_impedimento(p_clinica uuid, p_profissional uuid, p_data date, p_inicio time, p_duracao int,
  p_ignorar uuid default null, p_serie text default null)
returns text as $$
  select texto from (
    select 1 ordem, 'já tem consulta às ' || a.horario texto from public.agendamentos a
      where a.clinica_id = p_clinica and a.profissional_id = p_profissional and a.data = p_data and a.id is distinct from p_ignorar
        and a.status not in ('cancelado', 'faltou') and (p_serie is null or a.agendamento_serie_id is distinct from p_serie)
        and p_data + public.hora_de(a.horario) < p_data + p_inicio + make_interval(mins => greatest(p_duracao, 1))
        and p_data + p_inicio < p_data + public.hora_de(a.horario) + make_interval(mins => greatest(a.duracao, 1))
    union all
    select 2, 'não atende: ' || b.motivo from public.agenda_bloqueios b
      where b.clinica_id = p_clinica and (b.profissional_id is null or b.profissional_id = p_profissional) and p_data between b.inicio and b.fim
        and (b.hora_inicio is null or (p_data + b.hora_inicio::time < p_data + p_inicio + make_interval(mins => greatest(p_duracao, 1))
          and p_inicio < b.hora_fim::time))
  ) x order by ordem limit 1;
$$ language sql security definer stable set search_path = '';

-- Dois pacientes no mesmo horário do mesmo profissional só com encaixe. Mudar situação ou valor não confere de novo.
create or replace function public.guard_agenda()
returns trigger as $$
declare
  impedimento text;
begin
  if auth.uid() is null or new.encaixe or new.profissional_id is null or public.hora_de(new.horario) is null
     or new.data < public.hoje() or new.status in ('cancelado', 'faltou', 'concluido') then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.data, new.horario, new.duracao, new.encaixe) is not distinct from (old.data, old.horario, old.duracao, old.encaixe)
     and old.status not in ('cancelado', 'faltou', 'concluido')
     -- Quem assume uma consulta sem profissional está com o paciente à frente.
     and (new.profissional_id = old.profissional_id or (old.profissional_id is null and new.profissional_id = auth.uid())) then
    return new;
  end if;
  -- Duas pessoas marcando ao mesmo tempo: a segunda espera e vê a consulta da primeira.
  perform pg_advisory_xact_lock(hashtextextended(new.profissional_id::text || new.data::text, 0));
  impedimento := public.agenda_impedimento(new.clinica_id, new.profissional_id, new.data, public.hora_de(new.horario), new.duracao, new.id, new.agendamento_serie_id);
  if impedimento is not null then
    raise exception '% em %: %. Escolha outro horário ou marque como encaixe.',
      coalesce((select full_name from public.users where id = new.profissional_id), 'O profissional'), to_char(new.data, 'DD/MM/YYYY'), impedimento using errcode = '23514';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists guard_agenda on public.agendamentos;
create trigger guard_agenda before insert or update on public.agendamentos
  for each row execute function public.guard_agenda();

-- Horários livres de um profissional ativo, a partir de agora; no portal, com 2 horas de antecedência. Até 62 dias. Uso interno.
create or replace function public.agenda_livre(p_clinica uuid, p_profissional uuid, p_de date, p_ate date, p_online boolean, p_ignorar uuid)
returns table (data date, horario text, duracao int) as $$
  select distinct on (s.quando) s.quando::date, to_char(s.quando, 'HH24:MI'), h.duracao
  from generate_series(greatest(p_de, public.hoje())::timestamp, least(p_ate, p_de + 62)::timestamp, interval '1 day') d(dia)
  join public.horarios_atendimento h on h.clinica_id = p_clinica and h.profissional_id = p_profissional
    and h.dia_semana = extract(dow from d.dia) and (h.online or not p_online)
  cross join lateral generate_series(d.dia + h.inicio::time, d.dia + h.fim::time - make_interval(mins => h.duracao), make_interval(mins => h.duracao)) s(quando)
  where s.quando > (now() at time zone 'America/Sao_Paulo') + case when p_online then interval '2 hours' else interval '0' end
    and exists (select 1 from public.users u where u.id = p_profissional and u.clinica_id = p_clinica and u.status = 'ativo')
    and public.agenda_impedimento(p_clinica, p_profissional, s.quando::date, s.quando::time, h.duracao, p_ignorar) is null
  order by s.quando, h.duracao;
$$ language sql security definer stable set search_path = '';

-- O paciente do portal só consulta por si.
create or replace function public.portal_paciente(p_paciente uuid)
returns boolean as $$
  select coalesce(public.current_user_has_permission('portal.agendamentos.view') and p_paciente in (select public.current_user_paciente_ids()), false);
$$ language sql security definer stable set search_path = '';

revoke execute on function public.hora_de(text), public.agenda_impedimento(uuid, uuid, date, time, int, uuid, text),
  public.agenda_livre(uuid, uuid, date, date, boolean, uuid), public.portal_paciente(uuid) from public, anon, authenticated;

-- p_ignorar: a consulta que está sendo remarcada não ocupa o próprio horário.
create or replace function public.horarios_livres(p_profissional uuid, p_de date, p_ate date, p_ignorar uuid default null)
returns table (data date, horario text, duracao int) as $$
declare
  equipe boolean := public.current_user_has_any('agenda.view', 'agenda.manage', 'agendamentos.view', 'agendamentos.manage');
begin
  if not equipe and not exists (select 1 from public.current_user_paciente_ids() x where public.portal_paciente(x)) then
    raise exception 'Você não tem acesso à agenda.' using errcode = '42501';
  end if;
  return query select l.data, l.horario, l.duracao from public.agenda_livre(public.clinica_atual(), p_profissional, p_de, p_ate, not equipe,
    case when equipe or exists (select 1 from public.agendamentos a where a.id = p_ignorar and public.portal_paciente(a.paciente_id)) then p_ignorar end) l;
end;
$$ language plpgsql security definer stable set search_path = '';

-- -----------------------------------------------------------------------------
-- Agendamento pelo portal. O paciente só marca em horário liberado, vale na hora, e muda sozinho até 24 horas antes.
-- -----------------------------------------------------------------------------
create or replace function public.portal_profissionais()
returns table (id uuid, full_name text, especialidade text) as $$
  select u.id, u.full_name, u.especialidade from public.users u
  where u.status = 'ativo' and u.clinica_id = public.clinica_atual()
    and exists (select 1 from public.horarios_atendimento h where h.profissional_id = u.id and h.online)
    and exists (select 1 from public.current_user_paciente_ids() x where public.portal_paciente(x))
  order by u.full_name;
$$ language sql security definer stable set search_path = '';

-- Consulta do próprio paciente que ainda pode mudar, travada até o fim da transação. Uso interno.
create or replace function public.portal_item(p_agendamento uuid, p_com_prazo boolean)
returns public.agendamentos as $$
declare
  a public.agendamentos;
begin
  select * into a from public.agendamentos where id = p_agendamento and clinica_id = public.clinica_atual() for update;
  if a.id is null or not public.portal_paciente(a.paciente_id) then
    raise exception 'Consulta não encontrada.' using errcode = '42501';
  end if;
  if a.status not in ('agendado', 'confirmado') or a.data < public.hoje() then
    raise exception 'Esta consulta não pode mais ser alterada.' using errcode = '23514';
  end if;
  if p_com_prazo and a.data + coalesce(public.hora_de(a.horario), time '00:00') < (now() at time zone 'America/Sao_Paulo') + interval '24 hours' then
    raise exception 'Faltam menos de 24 horas. Fale com a clínica para mudar esta consulta.' using errcode = '23514';
  end if;
  return a;
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.portal_item(uuid, boolean) from public, anon, authenticated;

-- p_remarcar: consulta que muda para o novo horário, com o mesmo profissional.
create or replace function public.portal_agendar(p_paciente uuid, p_profissional uuid, p_data date, p_horario text,
  p_motivo text default null, p_remarcar uuid default null)
returns uuid as $$
declare
  a public.agendamentos;
  pac public.pacientes;
  prof uuid := p_profissional;
  minutos int;
begin
  if p_remarcar is not null then
    a := public.portal_item(p_remarcar, true);
    prof := a.profissional_id;
  end if;
  select * into pac from public.pacientes where id = coalesce(a.paciente_id, p_paciente) and clinica_id = public.clinica_atual() for update;
  if pac.id is null or not public.portal_paciente(pac.id) then
    raise exception 'Você não pode agendar para este paciente.' using errcode = '42501';
  end if;
  if p_data > public.hoje() + 60 then
    raise exception 'Escolha uma data nos próximos 60 dias.' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(prof::text || p_data::text, 0));
  select l.duracao into minutos from public.agenda_livre(pac.clinica_id, prof, p_data, p_data, true, p_remarcar) l where l.horario = p_horario;
  if minutos is null then
    raise exception 'Este horário não está mais livre. Escolha outro.' using errcode = '23514';
  end if;

  if p_remarcar is not null then
    update public.agendamentos set data = p_data, horario = p_horario, duracao = minutos, status = 'agendado', encaixe = false, lembrete_em = null,
      motivo = coalesce(nullif(left(trim(p_motivo), 500), ''), motivo) where id = a.id;
  else
    if (select count(*) from public.agendamentos where paciente_id = pac.id and origem = 'online' and status in ('agendado', 'confirmado') and data >= public.hoje()) >= 3 then
      raise exception 'Você já tem 3 consultas marcadas pelo portal. Fale com a clínica para marcar mais.' using errcode = '23514';
    end if;
    -- Escolher o profissional dá a ele acesso ao prontuário, como quando a recepção agenda.
    if not pac.atendimento_livre then
      insert into public.paciente_acessos (clinica_id, paciente_id, profissional_id, tipo) values (pac.clinica_id, pac.id, prof, 'atendimento')
        on conflict (paciente_id, profissional_id) do update set tipo = 'atendimento';
    end if;
    insert into public.agendamentos (clinica_id, paciente_id, paciente_nome, profissional_id, profissional_nome, data, horario, duracao, tipo_consulta, status, valor, origem, motivo)
      values (pac.clinica_id, pac.id, pac.nome_completo, prof, (select full_name from public.users where id = prof), p_data, p_horario, minutos,
        case when exists (select 1 from public.agendamentos where paciente_id = pac.id and profissional_id = prof and status = 'concluido') then 'retorno' else 'primeira_vez' end,
        'agendado', coalesce(pac.valor_sessao, 0), 'online', nullif(left(trim(p_motivo), 500), ''))
      returning * into a;
  end if;
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
    values (pac.clinica_id, case when p_remarcar is null then 'CREATE' else 'UPDATE' end, 'Agendamento', a.id::text,
      format('Paciente %s pelo portal para %s às %s.', case when p_remarcar is null then 'agendou' else 'remarcou' end, to_char(p_data, 'DD/MM/YYYY'), p_horario));
  return a.id;
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.portal_confirmar(p_agendamento uuid)
returns void as $$
declare
  a public.agendamentos := public.portal_item(p_agendamento, false);
begin
  update public.agendamentos set status = 'confirmado' where id = a.id and status = 'agendado';
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.portal_cancelar(p_agendamento uuid, p_motivo text default null)
returns void as $$
declare
  a public.agendamentos := public.portal_item(p_agendamento, true);
begin
  update public.agendamentos set status = 'cancelado', cancelado_motivo = 'Cancelado pelo paciente no portal. ' || coalesce(left(trim(p_motivo), 500), '') where id = a.id;
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
    values (a.clinica_id, 'UPDATE', 'Agendamento', a.id::text, 'Paciente cancelou pelo portal.');
end;
$$ language plpgsql security definer set search_path = '';

-- -----------------------------------------------------------------------------
-- Conclusão do atendimento
-- -----------------------------------------------------------------------------

-- Sem security definer de propósito: current_user mostra se a gravação veio direto da API ou de concluir_atendimento.
create or replace function public.guard_evolucoes()
returns trigger as $$
declare
  g public.sessao_gravacoes;
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op <> 'INSERT' and old.concluido_em is not null then
      raise exception 'Atendimento concluído não pode ser alterado nem excluído. Registre um complemento.' using errcode = '23514';
    end if;
    if tg_op <> 'DELETE' then
      new.concluido_em := null;
      new.apoio_ia := case when tg_op = 'UPDATE' then old.apoio_ia end;
      -- Depois de marcado, não desmarca.
      new.ia_em := coalesce(case when tg_op = 'UPDATE' then old.ia_em end, case when new.ia_em is not null then now() end);
    end if;
  elsif tg_op = 'UPDATE' and old.concluido_em is null and new.concluido_em is not null then
    select g0.* into g from public.sessao_gravacoes g0
      where g0.evolucao_id = new.id and exists (select 1 from public.paciente_arquivos a where a.gravacao_id = g0.id) order by g0.autorizado_em desc limit 1;
    new.apoio_ia := nullif(concat_ws(' ',
      case when g.id is not null then format('Sessão gravada com autorização %s de %s%s em %s.',
        case g.autorizado_forma when 'verbal' then 'verbal' else 'por escrito' end, g.autorizado_nome, case g.autorizado_por when 'responsavel' then ' (responsável legal)' else '' end,
        to_char(g.autorizado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')) end,
      case when exists (select 1 from public.paciente_arquivos where evolucao_id = new.id and transcrito_em is not null)
        then 'Áudio transcrito por inteligência artificial. O áudio e a transcrição estão nos anexos deste atendimento.' end,
      case when new.ia_em is not null then format('Texto escrito com apoio de inteligência artificial e revisado por %s.', coalesce(new.profissional_nome, 'quem atendeu')) end), '');
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$ language plpgsql set search_path = '';
drop trigger if exists guard_evolucoes on public.evolucoes;
create trigger guard_evolucoes before insert or update or delete on public.evolucoes
  for each row execute function public.guard_evolucoes();

-- Anexo de atendimento concluído faz parte do registro e não sai mais. Sem security definer: vale a RLS de quem grava,
-- e a exclusão do paciente ou da empresa, feita pelo dono do banco, passa.
create or replace function public.guard_paciente_arquivos()
returns trigger as $$
declare
  g public.sessao_gravacoes;
begin
  if tg_op = 'DELETE' then
    if current_user in ('authenticated', 'anon') and exists (select 1 from public.evolucoes where id = old.evolucao_id and concluido_em is not null) then
      raise exception 'Este anexo é de um atendimento concluído e não pode ser removido.' using errcode = '23514';
    end if;
    return old;
  end if;
  new.enviado_por := coalesce(auth.uid(), new.enviado_por);
  new.autorizado_por := nullif(trim(new.autorizado_por), '');
  if new.evolucao_id is not null and not exists (select 1 from public.evolucoes where id = new.evolucao_id and paciente_id = new.paciente_id) then
    raise exception 'O atendimento não é deste paciente.' using errcode = '23514';
  end if;
  if current_user in ('authenticated', 'anon') and exists (select 1 from public.evolucoes where id = new.evolucao_id and concluido_em is not null) then
    raise exception 'O atendimento já foi concluído. Guarde o anexo na aba Anexos do prontuário.' using errcode = '23514';
  end if;
  if current_user in ('authenticated', 'anon') then
    new.transcricao := null;
    new.transcrito_em := null;
    if new.origem is not null and new.tipo !~* '^audio/' then
      raise exception 'A gravação precisa ser um áudio.' using errcode = '23514';
    end if;
    if new.origem = 'conversa' then
      select * into g from public.sessao_gravacoes where id = new.gravacao_id and evolucao_id = new.evolucao_id and profissional_id = auth.uid()
        and retirada_em is null and autorizado_em > now() - interval '12 hours';
      if g.id is null then
        raise exception 'Não há autorização em vigor para gravar esta sessão.' using errcode = '23514';
      end if;
      new.autorizado_por := g.autorizado_nome;
    else
      new.gravacao_id := null;
    end if;
  end if;
  if new.tipo ~* '^(audio|video)/' and new.autorizado_por is null and new.origem is distinct from 'relato' then
    raise exception 'Informe quem autorizou guardar o som ou o vídeo.' using errcode = '23514';
  end if;
  return new;
end;
$$ language plpgsql set search_path = '';
drop trigger if exists guard_paciente_arquivos on public.paciente_arquivos;
create trigger guard_paciente_arquivos before insert or delete on public.paciente_arquivos
  for each row execute function public.guard_paciente_arquivos();

-- A autorização é carimbada pelo banco e não muda depois. Também sem security definer: vale a RLS de quem grava.
create or replace function public.guard_sessao_gravacoes()
returns trigger as $$
declare
  e public.evolucoes;
  p public.pacientes;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  select * into e from public.evolucoes where id = new.evolucao_id;
  if e.id is null or e.profissional_id is distinct from auth.uid() then
    raise exception 'Só quem atende grava a sessão.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if e.concluido_em is not null then
      raise exception 'Este atendimento já foi concluído.' using errcode = '23514';
    end if;
    select * into p from public.pacientes where id = e.paciente_id;
    select u.id, u.full_name into new.profissional_id, new.profissional_nome from public.users u where u.id = auth.uid() and u.clinica_id = e.clinica_id;
    if new.profissional_id is null then
      raise exception 'No acesso de suporte não é possível gravar sessões.' using errcode = '42501';
    end if;
    if new.autorizado_por = 'paciente' then
      if p.data_nascimento > public.hoje() - interval '18 years' then
        raise exception 'O paciente é menor de idade: quem autoriza é o responsável legal.' using errcode = '23514';
      end if;
      new.autorizado_nome := p.nome_completo;
    end if;
    new.paciente_id := e.paciente_id;
    new.autorizado_em := now();
    new.created_at := now();
    new.retirada_em := null;
    return new;
  end if;
  if old.retirada_em is not null or e.concluido_em is not null then
    raise exception 'Esta gravação já foi encerrada.' using errcode = '23514';
  end if;
  new := jsonb_populate_record(old, jsonb_build_object('retirada_em', case when new.retirada_em is not null then now() end));
  return new;
end;
$$ language plpgsql set search_path = '';
drop trigger if exists guard_sessao_gravacoes on public.sessao_gravacoes;
create trigger guard_sessao_gravacoes before insert or update on public.sessao_gravacoes
  for each row execute function public.guard_sessao_gravacoes();

create or replace function public.log_sessao_gravacoes()
returns trigger as $$
begin
  if tg_op = 'INSERT' or (new.retirada_em is not null and old.retirada_em is null) then
    insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
      values (new.clinica_id, 'GRAVACAO', 'Paciente', new.paciente_id::text, case when tg_op = 'INSERT'
        then format('Autorização %s para gravar a sessão, dada %s.', case new.autorizado_forma when 'verbal' then 'verbal' else 'por escrito' end,
          case new.autorizado_por when 'responsavel' then 'pelo responsável legal' else 'pelo paciente' end)
        else 'Autorização para gravar a sessão retirada. O áudio e a transcrição foram apagados.' end);
  end if;
  if new.retirada_em is not null then
    delete from public.paciente_arquivos where gravacao_id = new.id;
  end if;
  return null;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists log_sessao_gravacoes on public.sessao_gravacoes;
create trigger log_sessao_gravacoes after insert or update on public.sessao_gravacoes
  for each row execute function public.log_sessao_gravacoes();

create or replace function public.stamp_complemento()
returns trigger as $$
declare
  e public.evolucoes;
begin
  select * into e from public.evolucoes where id = new.evolucao_id and clinica_id = new.clinica_id;
  if e.concluido_em is null then
    raise exception 'Só atendimento concluído recebe complemento.' using errcode = '23514';
  end if;
  new.paciente_id := e.paciente_id;
  if auth.uid() is not null then
    new.autor_id := (select id from public.users where id = auth.uid() and clinica_id = new.clinica_id);
    if new.autor_id is null then
      raise exception 'Complemento só pode ser escrito por quem é da empresa, não pelo suporte.' using errcode = '42501';
    end if;
    new.autor_nome := (select full_name from public.users where id = new.autor_id);
    new.created_at := now();
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists stamp_complemento on public.evolucao_complementos;
create trigger stamp_complemento before insert on public.evolucao_complementos
  for each row execute function public.stamp_complemento();

-- Fecha o registro e, junto, a consulta (que tira o paciente da fila), a cobrança e o retorno. Ou tudo, ou nada.
-- p_retorno: { data, horario, duracao, encaixe }. Devolve { cobranca: criada | plano | existente | nulo, retorno }.
create or replace function public.concluir_atendimento(p_evolucao uuid, p_retorno jsonb default null)
returns jsonb as $$
declare
  e public.evolucoes;
  a public.agendamentos;
  nome text;
  cobranca text;
  retorno uuid;
begin
  select * into e from public.evolucoes where id = p_evolucao and clinica_id = public.clinica_atual() for update;
  if e.id is null or e.profissional_id is distinct from auth.uid() or not public.current_user_has_permission('prontuarios.manage')
     or not (public.current_user_has_permission('pacientes.view_all') or e.paciente_id in (select public.current_user_pacientes_acesso())) then
    raise exception 'Só quem atendeu conclui o atendimento.' using errcode = '42501';
  end if;
  select full_name into nome from public.users where id = auth.uid() and clinica_id = e.clinica_id;
  if nome is null then
    raise exception 'No acesso de suporte não é possível concluir atendimentos.' using errcode = '42501';
  end if;
  if e.concluido_em is not null then
    raise exception 'Este atendimento já foi concluído.' using errcode = '23514';
  end if;
  if coalesce(trim(e.evolucao), '') = '' then
    raise exception 'Descreva o atendimento antes de concluir.' using errcode = '23514';
  end if;

  if e.agendamento_id is not null then
    select * into a from public.agendamentos where id = e.agendamento_id for update;
    if a.paciente_id is distinct from e.paciente_id or a.profissional_id <> auth.uid() then
      raise exception 'A consulta é de outro paciente ou de outro profissional.' using errcode = '42501';
    end if;
    if a.status in ('cancelado', 'faltou') then
      raise exception 'A consulta está cancelada ou com falta. Corrija na agenda antes de concluir.' using errcode = '23514';
    end if;
    update public.agendamentos set status = 'concluido', profissional_id = auth.uid(), profissional_nome = nome where id = a.id;
    if exists (select 1 from public.pagamentos where agendamento_id = a.id and status <> 'cancelado') then
      cobranca := 'existente';
    elsif coalesce(a.valor, 0) > 0 then
      -- Mensalidade ou pacote em vigor já cobre a consulta.
      if exists (select 1 from public.contratos where paciente_id = a.paciente_id and status = 'ativo' and valor_mensal > 0)
         or exists (select 1 from public.contratos_pacote where paciente_id = a.paciente_id and status = 'ativo') then
        cobranca := 'plano';
      else
        insert into public.pagamentos (clinica_id, agendamento_id, paciente_id, paciente_nome, descricao, valor, data_vencimento, status, tipo)
          values (a.clinica_id, a.id, a.paciente_id, a.paciente_nome, 'Consulta de ' || to_char(a.data, 'DD/MM/YYYY') || ' com ' || nome, a.valor, a.data, 'pendente', 'consulta');
        cobranca := 'criada';
      end if;
    end if;
  end if;

  if p_retorno is not null then
    if not public.current_user_has_any('agenda.manage', 'agendamentos.manage') then
      raise exception 'Você não pode agendar. Peça à recepção para marcar o retorno.' using errcode = '42501';
    end if;
    if (p_retorno ->> 'data')::date < public.hoje() or public.hora_de(p_retorno ->> 'horario') is null then
      raise exception 'Escolha a data e o horário do retorno.' using errcode = '23514';
    end if;
    insert into public.agendamentos (clinica_id, paciente_id, paciente_nome, profissional_id, profissional_nome, data, horario, duracao, tipo_consulta, status, valor, encaixe)
      values (e.clinica_id, e.paciente_id, (select nome_completo from public.pacientes where id = e.paciente_id), auth.uid(), nome, (p_retorno ->> 'data')::date, p_retorno ->> 'horario',
        coalesce((p_retorno ->> 'duracao')::int, 50), 'retorno', 'agendado', coalesce(a.valor, 0), coalesce((p_retorno ->> 'encaixe')::boolean, false))
      returning id into retorno;
  end if;

  update public.evolucoes set concluido_em = now(), status = 'concluido', profissional_nome = nome, updated_at = now(),
    retorno_em = coalesce(p_retorno ->> 'data', retorno_em) where id = e.id;
  return jsonb_build_object('cobranca', cobranca, 'retorno', retorno);
end;
$$ language plpgsql security definer set search_path = '';

revoke execute on function public.horarios_livres(uuid, date, date, uuid), public.portal_profissionais(), public.portal_agendar(uuid, uuid, date, text, text, uuid),
  public.portal_confirmar(uuid), public.portal_cancelar(uuid, text), public.concluir_atendimento(uuid, jsonb) from public, anon;
grant execute on function public.horarios_livres(uuid, date, date, uuid), public.portal_profissionais(), public.portal_agendar(uuid, uuid, date, text, text, uuid),
  public.portal_confirmar(uuid), public.portal_cancelar(uuid, text), public.concluir_atendimento(uuid, jsonb) to authenticated;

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
    -- Numeração própria de cada clínica; a trava evita número repetido em aberturas simultâneas.
    perform pg_advisory_xact_lock(hashtext('chamados' || new.clinica_id::text));
    new.numero := (select coalesce(max(numero), 0) + 1 from public.chamados where clinica_id = new.clinica_id);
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
    if not exists (select 1 from public.users u where u.id = new.responsavel_id and u.status = 'ativo' and u.clinica_id = new.clinica_id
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
    insert into public.chamado_eventos (clinica_id, chamado_id, tipo, texto) values (new.clinica_id, new.id, 'abertura', 'Chamado aberto');
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into public.chamado_eventos (clinica_id, chamado_id, tipo, texto)
    values (new.clinica_id, new.id, 'status', case new.status when 'aberto' then 'Na fila' when 'em_atendimento' then 'Em atendimento'
      when 'aguardando_solicitante' then 'Aguardando solicitante' when 'resolvido' then 'Resolvido' else 'Encerrado' end);
  end if;
  if new.responsavel_id is distinct from old.responsavel_id then
    insert into public.chamado_eventos (clinica_id, chamado_id, tipo, texto)
    values (new.clinica_id, new.id, 'responsavel', coalesce('Responsável: ' || new.responsavel_nome, 'Sem responsável'));
  end if;
  if new.prioridade is distinct from old.prioridade then
    insert into public.chamado_eventos (clinica_id, chamado_id, tipo, texto)
    values (new.clinica_id, new.id, 'prioridade', 'Prioridade: ' || old.prioridade || ' → ' || new.prioridade);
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

-- -----------------------------------------------------------------------------
-- Recibo e repasse
-- -----------------------------------------------------------------------------
create unique index if not exists recibos_numero on public.recibos (clinica_id, numero);

-- Quanto já entrou de um pagamento.
create or replace function public.valor_recebido(p_status text, p_valor numeric, p_pago numeric)
returns numeric as $$
  select case p_status when 'pago' then coalesce(nullif(p_pago, 0), p_valor, 0) when 'parcial' then coalesce(p_pago, 0) else 0 end;
$$ language sql immutable set search_path = '';

-- O que já tem recibo ou entrou em repasse não muda por baixo do documento entregue.
create or replace function public.guard_pagamentos()
returns trigger as $$
declare
  com_recibo numeric;
  era numeric;
  ficou numeric;
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.recibos where pagamento_id = old.id) or exists (select 1 from public.repasse_itens where pagamento_id = old.id) then
      raise exception 'Este pagamento tem recibo ou repasse no histórico e não pode ser excluído. Use a situação Cancelado.' using errcode = '23514';
    end if;
    return old;
  end if;

  if new.agendamento_id is not null and new.profissional_id is null and (tg_op = 'INSERT' or new.agendamento_id is distinct from old.agendamento_id) then
    new.profissional_id := (select profissional_id from public.agendamentos where id = new.agendamento_id and clinica_id = new.clinica_id);
  end if;
  if tg_op = 'INSERT' then
    new.profissional_nome := (select full_name from public.users where id = new.profissional_id and clinica_id = new.clinica_id);
    return new;
  end if;
  if new.profissional_id is not distinct from old.profissional_id then
    new.profissional_nome := old.profissional_nome;
  elsif new.profissional_id is null and not exists (select 1 from public.users where id = old.profissional_id) then
    -- Conta excluída: só o vínculo some, o nome fica.
    new.profissional_nome := old.profissional_nome;
    old.profissional_id := null;
  else
    new.profissional_nome := (select full_name from public.users where id = new.profissional_id and clinica_id = new.clinica_id);
  end if;

  era := public.valor_recebido(old.status, old.valor, old.valor_pago);
  ficou := public.valor_recebido(new.status, new.valor, new.valor_pago);
  select sum(valor) into com_recibo from public.recibos where pagamento_id = old.id and cancelado_em is null;
  -- Pagar o que faltava pode: o restante ganha outro recibo.
  if com_recibo is not null and (new.paciente_id is distinct from old.paciente_id or ficou < com_recibo
      or (ficou <= era and new.data_pagamento is distinct from old.data_pagamento)) then
    raise exception 'Este pagamento tem recibo emitido. Cancele o recibo antes de mudar o valor, a data, a situação ou o paciente.' using errcode = '23514';
  end if;
  if (new.paciente_id, new.profissional_id, new.data_pagamento, ficou) is distinct from (old.paciente_id, old.profissional_id, old.data_pagamento, era)
      and exists (select 1 from public.repasse_itens where pagamento_id = old.id and ativo) then
    raise exception 'Este pagamento já entrou em um repasse. Cancele o repasse antes de mudar o valor, a data, a situação ou o profissional.' using errcode = '23514';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists guard_pagamentos on public.pagamentos;
create trigger guard_pagamentos before insert or update or delete on public.pagamentos
  for each row execute function public.guard_pagamentos();

-- Outro profissional assumiu a consulta: o pagamento dela acompanha, se ainda não foi repassado.
create or replace function public.pagamento_segue_consulta()
returns trigger as $$
begin
  update public.pagamentos p set profissional_id = new.profissional_id
    where p.agendamento_id = new.id and p.profissional_id is not distinct from old.profissional_id
      and not exists (select 1 from public.repasse_itens where pagamento_id = p.id and ativo);
  return null;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists pagamento_segue_consulta on public.agendamentos;
create trigger pagamento_segue_consulta after update of profissional_id on public.agendamentos
  for each row when (new.profissional_id is not null and new.profissional_id is distinct from old.profissional_id)
  execute function public.pagamento_segue_consulta();

-- Confere a permissão e devolve o nome de quem está fazendo.
create or replace function public.exigir_financeiro()
returns text as $$
begin
  if not public.current_user_has_permission('financeiro.manage') or public.clinica_atual() is null then
    raise exception 'Você não tem permissão para gerenciar o financeiro.' using errcode = '42501';
  end if;
  return (select full_name from public.users where id = auth.uid());
end;
$$ language plpgsql security definer stable set search_path = '';

-- p_dados: pagador_nome, pagador_documento e descricao. O valor é o que foi pago e ainda não tem recibo.
create or replace function public.recibo_emitir(p_pagamento uuid, p_dados jsonb)
returns public.recibos as $$
declare
  autor text := public.exigir_financeiro();
  p public.pagamentos;
  pac public.pacientes;
  c public.clinicas;
  u public.users;
  r public.recibos;
  recebido numeric;
  falta numeric;
  pagador text := nullif(trim(p_dados ->> 'pagador_nome'), '');
  documento text := nullif(upper(regexp_replace(coalesce(p_dados ->> 'pagador_documento', ''), '[^0-9A-Za-z]', '', 'g')), '');
  texto text := nullif(trim(p_dados ->> 'descricao'), '');
begin
  select * into p from public.pagamentos where id = p_pagamento and clinica_id = public.clinica_atual() for update;
  if p.id is null or p.paciente_id is null then
    raise exception 'Pagamento não encontrado, ou sem paciente.' using errcode = '23514';
  end if;
  recebido := public.valor_recebido(p.status, p.valor, p.valor_pago);
  if recebido <= 0 then
    raise exception 'Só o que já foi pago tem recibo.' using errcode = '23514';
  end if;
  falta := recebido - (select coalesce(sum(valor), 0) from public.recibos where pagamento_id = p.id and cancelado_em is null);
  if falta <= 0 then
    raise exception 'Todo o valor pago já tem recibo.' using errcode = '23514';
  end if;
  if p.data_pagamento is null or p.data_pagamento > public.hoje() then
    raise exception 'Corrija a data do pagamento antes de emitir o recibo.' using errcode = '23514';
  end if;
  if pagador is null or texto is null then
    raise exception 'Informe quem pagou e a descrição do serviço.' using errcode = '23514';
  end if;
  if documento !~ '^(\d{11}|[0-9A-Z]{12}\d{2})$' then
    raise exception 'Confira o CPF ou CNPJ de quem pagou.' using errcode = '23514';
  end if;
  select * into pac from public.pacientes where id = p.paciente_id;
  select * into u from public.users where id = p.profissional_id;
  -- Um por vez em cada empresa: a numeração não repete.
  select * into c from public.clinicas where id = p.clinica_id for no key update;
  insert into public.recibos (clinica_id, numero, pagamento_id, paciente_id, profissional_id, paciente_nome, paciente_cpf, pagador_nome, pagador_documento,
      valor, data_pagamento, forma_pagamento, descricao, emissor, emitido_por)
    values (p.clinica_id, (select coalesce(max(numero), 0) + 1 from public.recibos where clinica_id = p.clinica_id), p.id, p.paciente_id, p.profissional_id,
      pac.nome_completo, pac.cpf, pagador, documento, falta, p.data_pagamento, p.forma_pagamento, texto,
      jsonb_build_object('empresa', c.nome, 'razao_social', c.razao_social, 'documento', c.documento, 'endereco', c.endereco, 'cidade', c.cidade, 'estado', c.estado, 'telefone', c.telefone,
        'profissional', coalesce(u.full_name, p.profissional_nome), 'especialidade', u.especialidade,
        'registro', coalesce(nullif(trim(u.registro_profissional), ''), nullif(trim(u.registro_conselho), ''))), autor)
    returning * into r;
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
    values (r.clinica_id, 'RECIBO_EMITIDO', 'Recibo', r.id::text, format('Emitiu o recibo nº %s.', r.numero));
  return r;
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.recibo_cancelar(p_recibo uuid, p_motivo text)
returns void as $$
declare
  autor text := public.exigir_financeiro();
  r public.recibos;
begin
  perform public.exigir_motivo(p_motivo);
  update public.recibos set cancelado_em = now(), cancelado_por = autor, cancelado_motivo = trim(p_motivo)
    where id = p_recibo and clinica_id = public.clinica_atual() and cancelado_em is null returning * into r;
  if r.id is null then
    raise exception 'Este recibo não existe ou já foi cancelado.' using errcode = '23514';
  end if;
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
    values (r.clinica_id, 'RECIBO_CANCELADO', 'Recibo', r.id::text, format('Cancelou o recibo nº %s. Motivo: %s', r.numero, r.cancelado_motivo));
end;
$$ language plpgsql security definer set search_path = '';

-- Marca os recibos que saíram no arquivo do Receita Saúde, para não irem duas vezes.
create or replace function public.recibos_marcar_receita(p_ids uuid[])
returns int as $$
declare
  n int;
begin
  perform public.exigir_financeiro();
  update public.recibos set receita_saude_em = now()
    where id = any (p_ids) and clinica_id = public.clinica_atual() and cancelado_em is null and receita_saude_em is null;
  get diagnostics n = row_count;
  return n;
end;
$$ language plpgsql security definer set search_path = '';

-- Fecha o repasse do profissional no período e cria a conta a pagar. p_total é o que a pessoa viu na tela.
create or replace function public.repasse_fechar(p_profissional uuid, p_de date, p_ate date, p_vencimento date, p_total numeric)
returns uuid as $$
declare
  autor text := public.exigir_financeiro();
  empresa uuid := public.clinica_atual();
  regra public.repasse_regras;
  r public.repasses;
  conta uuid;
  titulo uuid;
begin
  -- A trava na regra faz dois fechamentos do mesmo profissional esperarem a vez.
  select * into regra from public.repasse_regras where profissional_id = p_profissional and clinica_id = empresa for update;
  if regra.id is null then
    raise exception 'Cadastre antes a regra de repasse deste profissional.' using errcode = '23514';
  end if;
  if p_de is null or p_ate is null or p_vencimento is null or p_de > p_ate or p_ate > public.hoje() then
    raise exception 'Confira as datas: o período vai até hoje, no máximo.' using errcode = '23514';
  end if;
  select id into conta from public.plano_contas where clinica_id = empresa and codigo = '4.01';
  if conta is null then
    raise exception 'Crie no plano de contas a conta 4.01, Repasse a profissionais.' using errcode = '23514';
  end if;
  insert into public.repasses (clinica_id, profissional_id, profissional_nome, de, ate, regra_tipo, regra_valor, fechado_por)
    values (empresa, p_profissional, (select full_name from public.users where id = p_profissional), p_de, p_ate, regra.tipo, regra.valor, autor)
    returning * into r;
  with travados as (
    select * from public.pagamentos p
      where p.clinica_id = empresa and p.profissional_id = p_profissional and p.status = 'pago' and p.data_pagamento between p_de and p_ate
        and public.valor_recebido(p.status, p.valor, p.valor_pago) > 0
        and not exists (select 1 from public.repasse_itens i where i.pagamento_id = p.id and i.ativo)
      for update
  )
  insert into public.repasse_itens (clinica_id, repasse_id, pagamento_id, paciente_nome, descricao, data_pagamento, recebido, valor)
    select empresa, r.id, t.id, t.paciente_nome, coalesce(t.descricao, t.tipo), t.data_pagamento, v.recebido,
      case regra.tipo when 'fixo' then least(regra.valor, v.recebido) else round(v.recebido * regra.valor / 100, 2) end
    from travados t cross join lateral (select public.valor_recebido(t.status, t.valor, t.valor_pago) recebido) v;
  update public.repasses x set (quantidade, recebido, valor) = (select count(*), coalesce(sum(i.recebido), 0), coalesce(sum(i.valor), 0) from public.repasse_itens i where i.repasse_id = x.id)
    where x.id = r.id returning * into r;
  if r.valor <= 0 then
    raise exception 'Não há valor a repassar neste período.' using errcode = '23514';
  end if;
  if r.valor is distinct from p_total then
    raise exception 'Os pagamentos mudaram enquanto você conferia. Veja o novo total antes de fechar.' using errcode = '23514';
  end if;
  insert into public.titulos (clinica_id, lado, descricao, plano_conta_id, valor, vencimento)
    values (empresa, 'PAGAR', format('Repasse a %s, de %s a %s', r.profissional_nome, to_char(p_de, 'DD/MM/YYYY'), to_char(p_ate, 'DD/MM/YYYY')), conta, r.valor, p_vencimento)
    returning id into titulo;
  update public.repasses set titulo_id = titulo where id = r.id;
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
    values (empresa, 'REPASSE_FECHADO', 'Repasse', r.id::text, format('Fechou o repasse a %s: %s pagamento(s), R$ %s.', r.profissional_nome, r.quantidade, r.valor));
  return r.id;
end;
$$ language plpgsql security definer set search_path = '';

-- Devolve os pagamentos para um próximo fechamento. Com baixa na conta a pagar, guard_titulos recusa.
create or replace function public.repasse_cancelar(p_repasse uuid, p_motivo text)
returns void as $$
declare
  autor text := public.exigir_financeiro();
  r public.repasses;
begin
  perform public.exigir_motivo(p_motivo);
  update public.repasses set cancelado_em = now(), cancelado_por = autor, cancelado_motivo = trim(p_motivo)
    where id = p_repasse and clinica_id = public.clinica_atual() and cancelado_em is null returning * into r;
  if r.id is null then
    raise exception 'Este repasse não existe ou já foi cancelado.' using errcode = '23514';
  end if;
  update public.titulos set cancelado = true where id = r.titulo_id and not cancelado;
  update public.repasse_itens set ativo = false where repasse_id = r.id;
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
    values (r.clinica_id, 'REPASSE_CANCELADO', 'Repasse', r.id::text, format('Cancelou o repasse a %s. Motivo: %s', r.profissional_nome, r.cancelado_motivo));
end;
$$ language plpgsql security definer set search_path = '';

revoke execute on function public.exigir_financeiro() from public, anon, authenticated;
revoke execute on function public.recibo_emitir(uuid, jsonb), public.recibo_cancelar(uuid, text), public.recibos_marcar_receita(uuid[]),
  public.repasse_fechar(uuid, date, date, date, numeric), public.repasse_cancelar(uuid, text) from public, anon;
grant execute on function public.recibo_emitir(uuid, jsonb), public.recibo_cancelar(uuid, text), public.recibos_marcar_receita(uuid[]),
  public.repasse_fechar(uuid, date, date, date, numeric), public.repasse_cancelar(uuid, text) to authenticated;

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
      'titulos', 'movimentos_bancarios', 'orcamentos', 'publicacoes', 'google_conexoes', 'salas', 'integracao_configs'] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Central de Integração: IA, WhatsApp e assinatura, com limites por empresa
-- As funções ia_*, transcricao_*, whatsapp_* são só das Edge Functions (service role): devolvem a chave cifrada.
-- -----------------------------------------------------------------------------
create unique index if not exists integracao_configs_um_por_servico on public.integracao_configs (clinica_id, servico);
create index if not exists idx_ia_uso_mes on public.ia_uso (clinica_id, created_at);
create index if not exists idx_transcricao_uso_mes on public.transcricao_uso (clinica_id, created_at);
create index if not exists idx_whatsapp_envios_mes on public.whatsapp_envios (clinica_id, created_at);

create or replace function public.inicio_do_mes()
returns timestamptz as $$
  select date_trunc('month', public.hoje()::timestamp) at time zone 'America/Sao_Paulo';
$$ language sql stable set search_path = '';

create or replace function public.guard_integracao_configs()
returns trigger as $$
declare
  trocou boolean := false;
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.ativo := false;
    new.aceite := false;
    new.chave_final := null; new.chave_em := null;
    new.testado_em := null; new.teste_ok := null; new.teste_mensagem := null;
    new.aceite_em := null; new.aceite_por := null;
  else
    if new.servico <> old.servico then
      raise exception 'O serviço não pode ser trocado.' using errcode = '23514';
    end if;
    -- A chave só vale para o endereço em que foi cadastrada: trocar o destino a mandaria para outro lugar.
    trocou := new.provedor <> old.provedor or (new.opcoes ->> 'url_base') is distinct from (old.opcoes ->> 'url_base');
    new.chave_final := old.chave_final; new.chave_em := old.chave_em;
    new.testado_em := old.testado_em; new.teste_ok := old.teste_ok; new.teste_mensagem := old.teste_mensagem;
    new.aceite_em := old.aceite_em; new.aceite_por := old.aceite_por;
    if trocou then
      delete from public.integracao_segredos where config_id = old.id;
      new.ativo := false;
      new.aceite := false;
      new.chave_final := null; new.chave_em := null;
      new.testado_em := null; new.teste_ok := null; new.teste_mensagem := null;
    end if;
    if not new.aceite then
      new.aceite_em := null; new.aceite_por := null;
    elsif not old.aceite then
      new.aceite_em := now();
      new.aceite_por := (select full_name from public.users where id = auth.uid());
    end if;
  end if;
  if new.ativo then
    if new.servico = 'assinatura' then
      raise exception 'A assinatura pelo provedor ainda não está disponível. Use o PDF assinado, em Documentos.' using errcode = '23514';
    end if;
    if new.chave_final is null then
      raise exception 'Cadastre a chave do provedor antes de ativar.' using errcode = '23514';
    end if;
    if not new.aceite then
      raise exception 'Confirme o uso dos dados dos pacientes pelo provedor antes de ativar.' using errcode = '23514';
    end if;
    if new.servico in ('ia', 'transcricao') and coalesce(trim(new.opcoes ->> 'modelo'), '') = '' then
      raise exception 'Escolha o modelo antes de ativar.' using errcode = '23514';
    end if;
  end if;
  if new.servico = 'ia' and least(new.limite_mes, new.limite_usuario_mes) <= new.limite_resposta then
    raise exception 'O limite do mês precisa ser maior que o tamanho máximo da resposta.' using errcode = '23514';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists guard_integracao_configs on public.integracao_configs;
create trigger guard_integracao_configs before insert or update on public.integracao_configs
  for each row execute function public.guard_integracao_configs();

create or replace function public.log_integracao_configs()
returns trigger as $$
declare
  r public.integracao_configs;
  acao text;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  -- Resultado de teste não é mudança de configuração.
  if tg_op = 'UPDATE' and (to_jsonb(new) - array['testado_em', 'teste_ok', 'teste_mensagem', 'updated_at'])
      = (to_jsonb(old) - array['testado_em', 'teste_ok', 'teste_mensagem', 'updated_at']) then
    return null;
  end if;
  acao := case when tg_op = 'DELETE' then 'removida' when tg_op = 'INSERT' then 'cadastrada'
    when new.ativo and not old.ativo then 'ativada' when old.ativo and not new.ativo then 'desativada'
    when new.chave_em is distinct from old.chave_em then 'com chave trocada' else 'alterada' end;
  -- A empresa sendo excluída não recebe registro novo.
  if exists (select 1 from public.clinicas where id = r.clinica_id) then
    insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
      values (r.clinica_id, 'INTEGRACAO', 'IntegracaoConfig', r.id::text, format('Integração de %s (%s) %s. Limite do mês: %s.', r.servico, r.provedor, acao, coalesce(r.limite_mes::text, 'nenhum')));
  end if;
  return null;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists log_integracao_configs on public.integracao_configs;
create trigger log_integracao_configs after insert or update or delete on public.integracao_configs
  for each row execute function public.log_integracao_configs();

-- O que está ligado na empresa, para as telas mostrarem ou não os botões. Sem provedor nem limites.
create or replace function public.integracoes_ativas()
returns text[] as $$
  select coalesce(array_agg(servico order by servico), '{}') from public.integracao_configs
  where ativo and clinica_id = public.clinica_atual();
$$ language sql security definer stable set search_path = '';
revoke execute on function public.integracoes_ativas() from public, anon;
grant execute on function public.integracoes_ativas() to authenticated;

-- Consumo do mês. Sem security definer: vale a RLS de quem consulta.
create or replace function public.integracoes_consumo()
returns jsonb as $$
  select jsonb_build_object(
    'ia', (select coalesce(sum(tokens_total), 0) from public.ia_uso where created_at >= public.inicio_do_mes()),
    'pedidos', (select count(*) from public.ia_uso where created_at >= public.inicio_do_mes()),
    'transcricao', (select coalesce(sum(segundos), 0) from public.transcricao_uso where situacao <> 'erro' and created_at >= public.inicio_do_mes()),
    'transcricao_usuarios', (select coalesce(jsonb_agg(x order by x.segundos desc), '[]') from (
      select coalesce(usuario_id::text, usuario_nome) id, max(usuario_nome) nome, count(distinct coalesce(arquivo_id, gravacao_id)) sessoes, sum(segundos) segundos
      from public.transcricao_uso where situacao <> 'erro' and created_at >= public.inicio_do_mes() group by 1) x),
    'whatsapp', (select count(*) from public.whatsapp_envios where situacao <> 'erro' and created_at >= public.inicio_do_mes()),
    'whatsapp_erros', (select count(*) from public.whatsapp_envios where situacao = 'erro' and created_at >= public.inicio_do_mes()),
    'usuarios', (select coalesce(jsonb_agg(x order by x.tokens desc), '[]') from (
      select coalesce(usuario_id::text, usuario_nome) id, max(usuario_nome) nome, count(*) pedidos, sum(tokens_total) tokens
      from public.ia_uso where created_at >= public.inicio_do_mes() group by 1) x),
    'modelos', (select coalesce(jsonb_agg(x order by x.tokens desc), '[]') from (
      select provedor || ':' || modelo id, provedor, modelo, count(*) pedidos, sum(tokens_entrada) entrada, sum(tokens_saida) saida, sum(tokens_total) tokens
      from public.ia_uso where created_at >= public.inicio_do_mes() group by provedor, modelo) x),
    'envios', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
      select id, data, horario, situacao, automatico, usuario_nome, erro, created_at from public.whatsapp_envios order by created_at desc limit 50) x));
$$ language sql stable set search_path = '';
revoke execute on function public.integracoes_consumo() from public, anon;
grant execute on function public.integracoes_consumo() to authenticated;

-- Separa os tokens antes de chamar a IA: pedidos simultâneos não passam juntos do limite.
create or replace function public.ia_reservar(p_clinica uuid, p_usuario uuid, p_entrada int)
returns jsonb as $$
declare
  c public.integracao_configs;
  u public.users;
  pedido int;
  usado bigint;
  novo uuid;
begin
  select * into c from public.integracao_configs where clinica_id = p_clinica and servico = 'ia' for update;
  if c.id is null or not c.ativo then
    raise exception 'A IA não está ativa nesta empresa. O administrador ativa na Central de Integração.' using errcode = 'P0001', hint = 'desligada';
  end if;
  select * into u from public.users where id = p_usuario;
  pedido := greatest(p_entrada, 0) + c.limite_resposta;
  if c.limite_mes is not null then
    select coalesce(sum(tokens_total), 0) into usado from public.ia_uso where clinica_id = p_clinica and created_at >= public.inicio_do_mes();
    if usado + pedido > c.limite_mes then
      raise exception 'Este pedido passa do limite mensal de tokens da empresa.' using errcode = 'P0001', hint = 'limite';
    end if;
  end if;
  if c.limite_usuario_mes is not null then
    select coalesce(sum(tokens_total), 0) into usado from public.ia_uso where clinica_id = p_clinica and usuario_id = p_usuario and created_at >= public.inicio_do_mes();
    if usado + pedido > c.limite_usuario_mes then
      raise exception 'Este pedido passa do seu limite mensal de tokens.' using errcode = 'P0001', hint = 'limite';
    end if;
  end if;
  insert into public.ia_uso (clinica_id, usuario_id, usuario_nome, provedor, modelo, tokens_reservados)
    values (p_clinica, case when u.clinica_id = p_clinica then u.id end, coalesce(u.full_name, 'Usuário') || case when u.clinica_id = p_clinica then '' else ' (suporte)' end,
      c.provedor, c.opcoes ->> 'modelo', pedido) returning id into novo;
  return jsonb_build_object('id', novo, 'provedor', c.provedor, 'opcoes', c.opcoes, 'limite_resposta', c.limite_resposta,
    'cifrado', (select cifrado from public.integracao_segredos where config_id = c.id));
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.ia_concluir(p_uso uuid, p_ok boolean, p_entrada int, p_saida int)
returns void as $$
  update public.ia_uso set situacao = case when p_ok then 'concluido' else 'erro' end,
    tokens_entrada = greatest(coalesce(p_entrada, 0), 0), tokens_saida = greatest(coalesce(p_saida, 0), 0)
  where id = p_uso and situacao = 'reservado';
$$ language sql security definer set search_path = '';

-- Confere o áudio e separa o tempo antes de enviar. p_arquivo: já guardado no prontuário, onde a conversa com o paciente
-- só entra com autorização (guard_paciente_arquivos). Só quem gravou transcreve, e uma vez só.
drop function if exists public.transcricao_reservar(uuid, uuid, uuid, int);
create function public.transcricao_reservar(p_clinica uuid, p_usuario uuid, p_arquivo uuid, p_segundos int)
returns jsonb as $$
declare
  c public.integracao_configs;
  f public.paciente_arquivos;
  pedido int := greatest(coalesce(p_segundos, 0), 1);
  usado bigint;
  novo uuid;
begin
  select * into c from public.integracao_configs where clinica_id = p_clinica and servico = 'transcricao' for update;
  if c.id is null or not c.ativo then
    raise exception 'A transcrição não está ativa nesta empresa. O administrador ativa na Central de Integração.' using errcode = 'P0001', hint = 'desligada';
  end if;
  select * into f from public.paciente_arquivos where id = p_arquivo and clinica_id = p_clinica and enviado_por = p_usuario and origem is not null;
  if f.id is null then
    raise exception 'Só quem gravou pode transcrever este áudio.' using errcode = 'P0001';
  end if;
  if f.transcrito_em is not null then
    raise exception 'Este áudio já foi transcrito. Atualize a página.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.evolucoes where id = f.evolucao_id and concluido_em is not null) then
    raise exception 'Este atendimento já foi concluído.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.transcricao_uso where arquivo_id = f.id and situacao = 'reservado' and created_at > now() - interval '3 minutes') then
    raise exception 'Este áudio já está sendo transcrito. Espere alguns minutos.' using errcode = 'P0001';
  end if;
  if c.limite_mes is not null then
    select coalesce(sum(segundos), 0) into usado from public.transcricao_uso
      where clinica_id = p_clinica and situacao <> 'erro' and created_at >= public.inicio_do_mes();
    if usado + pedido > c.limite_mes * 60 then
      raise exception 'O limite mensal de transcrição da empresa foi atingido.' using errcode = 'P0001', hint = 'limite';
    end if;
  end if;
  if c.limite_usuario_mes is not null then
    select coalesce(sum(segundos), 0) into usado from public.transcricao_uso
      where clinica_id = p_clinica and usuario_id = p_usuario and situacao <> 'erro' and created_at >= public.inicio_do_mes();
    if usado + pedido > c.limite_usuario_mes * 60 then
      raise exception 'O seu limite mensal de transcrição foi atingido.' using errcode = 'P0001', hint = 'limite';
    end if;
  end if;
  insert into public.transcricao_uso (clinica_id, arquivo_id, gravacao_id, usuario_id, usuario_nome, provedor, modelo, segundos)
    values (p_clinica, f.id, f.gravacao_id, p_usuario, (select full_name from public.users where id = p_usuario), c.provedor, c.opcoes ->> 'modelo', pedido) returning id into novo;
  return jsonb_build_object('id', novo, 'provedor', c.provedor, 'opcoes', c.opcoes, 'paciente_id', f.paciente_id,
    'primeiro', (select count(*) = 1 from public.transcricao_uso where arquivo_id = f.id),
    'cifrado', (select cifrado from public.integracao_segredos where config_id = c.id));
end;
$$ language plpgsql security definer set search_path = '';

drop function if exists public.transcricao_concluir(uuid, boolean);
create or replace function public.transcricao_concluir(p_uso uuid, p_ok boolean, p_texto text default null)
returns void as $$
  update public.paciente_arquivos set transcricao = p_texto, transcrito_em = now()
    where p_ok and transcrito_em is null and id = (select arquivo_id from public.transcricao_uso where id = p_uso and situacao = 'reservado');
  update public.transcricao_uso set situacao = case when p_ok then 'concluido' else 'erro' end where id = p_uso and situacao = 'reservado';
$$ language sql security definer set search_path = '';

-- Confere a consulta, o paciente e o limite, e registra antes de enviar: o mesmo lembrete não sai duas vezes.
create or replace function public.whatsapp_reservar(p_clinica uuid, p_agendamento uuid, p_usuario uuid)
returns jsonb as $$
declare
  c public.integracao_configs;
  a public.agendamentos;
  p public.pacientes;
  fone text;
  novo uuid;
begin
  select * into c from public.integracao_configs where clinica_id = p_clinica and servico = 'whatsapp' for update;
  if c.id is null or not c.ativo then
    raise exception 'O WhatsApp automático não está ativo nesta empresa.' using errcode = 'P0001', hint = 'desligada';
  end if;
  select * into a from public.agendamentos where id = p_agendamento and clinica_id = p_clinica;
  if a.id is null or a.status not in ('agendado', 'confirmado') or a.data < public.hoje() then
    raise exception 'Esta consulta não está em aberto.' using errcode = 'P0001';
  end if;
  select * into p from public.pacientes where id = a.paciente_id and clinica_id = p_clinica;
  if p.id is null or p.sem_lembrete_whatsapp then
    raise exception 'Este paciente não recebe lembretes pelo WhatsApp.' using errcode = 'P0001';
  end if;
  fone := regexp_replace(regexp_replace(coalesce(p.telefone, ''), '[^0-9]', '', 'g'), '^0+', '');
  if length(fone) in (10, 11) then
    fone := '55' || fone;
  end if;
  if fone !~ '^55[0-9]{10,11}$' then
    raise exception 'O paciente está sem telefone válido.' using errcode = 'P0001';
  end if;
  if c.limite_mes is not null and (select count(*) from public.whatsapp_envios
      where clinica_id = p_clinica and situacao <> 'erro' and created_at >= public.inicio_do_mes()) >= c.limite_mes then
    raise exception 'O limite mensal de mensagens da empresa foi atingido.' using errcode = 'P0001', hint = 'limite';
  end if;
  insert into public.whatsapp_envios (clinica_id, agendamento_id, data, horario, automatico, usuario_nome)
    values (p_clinica, a.id, a.data, a.horario, p_usuario is null, (select full_name from public.users where id = p_usuario))
    on conflict (agendamento_id, data, horario) where situacao <> 'erro' do nothing returning id into novo;
  if novo is null then
    raise exception 'O lembrete deste horário já foi enviado.' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', novo, 'provedor', c.provedor, 'opcoes', c.opcoes, 'telefone', fone,
    'paciente', split_part(trim(public.nome_tratamento(p)), ' ', 1), 'data', to_char(a.data, 'DD/MM/YYYY'), 'horario', a.horario,
    'empresa', (select nome from public.clinicas where id = p_clinica),
    'cifrado', (select cifrado from public.integracao_segredos where config_id = c.id));
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.whatsapp_concluir(p_envio uuid, p_ok boolean, p_mensagem text, p_erro text)
returns void as $$
declare
  e public.whatsapp_envios;
begin
  update public.whatsapp_envios set situacao = case when p_ok then 'enviado' else 'erro' end, mensagem_id = left(p_mensagem, 200), erro = left(p_erro, 300)
    where id = p_envio and situacao = 'enviando' returning * into e;
  if e.id is not null and p_ok then
    update public.agendamentos set lembrete_em = now() where id = e.agendamento_id;
  end if;
end;
$$ language plpgsql security definer set search_path = '';

-- Lembretes automáticos que já deviam ter saído hoje: a partir da hora escolhida e até as 20h. Desiste depois de 3 falhas.
create or replace function public.whatsapp_pendentes()
returns table (clinica uuid, agendamento uuid) as $$
  select a.clinica_id, a.id
  from public.integracao_configs c
  join public.clinicas k on k.id = c.clinica_id and k.status = 'ativa'
  join public.agendamentos a on a.clinica_id = c.clinica_id and a.status in ('agendado', 'confirmado')
    and a.data = public.hoje() + case when c.opcoes ->> 'dias_antes' in ('1', '2', '3') then (c.opcoes ->> 'dias_antes')::int else 1 end
  join public.pacientes p on p.id = a.paciente_id and not p.sem_lembrete_whatsapp
  where c.servico = 'whatsapp' and c.ativo and c.opcoes ->> 'automatico' = 'true'
    and to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI') between coalesce(c.opcoes ->> 'hora', '09:00') and '20:00'
    and regexp_replace(coalesce(p.telefone, ''), '[^0-9]', '', 'g') ~ '[0-9]{10}'
    and public.assinatura_em_dia(c.clinica_id)
    and not exists (select 1 from public.whatsapp_envios e where e.agendamento_id = a.id and e.data = a.data and e.horario = a.horario and e.situacao <> 'erro')
    and (select count(*) from public.whatsapp_envios e where e.agendamento_id = a.id and e.data = a.data and e.horario = a.horario) < 3
    and (c.limite_mes is null or (select count(*) from public.whatsapp_envios e
      where e.clinica_id = c.clinica_id and e.situacao <> 'erro' and e.created_at >= public.inicio_do_mes()) < c.limite_mes)
  order by a.data, a.horario limit 100;
$$ language sql security definer stable set search_path = '';

revoke execute on function public.ia_reservar(uuid, uuid, int) from public, anon, authenticated;
revoke execute on function public.ia_concluir(uuid, boolean, int, int) from public, anon, authenticated;
revoke execute on function public.transcricao_reservar(uuid, uuid, uuid, int) from public, anon, authenticated;
revoke execute on function public.transcricao_concluir(uuid, boolean, text) from public, anon, authenticated;
revoke execute on function public.whatsapp_reservar(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.whatsapp_concluir(uuid, boolean, text, text) from public, anon, authenticated;
revoke execute on function public.whatsapp_pendentes() from public, anon, authenticated;

-- Quem pode ser responsável por um chamado: só nome, sem expor a tabela users.
create or replace function public.listar_atendentes()
returns table (id uuid, full_name text) as $$
  select u.id, u.full_name from public.users u
  where u.status = 'ativo' and u.clinica_id = public.clinica_atual()
    and public.role_permissions(u.role_id, u.role) ?| array['*', 'chamados.atender']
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
-- Políticas se somam: uma regra antiga do tipo "liberar tudo" anularia as novas. Por isso
-- todas as políticas destas tabelas são removidas e recriadas, inclusive as feitas à mão.
do $$
declare
  p record;
begin
  for p in select tablename, policyname from pg_policies
      where schemaname = 'public' and tablename in ('roles', 'users', 'password_policies', 'audit_logs', 'pacientes',
        'profissionais', 'agendamentos', 'contratos', 'contratos_modelo', 'pacotes_servico', 'contratos_pacote',
        'pagamentos', 'notas_fiscais', 'anamneses', 'evolucoes', 'relatorios_gerados', 'atividades', 'estoque_itens',
        'paciente_acessos', 'paciente_arquivos') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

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
  -- No suporte, o autor é de outra empresa: ficam só nome e e-mail (ver soltar_suporte).
  with check (user_id = (select auth.uid()) or (user_id is null and (select public.plataforma_admin())));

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
create policy "pacientes_write" on public.pacientes for update to authenticated
  using ((select public.current_user_has_any('pacientes.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or id in (select public.current_user_pacientes_acesso())))
  with check ((select public.current_user_has_any('pacientes.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or id in (select public.current_user_pacientes_acesso())));

-- Paciente livre ou recebido de um colega não é apagado por quem só o atende.
drop policy if exists "pacientes_delete" on public.pacientes;
create policy "pacientes_delete" on public.pacientes for delete to authenticated
  using ((select public.current_user_has_any('pacientes.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or (criado_por = (select auth.uid()) and id in (select public.current_user_pacientes_acesso('atendimento')))));

drop policy if exists "pacientes_insert" on public.pacientes;
create policy "pacientes_insert" on public.pacientes for insert to authenticated
  with check ((select public.current_user_has_any('pacientes.manage')));

-- Acesso por paciente: admin gerencia tudo; quem atende compartilha e desfaz o
-- compartilhamento, mas não cria vínculo de atendimento nem repassa o que recebeu.
drop policy if exists "paciente_acessos_select" on public.paciente_acessos;
create policy "paciente_acessos_select" on public.paciente_acessos for select to authenticated
  using ((select public.current_user_has_any('pacientes.acessos.manage'))
    or ((select public.current_user_has_any('pacientes.manage')) and (select public.current_user_has_any('pacientes.view_all')))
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
      or ((profissional_id is null or profissional_id = (select auth.uid()))
        and paciente_id in (select public.current_user_pacientes_acesso()))))
  with check ((select public.current_user_has_any('agenda.manage', 'agendamentos.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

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
    or ((select public.current_user_has_any('portal.prontuario.view')) and status <> 'rascunho'
      and paciente_id in (select public.current_user_paciente_ids())));

drop policy if exists "evolucoes_write" on public.evolucoes;
create policy "evolucoes_write" on public.evolucoes for all to authenticated
  using ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())))
  with check ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

-- A transcrição é só de quem gravou, nem o administrador lê. Sem política de exclusão: a autorização é prova.
alter table public.sessao_gravacoes enable row level security;
drop policy if exists "sessao_gravacoes_select" on public.sessao_gravacoes;
create policy "sessao_gravacoes_select" on public.sessao_gravacoes for select to authenticated
  using (profissional_id = (select auth.uid()) and (select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all')) or paciente_id in (select public.current_user_pacientes_acesso())));
drop policy if exists "sessao_gravacoes_insert" on public.sessao_gravacoes;
create policy "sessao_gravacoes_insert" on public.sessao_gravacoes for insert to authenticated
  with check (profissional_id = (select auth.uid()) and (select public.current_user_has_any('prontuarios.manage'))
    and (select public.current_user_has_any('relatorios.ai.generate'))
    and ((select public.current_user_has_any('pacientes.view_all')) or paciente_id in (select public.current_user_pacientes_acesso())));
drop policy if exists "sessao_gravacoes_update" on public.sessao_gravacoes;
create policy "sessao_gravacoes_update" on public.sessao_gravacoes for update to authenticated
  using (profissional_id = (select auth.uid()) and (select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all')) or paciente_id in (select public.current_user_pacientes_acesso())))
  with check (profissional_id = (select auth.uid()));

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

-- Painel de chamada: a fila só se lê (grava-se pelas funções fila_*). A TV não lê tabelas, só painel_de_chamadas.
drop policy if exists "salas_select" on public.salas;
create policy "salas_select" on public.salas for select to authenticated
  using ((select public.current_user_has_any('agenda.view', 'agenda.manage', 'agendamentos.view', 'agendamentos.manage', 'salas.manage')));
drop policy if exists "salas_write" on public.salas;
create policy "salas_write" on public.salas for all to authenticated
  using ((select public.current_user_has_any('salas.manage')))
  with check ((select public.current_user_has_any('salas.manage')));
drop policy if exists "fila_atendimento_select" on public.fila_atendimento;
create policy "fila_atendimento_select" on public.fila_atendimento for select to authenticated
  using ((select public.current_user_has_any('agenda.view', 'agenda.manage', 'agendamentos.view', 'agendamentos.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())
      or profissional_id = (select auth.uid())));

-- Complemento só se acrescenta: sem política de alterar nem de excluir.
drop policy if exists "evolucao_complementos_select" on public.evolucao_complementos;
create policy "evolucao_complementos_select" on public.evolucao_complementos for select to authenticated
  using (((select public.current_user_has_any('prontuarios.view', 'prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())))
    or ((select public.current_user_has_any('portal.prontuario.view'))
      and paciente_id in (select public.current_user_paciente_ids())));
drop policy if exists "evolucao_complementos_insert" on public.evolucao_complementos;
create policy "evolucao_complementos_insert" on public.evolucao_complementos for insert to authenticated
  with check ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

-- Horários e bloqueios: a recepção cuida de todos; o profissional, dos próprios.
do $$
declare
  t text;
begin
  foreach t in array array['horarios_atendimento', 'agenda_bloqueios'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.current_user_has_any(''agenda.view'', ''agenda.manage'', ''agendamentos.view'', ''agendamentos.manage'')))', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.current_user_has_any(''agenda.manage'')) and ((select public.current_user_has_any(''pacientes.view_all'')) or profissional_id = (select auth.uid()))) with check ((select public.current_user_has_any(''agenda.manage'')) and ((select public.current_user_has_any(''pacientes.view_all'')) or profissional_id = (select auth.uid())))', t || '_write', t);
  end loop;
end $$;

-- Especialidades: a equipe lê; modelos, quem usa o prontuário.
drop policy if exists "especialidades_select" on public.especialidades;
create policy "especialidades_select" on public.especialidades for select to authenticated using (true);
drop policy if exists "especialidades_write" on public.especialidades;
create policy "especialidades_write" on public.especialidades for all to authenticated
  using ((select public.current_user_has_any('especialidades.manage')))
  with check ((select public.current_user_has_any('especialidades.manage')));
drop policy if exists "tipos_modelo_select" on public.tipos_modelo;
create policy "tipos_modelo_select" on public.tipos_modelo for select to authenticated
  using ((select public.current_user_has_any('prontuarios.view', 'prontuarios.manage', 'especialidades.manage')));
drop policy if exists "tipos_modelo_write" on public.tipos_modelo;
create policy "tipos_modelo_write" on public.tipos_modelo for all to authenticated
  using ((select public.current_user_has_any('especialidades.manage')))
  with check ((select public.current_user_has_any('especialidades.manage')));
drop policy if exists "modelos_clinicos_select" on public.modelos_clinicos;
create policy "modelos_clinicos_select" on public.modelos_clinicos for select to authenticated
  using ((select public.current_user_has_any('prontuarios.view', 'prontuarios.manage', 'especialidades.manage')));
drop policy if exists "modelos_clinicos_write" on public.modelos_clinicos;
create policy "modelos_clinicos_write" on public.modelos_clinicos for all to authenticated
  using ((select public.current_user_has_any('especialidades.manage')))
  with check ((select public.current_user_has_any('especialidades.manage')));

-- Sem política de delete: documento emitido só se cancela, e só por quem emitiu ou administrador.
drop policy if exists "documentos_clinicos_select" on public.documentos_clinicos;
create policy "documentos_clinicos_select" on public.documentos_clinicos for select to authenticated
  using (((select public.current_user_has_any('prontuarios.view', 'prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())))
    or (liberado_em is not null and cancelado_em is null and (select public.current_user_has_any('portal.prontuario.view'))
      and paciente_id in (select public.current_user_paciente_ids())));
drop policy if exists "documentos_clinicos_insert" on public.documentos_clinicos;
create policy "documentos_clinicos_insert" on public.documentos_clinicos for insert to authenticated
  with check ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));
drop policy if exists "documentos_clinicos_update" on public.documentos_clinicos;
create policy "documentos_clinicos_update" on public.documentos_clinicos for update to authenticated
  using ((select public.current_user_has_any('prontuarios.manage'))
    and (profissional_id = (select auth.uid()) or (select public.current_user_is_admin()))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));

-- Mapa dos dentes: também sem delete; anula quem registrou ou administrador.
drop policy if exists "odontograma_registros_select" on public.odontograma_registros;
create policy "odontograma_registros_select" on public.odontograma_registros for select to authenticated
  using ((select public.current_user_has_any('prontuarios.view', 'prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));
drop policy if exists "odontograma_registros_insert" on public.odontograma_registros;
create policy "odontograma_registros_insert" on public.odontograma_registros for insert to authenticated
  with check ((select public.current_user_has_any('prontuarios.manage'))
    and ((select public.current_user_has_any('pacientes.view_all'))
      or paciente_id in (select public.current_user_pacientes_acesso())));
drop policy if exists "odontograma_registros_update" on public.odontograma_registros;
create policy "odontograma_registros_update" on public.odontograma_registros for update to authenticated
  using ((select public.current_user_has_any('prontuarios.manage'))
    and (profissional_id = (select auth.uid()) or (select public.current_user_is_admin()))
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
    ('integracao_configs', '''integracoes.manage''', '''integracoes.manage'''),
    ('centros_custo', '''financeiro.view'', ''financeiro.manage'', ''financeiro.aprovar'', ''controladoria.view'', ''controladoria.manage''', '''controladoria.manage'''),
    ('plano_contas', '''financeiro.view'', ''financeiro.manage'', ''financeiro.aprovar'', ''controladoria.view'', ''controladoria.manage''', '''controladoria.manage'''),
    ('orcamentos', '''controladoria.view'', ''controladoria.manage''', '''controladoria.manage'''),
    ('contas_bancarias', '''financeiro.view'', ''financeiro.manage'', ''controladoria.view''', '''financeiro.manage'''),
    ('despesas_recorrentes', '''financeiro.view'', ''financeiro.manage''', '''financeiro.manage'''),
    ('repasse_regras', '''financeiro.view'', ''financeiro.manage''', '''financeiro.manage'''),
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

-- Recibo e repasse: só leitura pela API; quem grava são as funções. O paciente vê os próprios recibos.
alter table public.recibos enable row level security;
drop policy if exists "recibos_select" on public.recibos;
create policy "recibos_select" on public.recibos for select to authenticated
  using ((select public.current_user_has_any('financeiro.view', 'financeiro.manage'))
    or ((select public.current_user_has_any('portal.pagamentos.view')) and paciente_id in (select public.current_user_paciente_ids())));
alter table public.repasses enable row level security;
drop policy if exists "repasses_select" on public.repasses;
create policy "repasses_select" on public.repasses for select to authenticated
  using ((select public.current_user_has_any('financeiro.view', 'financeiro.manage')));
alter table public.repasse_itens enable row level security;
drop policy if exists "repasse_itens_select" on public.repasse_itens;
create policy "repasse_itens_select" on public.repasse_itens for select to authenticated
  using ((select public.current_user_has_any('financeiro.view', 'financeiro.manage')));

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

-- Consumo e envios: quem cuida das integrações só lê; quem grava é o servidor.
alter table public.ia_uso enable row level security;
drop policy if exists "ia_uso_select" on public.ia_uso;
create policy "ia_uso_select" on public.ia_uso for select to authenticated
  using ((select public.current_user_has_any('integracoes.manage')));
alter table public.transcricao_uso enable row level security;
drop policy if exists "transcricao_uso_select" on public.transcricao_uso;
create policy "transcricao_uso_select" on public.transcricao_uso for select to authenticated
  using ((select public.current_user_has_any('integracoes.manage')));
alter table public.whatsapp_envios enable row level security;
drop policy if exists "whatsapp_envios_select" on public.whatsapp_envios;
create policy "whatsapp_envios_select" on public.whatsapp_envios for select to authenticated
  using ((select public.current_user_has_any('integracoes.manage')));
-- Sem nenhuma política permissiva: o navegador não lê nem grava chaves.
alter table public.integracao_segredos enable row level security;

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
-- 50 MB cabe som e vídeo curto; a tela limita documento a 20 MB e foto a 5 MB.
values ('uploads', 'uploads', false, 52428800, array[
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm',
  'video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.storage_pode(p_nome text, p_gravar boolean)
returns boolean as $$
declare
  pac uuid;
  pasta text;
begin
  -- Via assinada de um documento: não se apaga nem se troca. O paciente a abre enquanto o documento estiver no portal.
  if p_gravar and exists (select 1 from public.documentos_clinicos where assinado_caminho = p_nome) then
    return false;
  end if;
  -- Anexo de atendimento concluído também não.
  if p_gravar and exists (select 1 from public.paciente_arquivos a join public.evolucoes e on e.id = a.evolucao_id
      where a.caminho = p_nome and e.concluido_em is not null) then
    return false;
  end if;
  if not p_gravar and exists (select 1 from public.documentos_clinicos where assinado_caminho = p_nome and liberado_em is not null and cancelado_em is null
      and clinica_id = public.clinica_atual() and paciente_id in (select public.current_user_paciente_ids()))
      and public.current_user_has_permission('portal.prontuario.view') then
    return true;
  end if;
  if p_nome ~ '^pacientes/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/(foto|prontuario)/[^/]+$' then
    pac := split_part(p_nome, '/', 2)::uuid;
    pasta := split_part(p_nome, '/', 3);
  else
    if p_gravar and not public.current_user_is_admin() then
      return false;
    end if;
    -- Arquivo antigo ligado a mais de uma clínica não abre para nenhuma: a ligação pode ser forjada.
    if (select count(distinct x.clinica_id) from (
          select clinica_id from public.paciente_arquivos where caminho = p_nome
          union all select clinica_id from public.pacientes where foto_url like '%/object/public/uploads/' || p_nome) x) > 1 then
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

  -- Arquivo sem paciente não tem dono conhecido: só abre quando há uma única empresa cliente, e nela.
  if not exists (select 1 from public.pacientes where id = pac and clinica_id = public.clinica_atual()) then
    return public.current_user_is_admin()
      and coalesce((select array_agg(id) from public.clinicas where not administradora) = array[public.clinica_atual()], false);
  end if;
  if public.current_user_is_admin() then
    return true;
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

-- Regras de versões antigas que deixavam qualquer pessoa ler e enviar arquivos.
drop policy if exists "Allow public read" on storage.objects;
drop policy if exists "Allow public uploads" on storage.objects;

-- Sem política de update: arquivo enviado não é sobrescrito.
drop policy if exists "uploads_delete" on storage.objects;
create policy "uploads_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and public.storage_pode(name, true));

-- -----------------------------------------------------------------------------
-- Separação entre clínicas: políticas restritivas
-- Somam-se com E a todas as outras: nenhuma permissão, nem a de administrador, passa por elas.
-- -----------------------------------------------------------------------------
drop policy if exists "convites_write" on public.convites;
create policy "convites_write" on public.convites for all to authenticated
  using ((select public.current_user_has_any('security.users.manage')))
  with check ((select public.current_user_has_any('security.users.manage')));

do $$
declare
  t text;
begin
  -- Tabela de uma versão antiga, fora de uso: sem política, ninguém acessa.
  if to_regclass('public.financeiro') is not null then
    drop policy if exists "Allow all access" on public.financeiro;
  end if;
  for t in select * from public.tabelas_da_clinica() loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_clinica', t);
    execute format('drop policy if exists %I on public.%I', t || '_clinica_ver', t);
    execute format('drop policy if exists %I on public.%I', t || '_clinica_editar', t);
    execute format('drop policy if exists %I on public.%I', t || '_clinica_apagar', t);
    -- Cada um sempre vê o próprio usuário, mesmo sem clínica: é o que o login consulta.
    execute format('create policy %I on public.%I as restrictive for select to public using (clinica_id = (select public.clinica_atual())%s)',
      t || '_clinica_ver', t, case when t = 'users' then ' or id = (select auth.uid())' else '' end);
    execute format('create policy %I on public.%I as restrictive for insert to public with check (clinica_id = (select public.clinica_atual()))', t || '_clinica', t);
    execute format('create policy %I on public.%I as restrictive for update to public using (clinica_id = (select public.clinica_atual())) with check (clinica_id = (select public.clinica_atual()))', t || '_clinica_editar', t);
    execute format('create policy %I on public.%I as restrictive for delete to public using (clinica_id = (select public.clinica_atual()))', t || '_clinica_apagar', t);
  end loop;
end $$;

create unique index if not exists assinaturas_uma_por_clinica on public.assinaturas (clinica_id);
create unique index if not exists assinatura_cobrancas_uma_por_vencimento on public.assinatura_cobrancas (clinica_id, vencimento);
create index if not exists idx_assinatura_eventos_clinica on public.assinatura_eventos (clinica_id, created_at);
drop policy if exists "assinatura_cobrancas_select" on public.assinatura_cobrancas;
create policy "assinatura_cobrancas_select" on public.assinatura_cobrancas for select to authenticated
  using ((select public.current_user_has_any('clinica.manage')));
drop policy if exists "assinaturas_select" on public.assinaturas;
create policy "assinaturas_select" on public.assinaturas for select to authenticated
  using ((select public.current_user_has_any('clinica.manage')));
-- A assinatura é do CNPJ: a mesma empresa não se cadastra duas vezes, com ou sem pontuação.
create unique index if not exists clinicas_documento_unico on public.clinicas (upper(regexp_replace(documento, '[^0-9A-Za-z]', '', 'g')))
  where regexp_replace(documento, '[^0-9A-Za-z]', '', 'g') <> '';

-- Cadastro da própria empresa: a equipe lê o seu, o administrador edita. Ninguém cria nem apaga pela API.
alter table public.clinicas enable row level security;
drop policy if exists "clinicas_select" on public.clinicas;
create policy "clinicas_select" on public.clinicas for select to authenticated
  using (id = (select public.clinica_atual()));
drop policy if exists "clinicas_update" on public.clinicas;
create policy "clinicas_update" on public.clinicas for update to authenticated
  using (id = (select public.clinica_atual()) and (select public.current_user_has_any('clinica.manage')))
  with check (id = (select public.clinica_atual()));

create or replace function public.guard_clinicas()
returns trigger as $$
begin
  if auth.uid() is not null then
    new.id := old.id;
    new.administradora := old.administradora;
    if (new.razao_social, new.documento) is distinct from (old.razao_social, old.documento) and not public.plataforma_admin() then
      raise exception 'Razão social e CNPJ são da assinatura: só o CliniCare altera.' using errcode = '42501';
    end if;
    -- A situação só muda por clinica_situacao, que roda como dono do banco e confere quem pede.
    if current_setting('clinicare.situacao', true) is distinct from old.id::text or not public.plataforma_admin() then
      new.status := old.status;
    end if;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists guard_clinicas on public.clinicas;
create trigger guard_clinicas before update on public.clinicas
  for each row execute function public.guard_clinicas();

-- Portal liberado para quem já tinha conta sem clínica.
create or replace function public.vincular_portal()
returns trigger as $$
begin
  if new.acesso_plataforma_ativo and new.email is not null then
    update public.users set clinica_id = new.clinica_id
      where clinica_id is null and lower(email) = lower(new.email);
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

-- -----------------------------------------------------------------------------
-- Cadastros iniciais de cada clínica: perfis, política de senhas, centros e plano de contas
-- -----------------------------------------------------------------------------
create or replace function public.modelos_iniciais()
returns jsonb as $$
  select $modelos${"especialidades":[
{"nome":"Fonoaudiologia","conselho":"CRFa","cor":"azul"},
{"nome":"Odontologia","conselho":"CRO","cor":"verde","odontograma":true},
{"nome":"Psicologia","conselho":"CRP","cor":"amarelo"},
{"nome":"Fisioterapia","conselho":"CREFITO","cor":"cinza"},
{"nome":"Nutrição","conselho":"CRN","cor":"verde"},
{"nome":"Medicina","conselho":"CRM","cor":"vermelho"}],
"tipos":[
{"codigo":"anamnese","nome":"Anamnese","uso":"anamnese"},
{"codigo":"atendimento","nome":"Registro de atendimento","uso":"atendimento"},
{"codigo":"avaliacao","nome":"Avaliação por área","uso":"atendimento"},
{"codigo":"receita","nome":"Receita","uso":"documento","aviso":"Medicamentos de controle especial exigem receituário próprio."},
{"codigo":"atestado","nome":"Atestado ou declaração","uso":"documento"},
{"codigo":"parecer","nome":"Parecer","uso":"documento"},
{"codigo":"laudo","nome":"Laudo","uso":"documento"},
{"codigo":"relatorio","nome":"Relatório ou encaminhamento","uso":"documento"},
{"codigo":"exames","nome":"Solicitação de exames","uso":"documento"},
{"codigo":"consentimento","nome":"Termo de consentimento","uso":"documento","aviso":"Explique o conteúdo ao paciente e colha a assinatura dele antes do procedimento."},
{"codigo":"orientacao","nome":"Orientações ao paciente","uso":"documento"}],
"modelos":[
{"tipo":"anamnese","nome":"Anamnese fonoaudiológica","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 649/2022 (prontuário)","campos":[{"rotulo":"Quem informa e parentesco","tipo":"texto"},{"rotulo":"Encaminhado por","tipo":"texto"},{"rotulo":"Gestação e parto","tipo":"texto-longo"},{"rotulo":"Triagem auditiva neonatal (teste da orelhinha)","tipo":"opcoes","opcoes":["Passou","Falhou","Não fez","Não sabe"]},{"rotulo":"Desenvolvimento motor (sentou, andou)","tipo":"texto-longo"},{"rotulo":"Idade das primeiras palavras","tipo":"texto"},{"rotulo":"Idade das primeiras frases","tipo":"texto"},{"rotulo":"Desenvolvimento da fala e da linguagem","tipo":"texto-longo"},{"rotulo":"Compreende o que falam","tipo":"opcoes","opcoes":["Sim","Em parte","Não"]},{"rotulo":"Usa ou usou chupeta, mamadeira ou suga o dedo","tipo":"sim-nao"},{"rotulo":"Audição","tipo":"opcoes","opcoes":["Sem queixa","Com queixa","Usa aparelho auditivo","Usa implante coclear"]},{"rotulo":"Otites de repetição","tipo":"sim-nao"},{"rotulo":"Alimentação, mastigação e deglutição","tipo":"texto-longo"},{"rotulo":"Respira pela boca","tipo":"sim-nao"},{"rotulo":"Ronca ou baba ao dormir","tipo":"sim-nao"},{"rotulo":"Voz","tipo":"texto-longo"},{"rotulo":"Escola, leitura e escrita","tipo":"texto-longo"},{"rotulo":"Comportamento e interação social","tipo":"texto-longo"},{"rotulo":"Línguas faladas em casa e rotina de comunicação","tipo":"texto-longo"},{"rotulo":"Outros acompanhamentos e exames já feitos","tipo":"texto-longo"}]},
{"tipo":"anamnese","nome":"Avaliação fonoaudiológica do adulto","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 649/2022 (prontuário)","campos":[{"rotulo":"Encaminhado por","tipo":"texto"},{"rotulo":"Área da queixa","tipo":"opcoes","opcoes":["Voz","Linguagem","Fala","Deglutição","Audição","Motricidade orofacial"]},{"rotulo":"Início e evolução da queixa","tipo":"texto"},{"rotulo":"Uso profissional da voz e hábitos vocais","tipo":"texto-longo"},{"rotulo":"Fala, linguagem e compreensão","tipo":"texto-longo"},{"rotulo":"Teve AVC, traumatismo ou doença neurológica","tipo":"sim-nao"},{"rotulo":"Engasga ou tosse ao comer ou beber","tipo":"sim-nao"},{"rotulo":"Consistência da alimentação","tipo":"opcoes","opcoes":["Normal","Macia","Pastosa","Líquida espessada","Sonda"]},{"rotulo":"Perdeu peso sem querer","tipo":"sim-nao"},{"rotulo":"Audição","tipo":"opcoes","opcoes":["Sem queixa","Com queixa","Usa aparelho auditivo","Usa implante coclear"]},{"rotulo":"Zumbido ou tontura","tipo":"sim-nao"},{"rotulo":"Dentes, próteses, mastigação e respiração","tipo":"texto-longo"},{"rotulo":"Testes e exames realizados, com resultados","tipo":"texto-longo"},{"rotulo":"Diagnóstico fonoaudiológico","tipo":"texto-longo"},{"rotulo":"Plano terapêutico e recomendações","tipo":"texto-longo"}]},
{"tipo":"atendimento","nome":"Sessão de fonoaudiologia","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 649/2022 (prontuário)","campos":[{"rotulo":"Área trabalhada","tipo":"opcoes","opcoes":["Linguagem","Fala","Voz","Motricidade orofacial","Audição","Disfagia","Leitura e escrita","Fluência"]},{"rotulo":"Objetivos da sessão","tipo":"texto-longo"},{"rotulo":"Condição do paciente no atendimento","tipo":"texto-longo"},{"rotulo":"Procedimentos e exercícios realizados","tipo":"texto-longo"},{"rotulo":"Participação","tipo":"opcoes","opcoes":["Ótima","Boa","Regular","Baixa"]},{"rotulo":"Evolução observada","tipo":"texto-longo"},{"rotulo":"O que impediu a conduta, se houve","tipo":"texto-longo"},{"rotulo":"Contato com outros profissionais","tipo":"texto-longo"},{"rotulo":"Orientações ao paciente ou responsável","tipo":"texto-longo"}]},
{"tipo":"atestado","nome":"Atestado fonoaudiológico","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 645/2021 (documentos), arts. 4º e 5º. O CFM entende que só médicos e dentistas atestam afastamento do trabalho; confirme se quem vai receber aceita.","conteudo":"Atesto, a pedido da pessoa interessada e para fins de ____________, que {paciente}, CPF {cpf}, está sob acompanhamento fonoaudiológico e necessita de dispensa de ____________ por ____ dia(s), a partir de {data}.\n\nCódigo diagnóstico (CID ou CIF), somente se autorizado: ____________\nAutorizo a inclusão do código: ______________________________________ (paciente ou responsável)"},
{"tipo":"parecer","nome":"Parecer fonoaudiológico","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 645/2021 (documentos), arts. 3º, 5º e 7º","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nSolicitante: ____________\n\nQUESTÃO APRESENTADA\n\n\nANÁLISE TÉCNICA\n\n\nCONCLUSÃO\n\n\nREFERÊNCIAS\n"},
{"tipo":"laudo","nome":"Laudo de avaliação fonoaudiológica","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 645/2021 (documentos), arts. 5º, 7º e 8º","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nData da avaliação: ____/____/______\n\nMOTIVO DA AVALIAÇÃO\n\n\nINSTRUMENTOS, TESTES E TÉCNICAS UTILIZADOS\n\n\nRESULTADOS (características normais e alterações)\n\n\nCONCLUSÃO OU HIPÓTESE DIAGNÓSTICA\n\n\nENCAMINHAMENTOS\n"},
{"tipo":"relatorio","nome":"Relatório fonoaudiológico","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 645/2021 (documentos), arts. 5º e 7º","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nInício do atendimento: ____/____/______\n\nMOTIVO E SITUAÇÃO INICIAL\n\n\nAVALIAÇÕES E EXAMES (com as datas)\n\n\nDIAGNÓSTICO FONOAUDIOLÓGICO\n\n\nATENDIMENTO REALIZADO E EVOLUÇÃO\n\n\nPROGNÓSTICO\n\n\nENCAMINHAMENTOS E RECOMENDAÇÕES\n"},
{"tipo":"consentimento","nome":"Consentimento para tratamento fonoaudiológico","especialidades":["Fonoaudiologia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nResponsável legal, se houver: {responsavel}\n\nDeclaro que recebi de {profissional}, em linguagem que compreendi, as informações abaixo sobre o tratamento fonoaudiológico:\n\n1. Avaliação e procedimentos propostos:\n\n2. Objetivos e tempo estimado:\n\n3. Benefícios esperados:\n\n4. Riscos e desconfortos possíveis:\n\n5. Alternativas e consequências de não tratar:\n\n6. Participação da família e frequência necessária:\n\nPude fazer perguntas e minhas dúvidas foram respondidas. Sei que não há garantia de resultado e que posso retirar este consentimento a qualquer momento, sem prejuízo do meu atendimento.\n\nSendo assim, consinto livremente com a realização.\n\n\n______________________________________\nPaciente ou responsável legal: {paciente}\nCPF: ____________"},
{"tipo":"orientacao","nome":"Cuidados com a voz","especialidades":["Fonoaudiologia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\n\n- Beba água em pequenos goles ao longo do dia.\n- Evite gritar, cochichar e pigarrear.\n- Descanse a voz depois de uso intenso.\n- Evite cigarro e excesso de álcool.\n- Fale sem competir com som alto.\n- Rouquidão por mais de 15 dias precisa de avaliação médica.\n\nExercícios indicados:\n1. ____________\n   Repetições e frequência: ____________"},
{"tipo":"orientacao","nome":"Estímulo da fala em casa","especialidades":["Fonoaudiologia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\n\n- Fale de frente para a criança, com frases curtas e corretas.\n- Dê tempo para ela responder, sem completar por ela.\n- Repita a palavra do jeito certo, sem exigir correção.\n- Leia e cante junto todos os dias.\n- Reduza o tempo de tela e converse durante a rotina.\n\nAtividades desta semana:\n1. ____________\n2. ____________"},
{"tipo":"orientacao","nome":"Alimentação segura na disfagia","especialidades":["Fonoaudiologia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\n\nConsistência dos alimentos: ____________\nConsistência dos líquidos: ____________\nUtensílio e volume por vez: ____________\nPosição: sentado(a), com o tronco reto, durante a refeição e por ____ minutos depois.\nManobras indicadas: ____________\n\nPare e procure atendimento se houver engasgo forte, falta de ar, voz molhada, febre ou mudança de cor."},
{"tipo":"avaliacao","nome":"Avaliação de linguagem infantil","especialidades":["Fonoaudiologia"],"referencia":"Roteiro próprio, pela prática da área; não substitui teste nem protocolo padronizado. Registro: Resolução CFFa 649/2022","campos":[{"rotulo":"Quem acompanhou e como foi a colaboração","tipo":"texto"},{"rotulo":"Testes e protocolos usados, com a data","tipo":"texto"},{"rotulo":"Contato visual e atenção compartilhada","tipo":"opcoes","opcoes":["Adequados","Às vezes","Raros","Ausentes"]},{"rotulo":"Intenção de se comunicar","tipo":"opcoes","opcoes":["Frequente","Às vezes","Rara","Ausente"]},{"rotulo":"Meio de comunicação mais usado","tipo":"opcoes","opcoes":["Gestos","Sons","Palavras soltas","Frases","Sinais","Comunicação alternativa"]},{"rotulo":"Compreensão","tipo":"opcoes","opcoes":["Conversa e ordens complexas","Ordens simples","Só com gesto ou pista","Não compreende"]},{"rotulo":"Vocabulário (quantidade e exemplos)","tipo":"texto"},{"rotulo":"Tamanho das frases, com exemplo","tipo":"texto"},{"rotulo":"Gramática e organização da frase","tipo":"texto-longo"},{"rotulo":"Conta histórias e fatos","tipo":"texto-longo"},{"rotulo":"Uso da linguagem na conversa (turnos, assunto, perguntas)","tipo":"texto-longo"},{"rotulo":"Brincar","tipo":"opcoes","opcoes":["Simbólico","Funcional","Exploratório","Repetitivo","Não brincou"]},{"rotulo":"Amostra de fala","tipo":"texto-longo"},{"rotulo":"Comparação com o esperado para a idade e a fonte usada","tipo":"texto-longo"},{"rotulo":"Diagnóstico ou hipótese fonoaudiológica","tipo":"texto-longo"},{"rotulo":"Conduta e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"avaliacao","nome":"Avaliação de fala e fonologia","especialidades":["Fonoaudiologia"],"referencia":"Roteiro próprio, pela prática da área; não substitui teste nem protocolo padronizado. Registro: Resolução CFFa 649/2022","campos":[{"rotulo":"Testes e protocolos usados, com a data","tipo":"texto"},{"rotulo":"Forma da coleta","tipo":"opcoes","opcoes":["Nomeação","Repetição","Fala espontânea","Mais de uma"]},{"rotulo":"Transcrição da amostra (palavra e produção)","tipo":"fonetica"},{"rotulo":"Sons produzidos corretamente","tipo":"fonetica"},{"rotulo":"Sons ausentes ou trocados, com a posição na palavra","tipo":"fonetica"},{"rotulo":"Omite sílabas","tipo":"sim-nao"},{"rotulo":"Omite o som do fim da sílaba","tipo":"sim-nao"},{"rotulo":"Simplifica encontro consonantal","tipo":"sim-nao"},{"rotulo":"Troca sons produzidos atrás por sons da frente","tipo":"sim-nao"},{"rotulo":"Troca fricativas por plosivas","tipo":"sim-nao"},{"rotulo":"Troca ou omite as líquidas (l, lh, r)","tipo":"sim-nao"},{"rotulo":"Troca sons vozeados por surdos","tipo":"sim-nao"},{"rotulo":"Outras trocas e em que situação acontecem","tipo":"texto-longo"},{"rotulo":"Consegue imitar o som certo quando recebe o modelo","tipo":"sim-nao"},{"rotulo":"Inconsistência ao repetir a mesma palavra","tipo":"opcoes","opcoes":["Não","Às vezes","Sempre"]},{"rotulo":"Ceceio ou distorção","tipo":"opcoes","opcoes":["Não","Anterior","Lateral","Outra distorção"]},{"rotulo":"Quem não convive entende a fala","tipo":"opcoes","opcoes":["Tudo","Quase tudo","Metade","Pouco","Nada"]},{"rotulo":"Percentual de consoantes corretas, se calculado","tipo":"texto"},{"rotulo":"Diagnóstico ou hipótese fonoaudiológica","tipo":"texto-longo"},{"rotulo":"Conduta e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"avaliacao","nome":"Avaliação de voz","especialidades":["Fonoaudiologia"],"referencia":"Roteiro próprio, pela prática da área; não substitui teste nem protocolo padronizado. Registro: Resolução CFFa 649/2022. Escala GRBASI: 0 ausente, 1 leve, 2 moderado, 3 intenso","campos":[{"rotulo":"Queixa e há quanto tempo","tipo":"texto"},{"rotulo":"Profissão e uso da voz","tipo":"texto"},{"rotulo":"Exame da laringe (data, quem fez e resultado)","tipo":"texto-longo"},{"rotulo":"G: grau geral da alteração","tipo":"opcoes","opcoes":["0","1","2","3"]},{"rotulo":"R: rugosidade","tipo":"opcoes","opcoes":["0","1","2","3"]},{"rotulo":"B: soprosidade","tipo":"opcoes","opcoes":["0","1","2","3"]},{"rotulo":"A: astenia","tipo":"opcoes","opcoes":["0","1","2","3"]},{"rotulo":"S: tensão","tipo":"opcoes","opcoes":["0","1","2","3"]},{"rotulo":"I: instabilidade","tipo":"opcoes","opcoes":["0","1","2","3"]},{"rotulo":"Tempo máximo de fonação em /a/ (segundos)","tipo":"numero"},{"rotulo":"Tempo de /s/ (segundos)","tipo":"numero"},{"rotulo":"Tempo de /z/ (segundos)","tipo":"numero"},{"rotulo":"Frequência fundamental (Hz), se medida","tipo":"numero"},{"rotulo":"Tom","tipo":"opcoes","opcoes":["Adequado","Agudo","Grave"]},{"rotulo":"Intensidade","tipo":"opcoes","opcoes":["Adequada","Fraca","Forte"]},{"rotulo":"Ressonância","tipo":"opcoes","opcoes":["Equilibrada","Laringofaríngea","Hipernasal","Hiponasal"]},{"rotulo":"Ataque vocal","tipo":"opcoes","opcoes":["Isocrônico","Brusco","Soproso"]},{"rotulo":"Respiração","tipo":"opcoes","opcoes":["Costodiafragmática","Média","Superior","Mista"]},{"rotulo":"Tensão no pescoço, postura e coordenação com a fala","tipo":"texto-longo"},{"rotulo":"Hábitos e fatores de risco","tipo":"texto-longo"},{"rotulo":"Questionário de autoavaliação e resultado","tipo":"texto"},{"rotulo":"Diagnóstico ou hipótese fonoaudiológica","tipo":"texto-longo"},{"rotulo":"Conduta e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"avaliacao","nome":"Avaliação de motricidade orofacial","especialidades":["Fonoaudiologia"],"referencia":"Roteiro próprio, pela prática da área; não substitui teste nem protocolo padronizado. Registro: Resolução CFFa 649/2022","campos":[{"rotulo":"Testes e protocolos usados, com a data","tipo":"texto"},{"rotulo":"Face, simetria e postura de cabeça","tipo":"texto-longo"},{"rotulo":"Lábios em repouso","tipo":"opcoes","opcoes":["Fechados","Entreabertos","Fechados com esforço","Abertos"]},{"rotulo":"Posição da língua em repouso","tipo":"opcoes","opcoes":["Papila","Assoalho da boca","Entre os dentes","Não observada"]},{"rotulo":"Tônus dos lábios","tipo":"opcoes","opcoes":["Adequado","Diminuído","Aumentado"]},{"rotulo":"Tônus da língua","tipo":"opcoes","opcoes":["Adequado","Diminuído","Aumentado"]},{"rotulo":"Tônus das bochechas","tipo":"opcoes","opcoes":["Adequado","Diminuído","Aumentado"]},{"rotulo":"Mobilidade de lábios, língua e mandíbula","tipo":"texto-longo"},{"rotulo":"Frênulo da língua","tipo":"opcoes","opcoes":["Sem alteração","Com alteração","Precisa de protocolo específico"]},{"rotulo":"Dentes, mordida e aparelho ou prótese","tipo":"texto-longo"},{"rotulo":"Respiração","tipo":"opcoes","opcoes":["Nasal","Oral","Oronasal"]},{"rotulo":"Mastigação","tipo":"opcoes","opcoes":["Bilateral alternada","Bilateral simultânea","Só à direita","Só à esquerda"]},{"rotulo":"Deglutição (interposição, contração, escape, ruído)","tipo":"texto-longo"},{"rotulo":"Dor ou ruído na articulação da mandíbula","tipo":"texto-longo"},{"rotulo":"Hábitos orais","tipo":"texto-longo"},{"rotulo":"Efeito na fala","tipo":"texto-longo"},{"rotulo":"Diagnóstico ou hipótese fonoaudiológica","tipo":"texto-longo"},{"rotulo":"Conduta e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"avaliacao","nome":"Avaliação de disfagia","especialidades":["Fonoaudiologia"],"referencia":"Roteiro próprio, pela prática da área; não substitui teste nem protocolo padronizado. Registro: Resolução CFFa 649/2022. FOIS: escala de ingestão oral, de 1 (nada por via oral) a 7 (sem restrição)","campos":[{"rotulo":"Diagnóstico médico e data do início","tipo":"texto"},{"rotulo":"Via de alimentação atual","tipo":"opcoes","opcoes":["Oral","Sonda","Gastrostomia","Mista"]},{"rotulo":"Nível FOIS no início","tipo":"opcoes","opcoes":["1","2","3","4","5","6","7"]},{"rotulo":"Estado de alerta","tipo":"opcoes","opcoes":["Alerta","Sonolento","Oscilante"]},{"rotulo":"Respiração","tipo":"opcoes","opcoes":["Ar ambiente","Oxigênio","Traqueostomia","Ventilação mecânica"]},{"rotulo":"Pneumonia recente ou de repetição","tipo":"sim-nao"},{"rotulo":"Perda de peso ou desidratação","tipo":"sim-nao"},{"rotulo":"Exame da boca, dentes, saliva e sensibilidade","tipo":"texto-longo"},{"rotulo":"Voz antes da oferta","tipo":"texto"},{"rotulo":"Saturação e frequência respiratória antes da oferta","tipo":"texto"},{"rotulo":"Consistências, volumes e utensílios testados","tipo":"texto-longo"},{"rotulo":"Escape pela boca ou resíduo","tipo":"opcoes","opcoes":["Não","Em alguma consistência","Em todas"]},{"rotulo":"Tosse, engasgo ou pigarro","tipo":"opcoes","opcoes":["Não","Antes de engolir","Durante","Depois"]},{"rotulo":"Voz molhada depois da oferta","tipo":"opcoes","opcoes":["Não","Sim","Não foi possível avaliar"]},{"rotulo":"Saturação e frequência respiratória depois da oferta","tipo":"texto"},{"rotulo":"Manobras e posturas testadas, com o resultado","tipo":"texto-longo"},{"rotulo":"Exame instrumental (videofluoroscopia ou videoendoscopia)","tipo":"texto-longo"},{"rotulo":"Conclusão da deglutição","tipo":"opcoes","opcoes":["Funcional","Disfagia leve","Disfagia moderada","Disfagia grave"]},{"rotulo":"Consistências e via de alimentação recomendadas","tipo":"texto-longo"},{"rotulo":"Conduta, orientações e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"avaliacao","nome":"Avaliação de fluência","especialidades":["Fonoaudiologia"],"referencia":"Roteiro próprio, pela prática da área; não substitui teste nem protocolo padronizado. Registro: Resolução CFFa 649/2022","campos":[{"rotulo":"Idade de início e como começou","tipo":"texto"},{"rotulo":"Há outras pessoas que gaguejam na família","tipo":"sim-nao"},{"rotulo":"Testes e protocolos usados, com a data","tipo":"texto"},{"rotulo":"Situação da coleta (conversa, leitura, relato)","tipo":"texto"},{"rotulo":"Sílabas da amostra","tipo":"numero"},{"rotulo":"Rupturas comuns (hesitação, interjeição, revisão)","tipo":"numero"},{"rotulo":"Rupturas da gagueira (repetição de sons e sílabas, prolongamento, bloqueio)","tipo":"numero"},{"rotulo":"Percentual de sílabas gaguejadas","tipo":"numero"},{"rotulo":"Duração das rupturas mais longas (segundos)","tipo":"texto"},{"rotulo":"Velocidade (sílabas por minuto)","tipo":"numero"},{"rotulo":"Movimentos e esforço que acompanham a fala","tipo":"texto-longo"},{"rotulo":"Situações que pioram e que melhoram","tipo":"texto-longo"},{"rotulo":"Palavras ou situações evitadas","tipo":"texto-longo"},{"rotulo":"Como a pessoa e a família reagem","tipo":"texto-longo"},{"rotulo":"Impacto na escola, no trabalho e na vida social","tipo":"texto-longo"},{"rotulo":"Conclusão","tipo":"opcoes","opcoes":["Fluência típica","Gagueira leve","Gagueira moderada","Gagueira grave","Taquifemia","Outro transtorno"]},{"rotulo":"Conduta e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"avaliacao","nome":"Avaliação de leitura e escrita","especialidades":["Fonoaudiologia"],"referencia":"Roteiro próprio, pela prática da área; não substitui teste nem protocolo padronizado. Registro: Resolução CFFa 649/2022","campos":[{"rotulo":"Escola, ano e método de alfabetização","tipo":"texto"},{"rotulo":"Reprovação ou apoio escolar","tipo":"texto"},{"rotulo":"Testes e protocolos usados, com a data","tipo":"texto"},{"rotulo":"Visão e audição avaliadas","tipo":"sim-nao"},{"rotulo":"Consciência das sílabas","tipo":"opcoes","opcoes":["Adequada","Em desenvolvimento","Alterada"]},{"rotulo":"Consciência dos sons","tipo":"opcoes","opcoes":["Adequada","Em desenvolvimento","Alterada"]},{"rotulo":"Conhecimento das letras e dos sons delas","tipo":"opcoes","opcoes":["Todas","Maioria","Poucas","Nenhuma"]},{"rotulo":"Nomeação rápida","tipo":"opcoes","opcoes":["Adequada","Lenta","Não avaliada"]},{"rotulo":"Memória de palavras e números","tipo":"texto-longo"},{"rotulo":"Leitura","tipo":"opcoes","opcoes":["Não lê","Soletra","Silabada","Fluente"]},{"rotulo":"Palavras lidas por minuto","tipo":"numero"},{"rotulo":"Erros na leitura","tipo":"texto-longo"},{"rotulo":"Compreensão do que lê","tipo":"opcoes","opcoes":["Adequada","Parcial","Insuficiente"]},{"rotulo":"Fase da escrita","tipo":"opcoes","opcoes":["Pré-silábica","Silábica","Silábico-alfabética","Alfabética","Ortográfica"]},{"rotulo":"Erros na escrita, com exemplos","tipo":"texto-longo"},{"rotulo":"Produção de texto","tipo":"texto-longo"},{"rotulo":"Matemática e atenção, se houver queixa","tipo":"texto-longo"},{"rotulo":"Diagnóstico ou hipótese fonoaudiológica","tipo":"texto-longo"},{"rotulo":"Conduta, orientação à escola e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"avaliacao","nome":"Avaliação audiológica","especialidades":["Fonoaudiologia"],"referencia":"Guia de Orientação na Avaliação Audiológica (Sistema de Conselhos de Fonoaudiologia, 2023). O Guia pede que se informe a classificação adotada","campos":[{"rotulo":"Queixa, zumbido ou tontura","tipo":"texto"},{"rotulo":"Meatoscopia da orelha direita","tipo":"opcoes","opcoes":["Sem obstrução","Obstrução parcial","Obstrução total"]},{"rotulo":"Meatoscopia da orelha esquerda","tipo":"opcoes","opcoes":["Sem obstrução","Obstrução parcial","Obstrução total"]},{"rotulo":"Audiômetro, calibração e transdutor","tipo":"texto"},{"rotulo":"Repouso auditivo (horas)","tipo":"texto"},{"rotulo":"Classificação de grau adotada","tipo":"opcoes","opcoes":["OMS","Lloyd e Kaplan","BIAP","Northern e Downs","Outra"]},{"rotulo":"Média tonal da orelha direita (dB NA)","tipo":"numero"},{"rotulo":"Média tonal da orelha esquerda (dB NA)","tipo":"numero"},{"rotulo":"Frequências usadas na média","tipo":"texto"},{"rotulo":"Tipo de perda na orelha direita","tipo":"opcoes","opcoes":["Sem perda","Condutiva","Sensorioneural","Mista"]},{"rotulo":"Grau e configuração na orelha direita","tipo":"texto"},{"rotulo":"Tipo de perda na orelha esquerda","tipo":"opcoes","opcoes":["Sem perda","Condutiva","Sensorioneural","Mista"]},{"rotulo":"Grau e configuração na orelha esquerda","tipo":"texto"},{"rotulo":"Limiar e índice de fala da orelha direita (LRF e IPRF)","tipo":"texto"},{"rotulo":"Limiar e índice de fala da orelha esquerda (LRF e IPRF)","tipo":"texto"},{"rotulo":"Timpanograma da orelha direita","tipo":"opcoes","opcoes":["A","Ar (As)","Ad","B","C","Não realizado"]},{"rotulo":"Timpanograma da orelha esquerda","tipo":"opcoes","opcoes":["A","Ar (As)","Ad","B","C","Não realizado"]},{"rotulo":"Reflexos do estapédio","tipo":"texto-longo"},{"rotulo":"Emissões otoacústicas, PEATE ou outros exames","tipo":"texto-longo"},{"rotulo":"Conclusão por orelha","tipo":"texto-longo"},{"rotulo":"Conduta e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"avaliacao","nome":"Avaliação de comunicação no autismo e comunicação alternativa","especialidades":["Fonoaudiologia"],"referencia":"Roteiro próprio, pela prática da área; não substitui teste nem protocolo padronizado. Registro: Resolução CFFa 649/2022","campos":[{"rotulo":"Diagnóstico médico, data e quem fez","tipo":"texto"},{"rotulo":"Testes e protocolos usados, com a data","tipo":"texto"},{"rotulo":"Como se comunica hoje","tipo":"opcoes","opcoes":["Fala","Gestos","Leva a pessoa até o objeto","Figuras","Dispositivo com voz","Comportamento"]},{"rotulo":"Pede, recusa, comenta e pergunta: como faz cada um","tipo":"texto-longo"},{"rotulo":"Atende pelo nome","tipo":"opcoes","opcoes":["Sempre","Às vezes","Não"]},{"rotulo":"Atenção compartilhada","tipo":"opcoes","opcoes":["Inicia e responde","Só responde","Não observada"]},{"rotulo":"Imitação","tipo":"opcoes","opcoes":["Gestos e sons","Só gestos","Só sons","Não imita"]},{"rotulo":"Ecolalia","tipo":"opcoes","opcoes":["Não","Imediata","Tardia","As duas"]},{"rotulo":"Compreensão da fala no dia a dia","tipo":"texto-longo"},{"rotulo":"Interesses e o que motiva","tipo":"texto-longo"},{"rotulo":"Sensibilidade a sons, toque, luz ou alimentos","tipo":"texto-longo"},{"rotulo":"O que causa desconforto e o que acalma","tipo":"texto-longo"},{"rotulo":"Acesso motor e visual para usar figuras ou dispositivo","tipo":"texto-longo"},{"rotulo":"Recurso de comunicação testado e resultado","tipo":"texto-longo"},{"rotulo":"Parceiros de comunicação e treino da família","tipo":"texto-longo"},{"rotulo":"Objetivos combinados com a família","tipo":"texto-longo"},{"rotulo":"Conduta e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"avaliacao","nome":"Avaliação de afasia e fala no adulto neurológico","especialidades":["Fonoaudiologia"],"referencia":"Roteiro próprio, pela prática da área; não substitui teste nem protocolo padronizado. Registro: Resolução CFFa 649/2022","campos":[{"rotulo":"Lesão ou doença, data e exame de imagem","tipo":"texto"},{"rotulo":"Escolaridade, profissão e mão dominante","tipo":"texto"},{"rotulo":"Testes e protocolos usados, com a data","tipo":"texto"},{"rotulo":"Fala espontânea","tipo":"opcoes","opcoes":["Fluente","Não fluente","Ausente"]},{"rotulo":"Compreensão oral","tipo":"opcoes","opcoes":["Preservada","Alterada para frases complexas","Alterada para ordens simples","Ausente"]},{"rotulo":"Repetição","tipo":"opcoes","opcoes":["Preservada","Alterada","Ausente"]},{"rotulo":"Nomeação","tipo":"opcoes","opcoes":["Preservada","Alterada","Ausente"]},{"rotulo":"Trocas de sons e palavras (parafasias), com a transcrição","tipo":"fonetica"},{"rotulo":"Leitura","tipo":"opcoes","opcoes":["Preservada","Alterada","Ausente","Não avaliada"]},{"rotulo":"Escrita","tipo":"opcoes","opcoes":["Preservada","Alterada","Ausente","Não avaliada"]},{"rotulo":"Atenção, memória e funções executivas","tipo":"texto-longo"},{"rotulo":"Sinais de apraxia da fala","tipo":"sim-nao"},{"rotulo":"Sinais de disartria","tipo":"sim-nao"},{"rotulo":"Respiração, voz, ressonância, articulação e prosódia","tipo":"texto-longo"},{"rotulo":"Inteligibilidade","tipo":"opcoes","opcoes":["Preservada","Levemente reduzida","Muito reduzida","Ininteligível"]},{"rotulo":"Queixa para engolir (usar a ficha de disfagia)","tipo":"sim-nao"},{"rotulo":"Comunicação no dia a dia e apoio da família","tipo":"texto-longo"},{"rotulo":"Diagnóstico ou hipótese fonoaudiológica","tipo":"texto-longo"},{"rotulo":"Conduta e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"avaliacao","nome":"Avaliação da amamentação e do frênulo da língua","especialidades":["Fonoaudiologia"],"referencia":"Roteiro próprio, pela prática da área; não substitui teste nem protocolo padronizado. Registro: Resolução CFFa 649/2022. A Lei 13.002/2014 obriga o protocolo de avaliação do frênulo em bebês nas maternidades","campos":[{"rotulo":"Idade do bebê e semanas ao nascer","tipo":"texto"},{"rotulo":"Peso ao nascer e peso atual","tipo":"texto"},{"rotulo":"Alimentação atual","tipo":"opcoes","opcoes":["Só peito","Peito e fórmula","Só fórmula","Sonda"]},{"rotulo":"Queixa da mãe ou de quem cuida","tipo":"texto-longo"},{"rotulo":"Mamadas por dia e duração","tipo":"texto"},{"rotulo":"Dor ao amamentar","tipo":"opcoes","opcoes":["Não","No início","Durante toda a mamada"]},{"rotulo":"Mamas e mamilos","tipo":"texto-longo"},{"rotulo":"Posição e pega","tipo":"texto-longo"},{"rotulo":"Sucção","tipo":"opcoes","opcoes":["Ritmada","Fraca","Com pausas longas","Ausente"]},{"rotulo":"Estalos ou escape de leite","tipo":"sim-nao"},{"rotulo":"Engasga, tosse ou muda de cor","tipo":"sim-nao"},{"rotulo":"Protocolo do frênulo usado e pontuação","tipo":"texto"},{"rotulo":"Conclusão sobre o frênulo","tipo":"opcoes","opcoes":["Sem alteração","Com alteração","Reavaliar","Não avaliado"]},{"rotulo":"Orientações dadas","tipo":"texto-longo"},{"rotulo":"Conduta e encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"relatorio","nome":"Relatório para a escola","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 645/2021, arts. 5º e 7º, e Código de Ética da Fonoaudiologia, art. 23 (sigilo): entregue ao paciente ou responsável, ou com autorização por escrito. Informe só o que ajuda em sala: sem diagnóstico detalhado, história familiar ou CID","conteudo":"À escola: ____________\nAos cuidados de: ____________\n\nAluno(a): {paciente}, {idade}\nAno escolar: ____________\n\nFINALIDADE\nApoiar a comunicação e a aprendizagem na escola.\n\nACOMPANHAMENTO\nFaz acompanhamento fonoaudiológico desde ____/____/______, ____ vez(es) por semana.\n\nO QUE PODE SER OBSERVADO EM SALA\n\n\nO QUE AJUDA\n- \n- \n- \n\nO QUE EVITAR\n- \n\nPEDIDO À ESCOLA\nInformar como a criança se comunica, participa, lê e escreve: ____________\n\nEste relatório é confidencial, entregue com autorização do responsável legal, {responsavel}, e não deve ser usado para outro fim.\n\nAutorização: ______________________________________"},
{"tipo":"relatorio","nome":"Relatório para o médico","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 645/2021, arts. 5º e 7º, e Código de Ética da Fonoaudiologia, art. 23 (sigilo): entregue ao paciente ou responsável, ou com autorização por escrito.","conteudo":"Ao(À) Dr(a).: ____________\nEspecialidade: ____________\n\nPaciente: {paciente}, nascimento {nascimento} ({idade})\n\nMOTIVO DO CONTATO\n\n\nRESUMO DO CASO\n\n\nAVALIAÇÃO FONOAUDIOLÓGICA (data, instrumentos e resultados)\n\n\nDIAGNÓSTICO OU HIPÓTESE FONOAUDIOLÓGICA\n\n\nCONDUTA E EVOLUÇÃO\n\n\nPERGUNTA OU AVALIAÇÃO SOLICITADA\n\n\nPeço retorno com suas conclusões. Contato: {telefone}"},
{"tipo":"relatorio","nome":"Relatório para o convênio","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 645/2021, arts. 5º e 7º, e Código de Ética da Fonoaudiologia, art. 23 (sigilo): entregue ao paciente ou responsável, ou com autorização por escrito. O código (CID ou CIF) exige anuência por escrito no próprio documento (art. 4º)","conteudo":"Ao convênio: {convenio}\nBeneficiário(a): {nome_civil}\nNúmero no convênio: {carteirinha}\nCPF: {cpf}\nNascimento: {nascimento}\n\nSOLICITAÇÃO\n____ sessões de fonoaudiologia, ____ vez(es) por semana, por ____ meses.\n\nDIAGNÓSTICO FONOAUDIOLÓGICO\n\n\nAVALIAÇÃO (data, instrumentos e resultados)\n\n\nEVOLUÇÃO DESDE O ÚLTIMO PEDIDO\n\n\nOBJETIVOS E CRITÉRIOS DE ALTA\n\n\nJUSTIFICATIVA DA FREQUÊNCIA\n\n\nCódigo diagnóstico (CID ou CIF), somente se autorizado: ____________\nAutorizo a inclusão do código e o envio deste relatório ao convênio:\n______________________________________ (paciente ou responsável)"},
{"tipo":"relatorio","nome":"Relatório para a família","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 645/2021 (documentos), arts. 5º e 6º. Escreva sem termos técnicos","conteudo":"Paciente: {paciente}, {idade}\n\nPOR QUE COMEÇAMOS O ACOMPANHAMENTO\n\n\nO QUE FOI AVALIADO E O QUE ENCONTRAMOS\n\n\nO QUE JÁ MELHOROU\n\n\nEM QUE ESTAMOS TRABALHANDO AGORA\n\n\nCOMO VOCÊS PODEM AJUDAR EM CASA\n- \n- \n- \n\nPRÓXIMOS PASSOS\nNova avaliação prevista para ____/____/______.\n\nDúvidas: {telefone}"},
{"tipo":"relatorio","nome":"Relatório para a Justiça","especialidades":["Fonoaudiologia"],"referencia":"Resolução CFFa 645/2021 e Código de Ética da Fonoaudiologia, art. 23 (o sigilo cede à determinação judicial). Responda só ao que foi determinado. Quem atende a pessoa relata; perícia cabe a outro profissional","conteudo":"Ao Juízo: ____________\nProcesso: ____________\nDeterminação recebida em: ____/____/______\n\nPessoa atendida: {nome_civil}\nCPF: {cpf}\nNascimento: {nascimento}\n\nFINALIDADE\nAtender à determinação acima, como profissional que acompanha o caso, e não como perito(a).\n\nPERÍODO E FREQUÊNCIA DO ATENDIMENTO\n\n\nFATOS OBSERVADOS EM ATENDIMENTO (com as datas)\n\n\nAVALIAÇÕES, INSTRUMENTOS E RESULTADOS\n\n\nSITUAÇÃO ATUAL\n\n\nRESPOSTA AO QUE FOI PERGUNTADO\n\n\nLIMITES DESTE RELATÓRIO\n\n\nREFERÊNCIAS\n\n\nDocumento sigiloso, entregue por determinação judicial."},
{"tipo":"anamnese","nome":"Anamnese odontológica","especialidades":["Odontologia"],"referencia":"Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 1","campos":[{"rotulo":"Alerta (alergia, risco, necessidade especial)","tipo":"texto-longo"},{"rotulo":"Indicado por","tipo":"texto"},{"rotulo":"Contato de emergência","tipo":"texto"},{"rotulo":"Último tratamento odontológico","tipo":"texto"},{"rotulo":"Intercorrência em tratamento anterior","tipo":"texto-longo"},{"rotulo":"Alergia","tipo":"opcoes","opcoes":["Não","Medicamento","Anestésico","Alimento","Látex","Mais de uma"]},{"rotulo":"Reação a anestesia (o que houve)","tipo":"texto-longo"},{"rotulo":"Pressão arterial","tipo":"opcoes","opcoes":["Normal","Alta","Baixa"]},{"rotulo":"Problema cardíaco, marca-passo, stent ou prótese","tipo":"texto-longo"},{"rotulo":"Já teve endocardite bacteriana","tipo":"sim-nao"},{"rotulo":"Usa anticoagulante","tipo":"sim-nao"},{"rotulo":"Sangra por muito tempo quando se corta","tipo":"sim-nao"},{"rotulo":"Diabetes","tipo":"sim-nao"},{"rotulo":"Problema de tireoide","tipo":"sim-nao"},{"rotulo":"Problema respiratório","tipo":"texto-longo"},{"rotulo":"Problema renal ou no fígado","tipo":"texto-longo"},{"rotulo":"Problema de estômago ou refluxo","tipo":"texto-longo"},{"rotulo":"Doença infectocontagiosa","tipo":"texto-longo"},{"rotulo":"Osteoporose","tipo":"opcoes","opcoes":["Não","Sim, sem remédio","Sim, com remédio"]},{"rotulo":"Câncer e tratamento feito","tipo":"texto-longo"},{"rotulo":"Tratamento psicológico ou psiquiátrico","tipo":"texto-longo"},{"rotulo":"Gestante ou amamentando","tipo":"opcoes","opcoes":["Não","Gestante","Amamentando"]},{"rotulo":"Fumo, álcool e outras substâncias","tipo":"texto-longo"},{"rotulo":"Escovações por dia","tipo":"texto"},{"rotulo":"Fio dental","tipo":"opcoes","opcoes":["Não usa","Às vezes","Diariamente"]},{"rotulo":"Sangramento na gengiva","tipo":"opcoes","opcoes":["Não","Ao escovar","Ao usar fio","Espontâneo"]},{"rotulo":"Dor (dente, região e o que provoca)","tipo":"texto-longo"},{"rotulo":"Sensibilidade","tipo":"opcoes","opcoes":["Não","Frio","Quente","Doce","Mais de uma"]},{"rotulo":"Aperta ou range os dentes","tipo":"sim-nao"},{"rotulo":"Dor ou estalo ao abrir a boca","tipo":"texto-longo"},{"rotulo":"Respira pela boca","tipo":"sim-nao"},{"rotulo":"Próteses, implantes, canal ou aparelho","tipo":"texto-longo"},{"rotulo":"Médico assistente e telefone","tipo":"texto-longo"}]},
{"tipo":"anamnese","nome":"Anamnese odontológica infantil","especialidades":["Odontologia"],"referencia":"Adaptada do Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 1","campos":[{"rotulo":"Quem informa e parentesco","tipo":"texto"},{"rotulo":"Alergias e reação a anestesia","tipo":"texto-longo"},{"rotulo":"Doenças, internações e remédios em uso","tipo":"texto-longo"},{"rotulo":"Gestação, parto e amamentação","tipo":"texto-longo"},{"rotulo":"É a primeira consulta","tipo":"sim-nao"},{"rotulo":"Como reagiu em consultas anteriores","tipo":"texto-longo"},{"rotulo":"Quem escova os dentes","tipo":"opcoes","opcoes":["A criança","O adulto","Os dois"]},{"rotulo":"Escovações por dia","tipo":"texto"},{"rotulo":"Creme dental","tipo":"opcoes","opcoes":["Com flúor","Sem flúor","Não usa"]},{"rotulo":"Mama ou toma mamadeira à noite","tipo":"sim-nao"},{"rotulo":"Consumo de açúcar","tipo":"texto-longo"},{"rotulo":"Hábito de sucção","tipo":"opcoes","opcoes":["Não","Chupeta","Dedo","Mamadeira"]},{"rotulo":"Respira pela boca","tipo":"sim-nao"},{"rotulo":"Queda ou batida nos dentes","tipo":"texto-longo"},{"rotulo":"Dor ou queixa","tipo":"texto-longo"}]},
{"tipo":"atendimento","nome":"Atendimento odontológico","especialidades":["Odontologia"],"referencia":"Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 1 (evolução)","campos":[{"rotulo":"Dentes e regiões tratados","tipo":"texto"},{"rotulo":"Pressão arterial","tipo":"texto"},{"rotulo":"Frequência cardíaca (bpm)","tipo":"numero"},{"rotulo":"Procedimentos realizados","tipo":"texto-longo"},{"rotulo":"Anestésico, técnica e quantidade","tipo":"texto"},{"rotulo":"Materiais utilizados (marca e lote, se aplicável)","tipo":"texto-longo"},{"rotulo":"Intercorrências","tipo":"texto-longo"},{"rotulo":"Prescrições, exames e encaminhamentos","tipo":"texto-longo"},{"rotulo":"Orientações após o procedimento","tipo":"texto-longo"},{"rotulo":"Próximo procedimento","tipo":"texto"}]},
{"tipo":"atendimento","nome":"Exame clínico e plano de tratamento","especialidades":["Odontologia"],"referencia":"Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 1","campos":[{"rotulo":"Exame extraoral (face, gânglios, ATM)","tipo":"texto-longo"},{"rotulo":"Exame intraoral (mucosa, língua, palato, gengiva)","tipo":"texto-longo"},{"rotulo":"Exames complementares","tipo":"texto-longo"},{"rotulo":"Diagnóstico","tipo":"texto-longo"},{"rotulo":"Plano: opção 1","tipo":"texto-longo"},{"rotulo":"Plano: opção 2","tipo":"texto-longo"},{"rotulo":"Plano: opção 3","tipo":"texto-longo"},{"rotulo":"Opção escolhida pelo paciente","tipo":"texto"},{"rotulo":"Riscos, custos e alternativas foram explicados","tipo":"sim-nao"}]},
{"tipo":"receita","nome":"Receita odontológica","especialidades":["Odontologia"],"referencia":"Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 7. Lei 5.081/1966","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento}\nEndereço: {endereco}\n\nUso interno\n\n1. Nome genérico, concentração e forma: ____________\n   Quantidade: ____________\n   Dose, intervalo e duração: ____________\n\nRecomendações:\n"},
{"tipo":"atestado","nome":"Atestado odontológico","especialidades":["Odontologia"],"referencia":"Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 6. Escreva a finalidade; o CID só entra a pedido do paciente","conteudo":"Atesto, a pedido da pessoa interessada e para fins de ____________, que {paciente}, CPF {cpf}, esteve sob meus cuidados profissionais em {data}, das ____h____ às ____h____, e necessita de ____ (__________) dia(s) de afastamento de suas atividades, a partir de ____/____/______.\n\nCiente e de acordo: ______________________________________ (paciente ou responsável)"},
{"tipo":"atestado","nome":"Atestado odontológico com CID","especialidades":["Odontologia"],"referencia":"Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 6. Use só a pedido do paciente","conteudo":"Atesto, a pedido da pessoa interessada, inclusive quanto à menção do CID, e para fins de ____________, que {paciente}, CPF {cpf}, esteve sob meus cuidados profissionais em {data}, das ____h____ às ____h____, em razão do CID ____________, com recomendação de repouso por ____ (__________) hora(s).\n\nCID autorizado por: ______________________________________ (paciente ou responsável)"},
{"tipo":"parecer","nome":"Parecer odontológico","especialidades":["Odontologia"],"referencia":"Estrutura usual de parecer; Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 8","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nSolicitante: ____________\n\nQUESTÃO APRESENTADA\n\n\nDENTES E REGIÕES AVALIADOS\n\n\nANÁLISE\n\n\nCONCLUSÃO\n\n\nCUIDADOS E OBSERVAÇÕES\n"},
{"tipo":"relatorio","nome":"Encaminhamento para avaliação médica","especialidades":["Odontologia"],"referencia":"Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 8","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\n\nSolicito avaliação, conduta e parecer médico no campo de ____________.\n\nO(a) paciente precisa do seguinte procedimento odontológico: ____________\nAnestesia local, com duração aproximada de ____ hora(s).\n\nPeço informar se o(a) paciente está apto(a) ao procedimento e quais cuidados são necessários antes e depois.\n\nCondições, doenças e remédios relatados:\n"},
{"tipo":"relatorio","nome":"Encaminhamento odontológico","especialidades":["Odontologia"],"referencia":"Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 8","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\n\nSolicito avaliação, conduta e parecer odontológico no campo de ____________.\n\nProcedimento planejado: ____________\nDentes e regiões a avaliar: ____________\n\nPeço detalhar a análise, o procedimento ou a conduta realizada e os cuidados específicos.\n\nCondições, doenças e remédios relatados:\n"},
{"tipo":"relatorio","nome":"Relatório de tratamento odontológico","especialidades":["Odontologia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nPeríodo do tratamento: ____________\n\nCONDIÇÃO INICIAL\n\n\nDENTES E REGIÕES TRATADOS\n\n\nPROCEDIMENTOS REALIZADOS\n\n\nINTERCORRÊNCIAS\n\n\nCONDIÇÃO ATUAL E RECOMENDAÇÕES\n"},
{"tipo":"exames","nome":"Solicitação de exames odontológicos","especialidades":["Odontologia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\n\nSolicito:\n[  ] Radiografia periapical. Dentes: ____________\n[  ] Radiografia interproximal\n[  ] Radiografia panorâmica\n[  ] Telerradiografia\n[  ] Tomografia. Região: ____________\n[  ] Exames de sangue: ____________\n[  ] Outro: ____________\n\nIndicação clínica:\n"},
{"tipo":"consentimento","nome":"Consentimento para tratamento odontológico","especialidades":["Odontologia"],"referencia":"Manual do Prontuário do Paciente em Odontologia (CFO, 2026), anexo 3. Complete conforme o caso: sem isso o termo pode não valer","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nResponsável legal, se houver: {responsavel}\nCirurgião(ã)-dentista: {profissional}, {registro}\n\nDeclaro, de forma voluntária, que recebi explicações em linguagem não técnica sobre meu caso, as alternativas de tratamento, seus benefícios, limitações, riscos, custos e etapas.\n\nComprometo-me a comparecer às consultas, seguir as recomendações, cuidar da higiene bucal e fazer os exames solicitados. Sei que não é possível garantir um resultado específico, porque ele depende também da resposta do meu organismo e da minha participação.\n\n1. Tratamento proposto e técnica escolhida:\n\n2. Objetivos e prazo estimado:\n\n3. Aspectos positivos:\n\n4. Riscos, complicações e reações possíveis:\n\n5. Outros tratamentos possíveis em caso de insucesso:\n\n6. Consequências de não realizar o tratamento:\n\n7. Limitações do caso ou da técnica:\n\n8. Conduta em caso de insucesso:\n\n9. Observação relevante:\n\nTodas as minhas dúvidas foram esclarecidas. Dou meu consentimento livre e esclarecido para a realização do tratamento.\n\n\n______________________________________\nPaciente ou responsável legal: {paciente}\nCPF: ____________"},
{"tipo":"orientacao","nome":"Cuidados após extração","especialidades":["Odontologia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\n\n- Morda a gaze pelo tempo orientado.\n- Não faça bochechos nem cuspa com força nas primeiras 24 horas.\n- Prefira alimentos frios e macios no primeiro dia.\n- Não use canudo e não toque no local.\n- Evite esforço físico, cigarro e álcool.\n- Escove os outros dentes normalmente.\n- Tome os remédios como prescritos.\n- Em caso de sangramento que não para, febre ou dor forte, entre em contato: {telefone}."},
{"tipo":"orientacao","nome":"Higiene bucal","especialidades":["Odontologia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\n\n- Escove os dentes após as refeições e antes de dormir, com escova macia e creme dental com flúor.\n- Passe fio dental todos os dias.\n- Limpe a língua.\n- Troque a escova a cada 3 meses ou quando as cerdas abrirem.\n- Reduza o açúcar entre as refeições.\n\nRecomendação para o seu caso: ____________\nRetorno em: ____________"},
{"tipo":"anamnese","nome":"Anamnese psicológica","especialidades":["Psicologia"],"referencia":"Resolução CFP 01/2009 (registro documental), art. 2º. Registre só o necessário; testes ficam em arquivo exclusivo do psicólogo","campos":[{"rotulo":"Encaminhado por","tipo":"texto"},{"rotulo":"Demanda (o que motivou a busca)","tipo":"texto-longo"},{"rotulo":"Início e evolução da queixa","tipo":"texto-longo"},{"rotulo":"História de vida","tipo":"texto-longo"},{"rotulo":"Relações familiares e sociais","tipo":"texto-longo"},{"rotulo":"Trabalho ou estudo","tipo":"texto-longo"},{"rotulo":"Sono, alimentação e rotina","tipo":"texto-longo"},{"rotulo":"Acompanhamento psicológico ou psiquiátrico anterior","tipo":"texto-longo"},{"rotulo":"Uso de álcool e outras substâncias","tipo":"texto-longo"},{"rotulo":"Risco para si ou para outros","tipo":"opcoes","opcoes":["Não identificado","Ideação","Plano ou tentativa","Risco a terceiros"]},{"rotulo":"Rede de apoio e contato em caso de crise","tipo":"texto-longo"},{"rotulo":"Objetivos do trabalho","tipo":"texto-longo"},{"rotulo":"Procedimentos propostos","tipo":"texto-longo"},{"rotulo":"Frequência e duração combinadas","tipo":"texto"}]},
{"tipo":"anamnese","nome":"Anamnese psicológica infantil","especialidades":["Psicologia"],"referencia":"Resolução CFP 01/2009 (registro documental), art. 2º. Atender criança ou adolescente exige autorização de responsável","campos":[{"rotulo":"Quem informa e parentesco","tipo":"texto"},{"rotulo":"Responsável que autorizou o atendimento","tipo":"texto"},{"rotulo":"Encaminhado por","tipo":"texto"},{"rotulo":"Demanda da família","tipo":"texto-longo"},{"rotulo":"Demanda segundo a criança","tipo":"texto-longo"},{"rotulo":"Gestação, parto e desenvolvimento","tipo":"texto-longo"},{"rotulo":"Família e quem mora na casa","tipo":"texto-longo"},{"rotulo":"Escola e aprendizagem","tipo":"texto-longo"},{"rotulo":"Amigos, brincadeiras e interesses","tipo":"texto-longo"},{"rotulo":"Sono, alimentação e rotina","tipo":"texto-longo"},{"rotulo":"Comportamento e emoções","tipo":"texto-longo"},{"rotulo":"Mudanças ou perdas recentes","tipo":"texto-longo"},{"rotulo":"Outros acompanhamentos","tipo":"texto-longo"},{"rotulo":"Objetivos do trabalho","tipo":"texto-longo"},{"rotulo":"Procedimentos propostos","tipo":"texto-longo"}]},
{"tipo":"atendimento","nome":"Sessão de psicologia","especialidades":["Psicologia"],"referencia":"Resolução CFP 01/2009 (registro documental), art. 2º. Registre de forma sucinta","campos":[{"rotulo":"Modalidade","tipo":"opcoes","opcoes":["Presencial","On-line"]},{"rotulo":"Número da sessão","tipo":"texto"},{"rotulo":"Evolução do trabalho","tipo":"texto-longo"},{"rotulo":"Procedimentos e técnicas utilizados","tipo":"texto-longo"},{"rotulo":"Risco identificado","tipo":"opcoes","opcoes":["Não","Sim, com conduta registrada"]},{"rotulo":"Encaminhamentos e combinados","tipo":"texto-longo"}]},
{"tipo":"atestado","nome":"Declaração psicológica","especialidades":["Psicologia"],"referencia":"Resolução CFP 06/2019, art. 9º. É proibido citar sintomas ou estados psicológicos","conteudo":"Declaro, para fins de ____________, que {paciente} está em acompanhamento psicológico nesta instituição desde ____/____/______, com sessões às ____________, das ____h____ às ____h____, com duração de ____ minutos."},
{"tipo":"atestado","nome":"Atestado psicológico","especialidades":["Psicologia"],"referencia":"Resolução CFP 06/2019, art. 10. Exige avaliação psicológica; texto corrido, sem parágrafos. O CFM entende que só médicos e dentistas atestam afastamento do trabalho; confirme se quem vai receber aceita.","conteudo":"Atesto, por solicitação de ____________ e para fins de ____________, que {paciente}, CPF {cpf}, após avaliação psicológica realizada em ____/____/______, apresenta ____________, motivo pelo qual ____________, pelo período de ____ dia(s), a partir de {data}. A validade do conteúdo deste atestado é de ____________. Documento sigiloso e extrajudicial, que não pode ser usado para fim diferente do indicado."},
{"tipo":"relatorio","nome":"Relatório psicológico","especialidades":["Psicologia"],"referencia":"Resolução CFP 06/2019, arts. 11, 17 e 18. Não serve para diagnóstico; exige entrevista devolutiva; rubrique as páginas","conteudo":"1. IDENTIFICAÇÃO\nPessoa atendida: {paciente}, nascimento {nascimento}\nSolicitante: ____________\nFinalidade: ____________\nAutoria: {profissional}, {registro}\n\n2. DESCRIÇÃO DA DEMANDA\n\n\n3. PROCEDIMENTO\nPessoas ouvidas: ____________\nNúmero de encontros e duração: ____________\nReferencial teórico e recursos utilizados: ____________\n\n4. ANÁLISE\n\n\n5. CONCLUSÃO\n\n\nValidade do conteúdo deste documento: ____________.\n\nDocumento sigiloso e extrajudicial. Não pode ser usado para fim diferente do indicado na identificação. O(a) profissional não se responsabiliza pelo uso dado a ele após a entrega em entrevista devolutiva."},
{"tipo":"relatorio","nome":"Relatório multiprofissional","especialidades":["Psicologia"],"referencia":"Resolução CFP 06/2019, art. 12. Cada profissional escreve sua análise e todos assinam","conteudo":"1. IDENTIFICAÇÃO\nPessoa atendida: {paciente}, nascimento {nascimento}\nSolicitante: ____________\nFinalidade: ____________\nAutoria (nome, profissão e registro):\n- {profissional}, {especialidade}, {registro}\n- ____________\n\n2. DESCRIÇÃO DA DEMANDA\n\n\n3. PROCEDIMENTO\nPsicologia: ____________\nOutras áreas: ____________\n\n4. ANÁLISE\n{profissional}, {especialidade}:\n\n____________ (nome e profissão):\n\n\n5. CONCLUSÃO\n\n\nValidade do conteúdo deste documento: ____________.\n\nDocumento sigiloso e extrajudicial. Não pode ser usado para fim diferente do indicado na identificação. O(a) profissional não se responsabiliza pelo uso dado a ele após a entrega em entrevista devolutiva."},
{"tipo":"laudo","nome":"Laudo psicológico","especialidades":["Psicologia"],"referencia":"Resolução CFP 06/2019, arts. 13, 17 e 18. Resulta de avaliação psicológica; exige referências e entrevista devolutiva; rubrique as páginas","conteudo":"1. IDENTIFICAÇÃO\nPessoa atendida: {paciente}, nascimento {nascimento}\nSolicitante: ____________\nFinalidade: ____________\nAutoria: {profissional}, {registro}\n\n2. DESCRIÇÃO DA DEMANDA\n\n\n3. PROCEDIMENTO\nPessoas ouvidas: ____________\nNúmero de encontros e duração: ____________\nMétodos, técnicas e testes utilizados: ____________\nReferencial teórico: ____________\n\n4. ANÁLISE\n\n\n5. CONCLUSÃO\nDiagnóstico ou hipótese diagnóstica: ____________\nPrognóstico e evolução: ____________\nEncaminhamentos e orientações: ____________\n\n6. REFERÊNCIAS\n\n\nValidade do conteúdo deste documento: ____________.\n\nDocumento sigiloso e extrajudicial. Não pode ser usado para fim diferente do indicado na identificação. O(a) profissional não se responsabiliza pelo uso dado a ele após a entrega em entrevista devolutiva."},
{"tipo":"parecer","nome":"Parecer psicológico","especialidades":["Psicologia"],"referencia":"Resolução CFP 06/2019, arts. 14 e 17. Responde a uma consulta; não resulta de avaliação ou atendimento","conteudo":"1. IDENTIFICAÇÃO\nPessoa ou instituição objeto do parecer: ____________\nSolicitante: ____________\nFinalidade: ____________\nAutoria: {profissional}, {registro}\nTitulação: ____________\n\n2. DESCRIÇÃO DA DEMANDA\n\n\n3. ANÁLISE\n\n\n4. CONCLUSÃO\n\n\n5. REFERÊNCIAS\n\n\nValidade do conteúdo deste documento: ____________.\n\nDocumento sigiloso e extrajudicial. Não pode ser usado para fim diferente do indicado na identificação."},
{"tipo":"consentimento","nome":"Contrato terapêutico e consentimento","especialidades":["Psicologia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nResponsável legal, se houver: {responsavel}\n\n1. Serviço e abordagem: ____________\n2. Frequência, duração e modalidade: ____________\n3. Valor e forma de pagamento: ____________\n4. Faltas e remarcações: ____________\n5. Sigilo: o que for tratado é sigiloso. O sigilo só pode ser quebrado nos casos previstos no Código de Ética, na medida do necessário.\n6. Registro: o atendimento é registrado em prontuário, ao qual o(a) paciente tem acesso.\n7. Encerramento: pode ser pedido por qualquer das partes, a qualquer momento.\n8. Contato em situação de crise: ____________\n\nLi, tirei minhas dúvidas e concordo com o atendimento.\n\n\n______________________________________\nPaciente ou responsável legal: {paciente}\nCPF: ____________"},
{"tipo":"consentimento","nome":"Autorização para atendimento de criança ou adolescente","especialidades":["Psicologia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Eu, {responsavel}, CPF ____________, responsável legal por {paciente}, nascimento {nascimento}, autorizo o atendimento psicológico por {profissional}, {registro}.\n\nEstou ciente de que receberei as informações essenciais para o bem-estar da criança ou do adolescente e de que o conteúdo das sessões é sigiloso.\n\n\n______________________________________\nResponsável legal"},
{"tipo":"anamnese","nome":"Avaliação fisioterapêutica","especialidades":["Fisioterapia"],"referencia":"Resolução COFFITO 414/2012 (prontuário), art. 1º","campos":[{"rotulo":"Profissão e atividade no trabalho","tipo":"texto"},{"rotulo":"Diagnóstico médico","tipo":"texto"},{"rotulo":"Tratamentos já realizados","tipo":"texto-longo"},{"rotulo":"Exames complementares","tipo":"texto-longo"},{"rotulo":"Local da dor","tipo":"texto"},{"rotulo":"Intensidade da dor (0 a 10)","tipo":"opcoes","opcoes":["0","1","2","3","4","5","6","7","8","9","10"]},{"rotulo":"O que piora e o que alivia","tipo":"texto-longo"},{"rotulo":"Inspeção e palpação","tipo":"texto-longo"},{"rotulo":"Amplitude de movimento","tipo":"texto-longo"},{"rotulo":"Força muscular","tipo":"texto-longo"},{"rotulo":"Postura e marcha","tipo":"texto-longo"},{"rotulo":"Testes especiais","tipo":"texto-longo"},{"rotulo":"Limitações no dia a dia","tipo":"texto-longo"},{"rotulo":"Diagnóstico fisioterapêutico","tipo":"texto-longo"},{"rotulo":"Prognóstico","tipo":"texto-longo"},{"rotulo":"Objetivos do tratamento","tipo":"texto-longo"},{"rotulo":"Recursos, métodos e técnicas propostos","tipo":"texto-longo"},{"rotulo":"Número provável de atendimentos","tipo":"texto"}]},
{"tipo":"anamnese","nome":"Avaliação fisioterapêutica neurológica","especialidades":["Fisioterapia"],"referencia":"Resolução COFFITO 414/2012 (prontuário), art. 1º","campos":[{"rotulo":"Diagnóstico médico","tipo":"texto"},{"rotulo":"Data do evento ou do início","tipo":"data"},{"rotulo":"Tratamentos já realizados e exames","tipo":"texto-longo"},{"rotulo":"Nível de consciência","tipo":"opcoes","opcoes":["Alerta","Sonolento","Confuso","Não responsivo"]},{"rotulo":"Comunicação e cognição","tipo":"texto-longo"},{"rotulo":"Tônus muscular","tipo":"texto-longo"},{"rotulo":"Força e movimentação voluntária","tipo":"texto-longo"},{"rotulo":"Sensibilidade e reflexos","tipo":"texto-longo"},{"rotulo":"Coordenação e equilíbrio","tipo":"texto-longo"},{"rotulo":"Transferências e marcha","tipo":"texto-longo"},{"rotulo":"Órteses e dispositivos de apoio","tipo":"texto"},{"rotulo":"Dependência nas atividades diárias","tipo":"opcoes","opcoes":["Independente","Parcial","Total"]},{"rotulo":"Diagnóstico fisioterapêutico","tipo":"texto-longo"},{"rotulo":"Prognóstico","tipo":"texto-longo"},{"rotulo":"Objetivos e plano terapêutico","tipo":"texto-longo"},{"rotulo":"Número provável de atendimentos","tipo":"texto"}]},
{"tipo":"anamnese","nome":"Avaliação fisioterapêutica respiratória","especialidades":["Fisioterapia"],"referencia":"Resolução COFFITO 414/2012 (prontuário), art. 1º","campos":[{"rotulo":"Diagnóstico médico","tipo":"texto"},{"rotulo":"Tratamentos já realizados e exames","tipo":"texto-longo"},{"rotulo":"Falta de ar","tipo":"opcoes","opcoes":["Não tem","Aos grandes esforços","Aos médios esforços","Aos pequenos esforços","Em repouso"]},{"rotulo":"Tosse e secreção","tipo":"texto-longo"},{"rotulo":"Tabagismo","tipo":"texto"},{"rotulo":"Frequência respiratória (irpm)","tipo":"numero"},{"rotulo":"Saturação (%)","tipo":"numero"},{"rotulo":"Frequência cardíaca (bpm)","tipo":"numero"},{"rotulo":"Padrão respiratório e expansão do tórax","tipo":"texto-longo"},{"rotulo":"Ausculta pulmonar","tipo":"texto-longo"},{"rotulo":"Tolerância ao esforço","tipo":"texto-longo"},{"rotulo":"Uso de oxigênio ou ventilação","tipo":"texto"},{"rotulo":"Diagnóstico fisioterapêutico","tipo":"texto-longo"},{"rotulo":"Prognóstico","tipo":"texto-longo"},{"rotulo":"Objetivos e plano terapêutico","tipo":"texto-longo"},{"rotulo":"Número provável de atendimentos","tipo":"texto"}]},
{"tipo":"atendimento","nome":"Sessão de fisioterapia","especialidades":["Fisioterapia"],"referencia":"Resolução COFFITO 414/2012 (prontuário), art. 1º, § 1º, VII","campos":[{"rotulo":"Número da sessão","tipo":"texto"},{"rotulo":"Dor antes (0 a 10)","tipo":"opcoes","opcoes":["0","1","2","3","4","5","6","7","8","9","10"]},{"rotulo":"Estado do paciente","tipo":"texto-longo"},{"rotulo":"Recursos e exercícios (séries, carga e tempo)","tipo":"texto-longo"},{"rotulo":"Dor depois (0 a 10)","tipo":"opcoes","opcoes":["0","1","2","3","4","5","6","7","8","9","10"]},{"rotulo":"Evolução","tipo":"texto-longo"},{"rotulo":"Intercorrências","tipo":"texto-longo"},{"rotulo":"Exercícios para casa","tipo":"texto-longo"}]},
{"tipo":"atestado","nome":"Atestado fisioterapêutico","especialidades":["Fisioterapia"],"referencia":"Resolução COFFITO 464/2016, arts. 1º e 2º. O CFM entende que só médicos e dentistas atestam afastamento do trabalho; confirme se quem vai receber aceita.","conteudo":"Atesto, a pedido da pessoa interessada e para fins de ____________, que {paciente}, CPF {cpf}, está em acompanhamento fisioterapêutico e apresenta ____________ (grau de capacidade ou incapacidade funcional), de caráter ____________ (transitório ou definitivo), com a seguinte repercussão nas suas atividades: ____________.\n\nRecomendação e período: ____________"},
{"tipo":"laudo","nome":"Laudo fisioterapêutico","especialidades":["Fisioterapia"],"referencia":"Resolução COFFITO 464/2016. A norma chama este documento de relatório técnico","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nFinalidade: ____________\nData da avaliação: ____/____/______\n\nHISTÓRIA CLÍNICA E DIAGNÓSTICO MÉDICO INFORMADO\n\n\nEXAME FÍSICO-FUNCIONAL E TESTES\n\n\nDIAGNÓSTICO FISIOTERAPÊUTICO\n\n\nCAPACIDADE FUNCIONAL (transitória ou definitiva)\n\n\nCONCLUSÃO E RECOMENDAÇÕES\n"},
{"tipo":"parecer","nome":"Parecer fisioterapêutico","especialidades":["Fisioterapia"],"referencia":"Resolução COFFITO 464/2016, art. 4º","conteudo":"Pessoa ou situação avaliada: {paciente}\nSolicitante: ____________\n\nQUESTÃO APRESENTADA\n\n\nDOCUMENTOS E ELEMENTOS ANALISADOS\n\n\nANÁLISE FUNDAMENTADA (capacidade funcional e efeitos nas atividades)\n\n\nCONCLUSÃO\n\n\nREFERÊNCIAS\n"},
{"tipo":"relatorio","nome":"Relatório fisioterapêutico","especialidades":["Fisioterapia"],"referencia":"Resolução COFFITO 464/2016, art. 3º, com os itens da Resolução COFFITO 414/2012 (prontuário)","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nPeríodo e número de atendimentos: ____________\n\nQUADRO INICIAL\n\n\nDIAGNÓSTICO FISIOTERAPÊUTICO\n\n\nTRATAMENTO REALIZADO\n\n\nEVOLUÇÃO FUNCIONAL\n\n\nPROGNÓSTICO E RECOMENDAÇÕES\n"},
{"tipo":"consentimento","nome":"Consentimento para tratamento fisioterapêutico","especialidades":["Fisioterapia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nResponsável legal, se houver: {responsavel}\n\nDeclaro que recebi de {profissional}, em linguagem que compreendi, as informações abaixo sobre o tratamento fisioterapêutico:\n\n1. Diagnóstico fisioterapêutico:\n\n2. Recursos e técnicas propostos:\n\n3. Objetivos e número provável de atendimentos:\n\n4. Benefícios esperados:\n\n5. Riscos e desconfortos possíveis:\n\n6. Alternativas e consequências de não tratar:\n\nPude fazer perguntas e minhas dúvidas foram respondidas. Sei que não há garantia de resultado e que posso retirar este consentimento a qualquer momento, sem prejuízo do meu atendimento.\n\nSendo assim, consinto livremente com a realização.\n\n\n______________________________________\nPaciente ou responsável legal: {paciente}\nCPF: ____________"},
{"tipo":"orientacao","nome":"Exercícios para casa","especialidades":["Fonoaudiologia","Fisioterapia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\n\n1. Exercício:\n   Repetições e frequência:\n\n2. Exercício:\n   Repetições e frequência:\n\n3. Exercício:\n   Repetições e frequência:\n\nInterrompa e avise se sentir dor ou desconforto."},
{"tipo":"orientacao","nome":"Postura e pausas no trabalho","especialidades":["Fisioterapia"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\n\n- Apoie os pés no chão e as costas no encosto.\n- Deixe a tela na altura dos olhos.\n- Levante e movimente-se a cada hora.\n- Ao pegar peso, dobre os joelhos e mantenha a carga perto do corpo.\n\nRecomendação para o seu caso: ____________"},
{"tipo":"anamnese","nome":"Anamnese nutricional","especialidades":["Nutrição"],"referencia":"Resolução CFN 594/2017 (prontuário), art. 4º","campos":[{"rotulo":"Objetivo","tipo":"texto"},{"rotulo":"Triagem de risco nutricional","tipo":"opcoes","opcoes":["Sem risco","Baixo","Médio","Alto"]},{"rotulo":"Peso atual (kg)","tipo":"numero"},{"rotulo":"Peso habitual (kg)","tipo":"numero"},{"rotulo":"Altura (m)","tipo":"numero"},{"rotulo":"IMC (kg/m²)","tipo":"numero"},{"rotulo":"Mudança recente de peso","tipo":"texto"},{"rotulo":"Circunferência da cintura (cm)","tipo":"numero"},{"rotulo":"Circunferência do quadril (cm)","tipo":"numero"},{"rotulo":"Pregas cutâneas ou bioimpedância","tipo":"texto-longo"},{"rotulo":"Exame físico nutricional","tipo":"texto-longo"},{"rotulo":"Exames de laboratório","tipo":"texto-longo"},{"rotulo":"Sintomas digestivos","tipo":"texto-longo"},{"rotulo":"Funcionamento do intestino","tipo":"texto"},{"rotulo":"Alergias, intolerâncias e restrições alimentares","tipo":"texto-longo"},{"rotulo":"Preferências e aversões","tipo":"texto-longo"},{"rotulo":"Recordatório de 24 horas","tipo":"texto-longo"},{"rotulo":"Quem compra e prepara a comida","tipo":"texto"},{"rotulo":"Água por dia","tipo":"texto"},{"rotulo":"Atividade física","tipo":"texto"},{"rotulo":"Suplementos em uso","tipo":"texto-longo"},{"rotulo":"Diagnóstico nutricional e protocolo de referência","tipo":"texto-longo"},{"rotulo":"Necessidade de energia (kcal por dia)","tipo":"texto"},{"rotulo":"Macronutrientes","tipo":"texto"},{"rotulo":"Conduta e metas","tipo":"texto-longo"}]},
{"tipo":"anamnese","nome":"Anamnese nutricional infantil","especialidades":["Nutrição"],"referencia":"Resolução CFN 594/2017 (prontuário), art. 4º","campos":[{"rotulo":"Quem informa e parentesco","tipo":"texto"},{"rotulo":"Peso ao nascer (kg)","tipo":"numero"},{"rotulo":"Idade gestacional","tipo":"texto"},{"rotulo":"Peso atual (kg)","tipo":"numero"},{"rotulo":"Altura (cm)","tipo":"numero"},{"rotulo":"Classificação nas curvas de crescimento","tipo":"texto"},{"rotulo":"Aleitamento e fórmula","tipo":"texto-longo"},{"rotulo":"Introdução alimentar","tipo":"texto-longo"},{"rotulo":"Alergias e intolerâncias","tipo":"texto-longo"},{"rotulo":"Seletividade e aversões","tipo":"texto-longo"},{"rotulo":"Rotina das refeições e telas","tipo":"texto-longo"},{"rotulo":"Alimentação na escola","tipo":"texto-longo"},{"rotulo":"Recordatório de 24 horas","tipo":"texto-longo"},{"rotulo":"Funcionamento do intestino","tipo":"texto"},{"rotulo":"Exames de laboratório","tipo":"texto-longo"},{"rotulo":"Suplementos em uso","tipo":"texto-longo"},{"rotulo":"Diagnóstico nutricional","tipo":"texto-longo"},{"rotulo":"Conduta e metas","tipo":"texto-longo"}]},
{"tipo":"atendimento","nome":"Consulta de nutrição","especialidades":["Nutrição"],"referencia":"Resolução CFN 594/2017 (prontuário), art. 5º","campos":[{"rotulo":"Peso (kg)","tipo":"numero"},{"rotulo":"IMC (kg/m²)","tipo":"numero"},{"rotulo":"Circunferência da cintura (cm)","tipo":"numero"},{"rotulo":"Outras medidas e exame físico nutricional","tipo":"texto-longo"},{"rotulo":"Exames de laboratório","tipo":"texto-longo"},{"rotulo":"Seguiu o plano","tipo":"opcoes","opcoes":["Totalmente","Em parte","Não seguiu"]},{"rotulo":"Aceitação e tolerância digestiva","tipo":"texto-longo"},{"rotulo":"Dificuldades","tipo":"texto-longo"},{"rotulo":"Diagnóstico nutricional","tipo":"texto-longo"},{"rotulo":"Mudanças na conduta","tipo":"texto-longo"},{"rotulo":"Suplementos prescritos (via, composição, posologia e justificativa)","tipo":"texto-longo"}]},
{"tipo":"receita","nome":"Prescrição de suplementos","especialidades":["Nutrição"],"referencia":"Resolução CFN 656/2020, art. 3º, alterada pela 731/2022. Registre também a justificativa no prontuário","conteudo":"Paciente: {paciente}\nCPF: {cpf}\n\nVia de administração: ____________\n\n1. Composição e dose: ____________\n   Quantidade: ____________\n   Posologia e duração: ____________\n\nOrientações:\n- Este suplemento complementa o plano alimentar e não substitui refeições.\n- Suspenda e avise em caso de reação: {telefone}."},
{"tipo":"laudo","nome":"Laudo de avaliação nutricional","especialidades":["Nutrição"],"referencia":"Estrutura usual, com os itens da Resolução CFN 594/2017 (prontuário)","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nData da avaliação: ____/____/______\n\nMOTIVO\n\n\nAVALIAÇÃO ANTROPOMÉTRICA (peso, altura, IMC e outras medidas)\n\n\nINDICADORES CLÍNICOS, LABORATORIAIS E DE CONSUMO\n\n\nDIAGNÓSTICO NUTRICIONAL E PROTOCOLO DE REFERÊNCIA\n\n\nCONCLUSÃO E RECOMENDAÇÕES\n"},
{"tipo":"parecer","nome":"Parecer nutricional","especialidades":["Nutrição"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nSolicitante: ____________\n\nQUESTÃO APRESENTADA\n\n\nANÁLISE\n\n\nCONCLUSÃO\n\n\nREFERÊNCIAS\n"},
{"tipo":"relatorio","nome":"Relatório nutricional","especialidades":["Nutrição"],"referencia":"Estrutura usual, com os itens da Resolução CFN 594/2017 (prontuário)","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nPeríodo do acompanhamento: ____________\n\nESTADO NUTRICIONAL INICIAL\n\n\nDIAGNÓSTICO NUTRICIONAL\n\n\nCONDUTA E PRESCRIÇÃO DIETÉTICA\n\n\nEVOLUÇÃO\n\n\nSITUAÇÃO ATUAL E RECOMENDAÇÕES\n"},
{"tipo":"relatorio","nome":"Orientação de alimentação especial para a escola","especialidades":["Nutrição"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Aluno(a): {paciente}\nNascimento: {nascimento} ({idade})\n\nCondição que exige cuidado: ____________\n\nAlimentos que NÃO pode consumir:\n\n\nSubstituições indicadas:\n\n\nCuidados no preparo (contato com outros alimentos):\n\n\nO que fazer em caso de reação: ____________\nContato da família: ____________"},
{"tipo":"consentimento","nome":"Consentimento para acompanhamento nutricional","especialidades":["Nutrição"],"referencia":"Prática de mercado; sem modelo oficial do conselho","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nResponsável legal, se houver: {responsavel}\n\nDeclaro que recebi de {profissional}, em linguagem que compreendi, as informações abaixo sobre o acompanhamento nutricional:\n\n1. Avaliação e medidas que serão feitas:\n\n2. Objetivos e tempo estimado:\n\n3. Benefícios esperados:\n\n4. Riscos e desconfortos possíveis:\n\n5. Alternativas:\n\n6. Compromissos do paciente e retornos:\n\nPude fazer perguntas e minhas dúvidas foram respondidas. Sei que não há garantia de resultado e que posso retirar este consentimento a qualquer momento, sem prejuízo do meu atendimento.\n\nSendo assim, consinto livremente com a realização.\n\n\n______________________________________\nPaciente ou responsável legal: {paciente}\nCPF: ____________"},
{"tipo":"orientacao","nome":"Plano alimentar","especialidades":["Nutrição"],"referencia":"Resolução CFN 594/2017 (prontuário), art. 4º, § 1º, VIII (prescrição dietética)","conteudo":"Paciente: {paciente}\nValor energético: ______ kcal. Proteínas ____ g, carboidratos ____ g, gorduras ____ g\nConsistência: ____________\n\nCafé da manhã (____h____):\n\nLanche da manhã (____h____):\n\nAlmoço (____h____):\n\nLanche da tarde (____h____):\n\nJantar (____h____):\n\nCeia (____h____):\n\nÁgua por dia:\n\nSubstituições:\n\nObservações:\n"},
{"tipo":"anamnese","nome":"Anamnese médica complementar","especialidades":["Medicina"],"referencia":"Resolução CFM 1.638/2002 (prontuário)","campos":[{"rotulo":"Revisão de sistemas","tipo":"texto-longo"},{"rotulo":"Vacinação","tipo":"texto-longo"},{"rotulo":"Exames recentes e resultados","tipo":"texto-longo"},{"rotulo":"Histórico ginecológico e obstétrico","tipo":"texto-longo"},{"rotulo":"Diagnóstico definitivo","tipo":"texto-longo"},{"rotulo":"Exames solicitados","tipo":"texto-longo"}]},
{"tipo":"anamnese","nome":"Anamnese pediátrica","especialidades":["Medicina"],"referencia":"Resolução CFM 1.638/2002 (prontuário)","campos":[{"rotulo":"Quem informa e parentesco","tipo":"texto"},{"rotulo":"Pré-natal, parto e período neonatal","tipo":"texto-longo"},{"rotulo":"Peso ao nascer (kg)","tipo":"numero"},{"rotulo":"Triagens neonatais","tipo":"texto-longo"},{"rotulo":"Aleitamento e alimentação","tipo":"texto-longo"},{"rotulo":"Desenvolvimento","tipo":"texto-longo"},{"rotulo":"Vacinação","tipo":"opcoes","opcoes":["Em dia","Atrasada","Sem caderneta"]},{"rotulo":"Vacinas em atraso","tipo":"texto-longo"},{"rotulo":"Sono, escola e telas","tipo":"texto-longo"},{"rotulo":"Internações e doenças da infância","tipo":"texto-longo"},{"rotulo":"Perímetro cefálico (cm)","tipo":"numero"},{"rotulo":"Classificação nas curvas de crescimento","tipo":"texto"}]},
{"tipo":"atendimento","nome":"Consulta médica","especialidades":["Medicina"],"referencia":"Resolução CFM 1.638/2002 (prontuário)","campos":[{"rotulo":"Exame físico","tipo":"texto-longo"},{"rotulo":"Pressão arterial","tipo":"texto"},{"rotulo":"Frequência cardíaca (bpm)","tipo":"numero"},{"rotulo":"Frequência respiratória (irpm)","tipo":"numero"},{"rotulo":"Temperatura (°C)","tipo":"numero"},{"rotulo":"Saturação (%)","tipo":"numero"},{"rotulo":"Peso (kg)","tipo":"numero"},{"rotulo":"Exames complementares e resultados","tipo":"texto-longo"},{"rotulo":"Hipóteses diagnósticas (CID)","tipo":"texto-longo"},{"rotulo":"Diagnóstico definitivo","tipo":"texto-longo"},{"rotulo":"Exames solicitados","tipo":"texto-longo"},{"rotulo":"Tratamento e procedimentos realizados","tipo":"texto-longo"},{"rotulo":"Retorno","tipo":"texto"}]},
{"tipo":"receita","nome":"Receita simples","especialidades":["Medicina"],"referencia":"Resolução CFM 2.381/2024, art. 2º","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nEndereço: {endereco}\n\nUso oral\n\n1. Medicamento, concentração e forma: ____________\n   Quantidade: ____________\n   Dose, intervalo e duração: ____________\n\nOrientações:\n"},
{"tipo":"atestado","nome":"Atestado de afastamento","especialidades":["Medicina"],"referencia":"Resolução CFM 2.381/2024, arts. 2º, 4º e 5º. Confira o documento com foto e informe o RQE, se houver","conteudo":"Atesto, para fins de ____________, que {paciente}, CPF {cpf}, foi atendido(a) em {data} e necessita de ____ (__________) dia(s) de dispensa de suas atividades, a partir de ____/____/______."},
{"tipo":"atestado","nome":"Atestado de afastamento com CID","especialidades":["Medicina"],"referencia":"Resolução CFM 2.381/2024, art. 5º, §§ 3º e 4º. A concordância fica no atestado e no prontuário","conteudo":"Atesto, para fins de ____________, que {paciente}, CPF {cpf}, foi atendido(a) em {data} e necessita de ____ (__________) dia(s) de dispensa de suas atividades, a partir de ____/____/______.\n\nDiagnóstico (CID): ____________\nSolicito e autorizo a inclusão do diagnóstico: ______________________________________ (paciente ou responsável)"},
{"tipo":"atestado","nome":"Atestado de aptidão física","especialidades":["Medicina"],"referencia":"Resolução CFM 2.381/2024, art. 4º, IV","conteudo":"Atesto que {paciente}, CPF {cpf}, foi avaliado(a) em {data} e, conforme anamnese e exame físico, está apto(a) para ____________, sem restrições ou com as seguintes: ____________.\n\nValidade: ____________"},
{"tipo":"atestado","nome":"Atestado de acompanhamento","especialidades":["Medicina"],"referencia":"Resolução CFM 2.381/2024, art. 4º, II","conteudo":"Atesto, para fins de ____________, que ____________________________________, CPF ____________, acompanhou {paciente} em atendimento em {data}, das ____h____ às ____h____. Período de acompanhamento necessário: ____ dia(s)."},
{"tipo":"relatorio","nome":"Relatório médico circunstanciado","especialidades":["Medicina"],"referencia":"Resolução CFM 2.381/2024, art. 4º, VII","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nInício do acompanhamento: ____/____/______\n\nRESUMO DO QUADRO E EVOLUÇÃO (remissão ou recidiva)\n\n\nTRATAMENTO REALIZADO OU INDICADO\n\n\nDIAGNÓSTICO (CID só com autorização expressa do paciente)\n\n\nPROGNÓSTICO\n\n\nAutorizo a inclusão do CID: ______________________________________"},
{"tipo":"laudo","nome":"Laudo de exame","especialidades":["Medicina"],"referencia":"Resolução CFM 2.381/2024, art. 4º, XI","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nExame: ____________\nData do exame: ____/____/______\nIndicação clínica: ____________\n\nTÉCNICA\n\n\nDESCRIÇÃO\n\n\nCONCLUSÃO\n"},
{"tipo":"parecer","nome":"Parecer técnico","especialidades":["Medicina"],"referencia":"Resolução CFM 2.381/2024, art. 4º, IX","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nSolicitante: ____________\n\nQUESTÃO APRESENTADA\n\n\nELEMENTOS ANALISADOS\n\n\nFUNDAMENTAÇÃO (literatura científica)\n\n\nCONCLUSÃO\n\n\nREFERÊNCIAS\n"},
{"tipo":"exames","nome":"Solicitação de exames médicos","especialidades":["Medicina"],"referencia":"Resolução CFM 2.381/2024, art. 4º, XII","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\n\nSolicito:\n1. ____________\n2. ____________\n3. ____________\n\nIndicação clínica:\n\nInformações relevantes (remédios em uso, alergias, preparo):\n"},
{"tipo":"consentimento","nome":"Consentimento para procedimento médico","especialidades":["Medicina"],"referencia":"Baseado na Recomendação CFM 1/2016. Faça um termo para cada procedimento","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nResponsável legal, se houver: {responsavel}\n\nDeclaro que recebi de {profissional}, em linguagem que compreendi, as informações abaixo sobre o procedimento ____________:\n\n1. Justificativa e objetivos:\n\n2. Descrição do procedimento:\n\n3. Benefícios esperados:\n\n4. Riscos, desconfortos e efeitos possíveis:\n\n5. Alternativas e consequências de não realizar:\n\n6. Cuidados antes e depois:\n\nPude fazer perguntas e minhas dúvidas foram respondidas. Sei que não há garantia de resultado e que posso retirar este consentimento a qualquer momento, sem prejuízo do meu atendimento.\n\nSendo assim, consinto livremente com a realização.\n\n\n______________________________________\nPaciente ou responsável legal: {paciente}\nCPF: ____________"},
{"tipo":"atendimento","nome":"Alta ou encerramento","especialidades":[],"referencia":"Exigido por CFFa 649/2022, CFP 01/2009 e CFN 594/2017","campos":[{"rotulo":"Motivo","tipo":"opcoes","opcoes":["Alta","Suspensão","Abandono","Transferência","Óbito","A pedido do paciente"]},{"rotulo":"Situação no início","tipo":"texto-longo"},{"rotulo":"Resultados alcançados","tipo":"texto-longo"},{"rotulo":"Situação atual","tipo":"texto-longo"},{"rotulo":"Orientações finais","tipo":"texto-longo"},{"rotulo":"Encaminhamentos","tipo":"texto-longo"}]},
{"tipo":"atendimento","nome":"Falta ou atraso","especialidades":[],"referencia":"Registro exigido pela Resolução CFFa 649/2022; boa prática nas demais áreas","campos":[{"rotulo":"Ocorrência","tipo":"opcoes","opcoes":["Falta avisada","Falta sem aviso","Atraso","Cancelado pela clínica"]},{"rotulo":"Motivo","tipo":"texto"},{"rotulo":"Contato feito","tipo":"texto"},{"rotulo":"Nova data combinada","tipo":"texto"}]},
{"tipo":"atestado","nome":"Declaração de comparecimento","especialidades":[],"referencia":"Escreva a finalidade. Não cite sintomas nem diagnóstico","conteudo":"Declaro, para fins de ____________, que {paciente}, CPF {cpf}, compareceu a atendimento em {data}, das ____h____ às ____h____."},
{"tipo":"atestado","nome":"Declaração de acompanhante","especialidades":[],"referencia":"Escreva a finalidade. Não cite sintomas nem diagnóstico","conteudo":"Declaro, para fins de ____________, que ____________________________________, CPF ____________, acompanhou {paciente} em atendimento em {data}, das ____h____ às ____h____."},
{"tipo":"relatorio","nome":"Encaminhamento","especialidades":[],"referencia":"Prática de mercado. Informe só o necessário","conteudo":"Encaminho {paciente}, {idade}, para avaliação de ____________.\n\nMotivo:\n\nResumo do caso:\n\nCondutas já realizadas:\n\nAgradeço a atenção e peço retorno com suas conclusões.\nContato: {telefone}"},
{"tipo":"consentimento","nome":"Autorização de uso de imagem","especialidades":[],"referencia":"Lei 13.709/2018 (LGPD). O paciente pode recusar sem prejuízo do atendimento","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nResponsável legal, se houver: {responsavel}\n\nAutorizo {empresa} a captar minha imagem (foto ou vídeo) para:\n[  ] registro no prontuário\n[  ] discussão com outros profissionais do caso\n[  ] ensino e eventos científicos, sem identificação\n[  ] divulgação em: ____________\n\nPrazo: ____________\n\nPosso retirar esta autorização a qualquer momento, pelo telefone {telefone}. A recusa não interfere no meu atendimento.\n\n\n______________________________________\nPaciente ou responsável legal: {paciente}\nCPF: ____________"},
{"tipo":"consentimento","nome":"Consentimento para atendimento on-line","especialidades":[],"referencia":"Prática de mercado. Confira as regras de atendimento a distância do seu conselho","conteudo":"Paciente: {paciente}\nCPF: {cpf}\nNascimento: {nascimento} ({idade})\nResponsável legal, se houver: {responsavel}\n\nConcordo em ser atendido(a) a distância por {profissional}, {registro}, e estou ciente de que:\n\n1. O atendimento on-line tem limites, e posso ser orientado(a) a comparecer pessoalmente.\n2. Devo estar em local reservado e com conexão adequada.\n3. O atendimento é sigiloso e registrado em prontuário.\n4. Nenhuma das partes pode gravar sem autorização da outra.\n5. Em urgência, devo procurar um serviço presencial ou ligar 192 (SAMU).\n6. Posso desistir do atendimento on-line a qualquer momento.\n\n\n______________________________________\nPaciente ou responsável legal: {paciente}\nCPF: ____________"}]}$modelos$::jsonb;
$$ language sql immutable set search_path = '';
revoke execute on function public.modelos_iniciais() from public, anon, authenticated;
create unique index if not exists especialidades_nome_unico on public.especialidades (clinica_id, lower(trim(nome)));

create unique index if not exists tipos_modelo_nome_unico on public.tipos_modelo (clinica_id, lower(trim(nome)));

create or replace function public.guard_tipos_modelo()
returns trigger as $$
begin
  if exists (select 1 from public.modelos_clinicos where tipo_id = old.id) then
    if tg_op = 'DELETE' then
      raise exception 'Este tipo tem modelos. Desative-o em vez de excluir.' using errcode = '23514';
    elsif new.uso is distinct from old.uso then
      raise exception 'Este tipo já tem modelos: não é possível mudar onde ele é usado. Crie outro tipo.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists guard_tipos_modelo on public.tipos_modelo;
create trigger guard_tipos_modelo before update or delete on public.tipos_modelo
  for each row execute function public.guard_tipos_modelo();

create or replace function public.conferir_especialidades()
returns trigger as $$
begin
  if exists (select 1 from unnest(new.especialidades) e where not exists (
      select 1 from public.especialidades x where x.id = e and x.clinica_id = new.clinica_id)) then
    raise exception 'Especialidade não encontrada.' using errcode = '23514';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists conferir_especialidades on public.modelos_clinicos;
create trigger conferir_especialidades before insert or update on public.modelos_clinicos
  for each row execute function public.conferir_especialidades();
drop trigger if exists conferir_especialidades on public.contratos_modelo;
create trigger conferir_especialidades before insert or update on public.contratos_modelo
  for each row execute function public.conferir_especialidades();
drop trigger if exists conferir_especialidades on public.users;
create trigger conferir_especialidades before insert or update of especialidades on public.users
  for each row execute function public.conferir_especialidades();

-- users.especialidade é o texto mostrado nas telas: acompanha as especialidades escolhidas.
create or replace function public.texto_especialidades()
returns trigger as $$
begin
  if cardinality(new.especialidades) > 0 then
    select string_agg(x.nome, ', ' order by e.n) into new.especialidade
      from unnest(new.especialidades) with ordinality e(id, n) join public.especialidades x on x.id = e.id;
  elsif tg_op = 'UPDATE' and cardinality(old.especialidades) > 0 and new.especialidade is not distinct from old.especialidade then
    new.especialidade := null;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists texto_especialidades on public.users;
create trigger texto_especialidades before insert or update on public.users
  for each row execute function public.texto_especialidades();

create or replace function public.especialidade_mudou()
returns trigger as $$
begin
  if tg_op = 'UPDATE' then
    if new.nome is distinct from old.nome then
      update public.users set updated_at = now() where clinica_id = new.clinica_id and new.id = any (especialidades);
    end if;
    return new;
  end if;
  if exists (select 1 from public.users where old.id = any (especialidades))
     or exists (select 1 from public.modelos_clinicos where old.id = any (especialidades))
     or exists (select 1 from public.contratos_modelo where old.id = any (especialidades)) then
    raise exception 'Esta especialidade está em uso por profissionais ou modelos. Desative-a em vez de excluir.' using errcode = '23514';
  end if;
  return old;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists especialidade_mudou on public.especialidades;
create trigger especialidade_mudou after update or delete on public.especialidades
  for each row execute function public.especialidade_mudou();

-- Quem emitiu, com que registro e por qual empresa vem do banco, não do navegador.
create or replace function public.guard_documentos_clinicos()
returns trigger as $$
declare
  u public.users;
  c public.clinicas;
  soltou boolean := false;
begin
  if auth.uid() is null then
    return new;
  end if;
  -- Conta de quem emitiu ou rascunho do atendimento excluídos: só o vínculo some; o nome fica em emissor.
  if tg_op = 'UPDATE' then
    if new.profissional_id is null and old.profissional_id is not null and not exists (select 1 from public.users where id = old.profissional_id) then
      old.profissional_id := null;
      soltou := true;
    end if;
    if new.evolucao_id is null and old.evolucao_id is not null and not exists (select 1 from public.evolucoes where id = old.evolucao_id) then
      old.evolucao_id := null;
      soltou := true;
    end if;
    if soltou and new is not distinct from old then
      return new;
    end if;
  end if;
  select * into u from public.users where id = auth.uid();
  if tg_op = 'INSERT' then
    if u.clinica_id is distinct from new.clinica_id then
      raise exception 'Documento clínico só pode ser emitido por quem é da empresa, não pelo suporte.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.tipos_modelo where clinica_id = new.clinica_id and nome = new.tipo and uso = 'documento' and ativo) then
      raise exception 'Escolha um tipo de documento em uso.' using errcode = '23514';
    end if;
    if new.evolucao_id is not null and not exists (select 1 from public.evolucoes
        where id = new.evolucao_id and paciente_id = new.paciente_id and clinica_id = new.clinica_id) then
      raise exception 'O atendimento não é deste paciente.' using errcode = '23514';
    end if;
    select * into c from public.clinicas where id = new.clinica_id;
    new.liberado_em := case when new.liberado_em is not null then now() end;
    new.paciente_cpf := (select cpf from public.pacientes where id = new.paciente_id and clinica_id = new.clinica_id);
    new.profissional_id := u.id;
    new.created_at := now();
    new.cancelado_em := null;
    new.cancelado_por := null;
    new.cancelado_motivo := null;
    new.assinado_caminho := null; new.assinado_em := null; new.assinado_por := null;
    select nome_completo, nullif(trim(nome_social), '') into new.paciente_nome, new.paciente_nome_social
      from public.pacientes where id = new.paciente_id and clinica_id = new.clinica_id;
    new.mostrar_nome_civil := new.mostrar_nome_civil or new.paciente_nome_social is null;
    new.emissor := jsonb_build_object('profissional', u.full_name, 'especialidade', u.especialidade, 'registro', coalesce(nullif(trim(u.registro_profissional), ''), nullif(trim(u.registro_conselho), '')),
      'empresa', coalesce(c.nome, c.razao_social), 'documento', c.documento, 'endereco', c.endereco, 'cidade', c.cidade, 'estado', c.estado, 'telefone', c.telefone);
    return new;
  end if;
  -- Mostrar ou deixar de mostrar no portal não muda o documento.
  if old.cancelado_em is null and (to_jsonb(new) - 'liberado_em') = (to_jsonb(old) - 'liberado_em') then
    new.liberado_em := case when new.liberado_em is not null then now() end;
    return new;
  end if;
  -- A via assinada entra uma vez só e não muda o texto emitido.
  if old.cancelado_em is null and old.assinado_caminho is null and new.assinado_caminho is not null
      and (to_jsonb(new) - array['assinado_caminho', 'assinado_em', 'assinado_por']) = (to_jsonb(old) - array['assinado_caminho', 'assinado_em', 'assinado_por']) then
    if new.assinado_caminho !~ ('^pacientes/' || old.paciente_id || '/prontuario/[0-9a-f-]{36}\.pdf$')
        or exists (select 1 from public.documentos_clinicos where assinado_caminho = new.assinado_caminho) then
      raise exception 'Envie o PDF assinado deste documento.' using errcode = '23514';
    end if;
    new.assinado_em := now();
    new.assinado_por := u.full_name;
    return new;
  end if;
  if old.cancelado_em is not null or (to_jsonb(new) - array['cancelado_em', 'cancelado_por', 'cancelado_motivo'])
      is distinct from (to_jsonb(old) - array['cancelado_em', 'cancelado_por', 'cancelado_motivo']) then
    raise exception 'Documento emitido não pode ser alterado. Cancele e emita outro.' using errcode = '23514';
  end if;
  perform public.exigir_motivo(new.cancelado_motivo);
  new.cancelado_em := now();
  new.cancelado_por := u.full_name;
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists guard_documentos_clinicos on public.documentos_clinicos;
create trigger guard_documentos_clinicos before insert or update on public.documentos_clinicos
  for each row execute function public.guard_documentos_clinicos();

-- Autor e data da marcação vêm do banco. Depois de gravada, só pode ser anulada, uma vez e com motivo.
create or replace function public.guard_odontograma_registros()
returns trigger as $$
declare
  u public.users;
begin
  if tg_op = 'INSERT' and new.evolucao_id is not null and not exists (select 1 from public.evolucoes
      where id = new.evolucao_id and paciente_id = new.paciente_id and clinica_id = new.clinica_id) then
    raise exception 'O atendimento não é deste paciente.' using errcode = '23514';
  end if;
  if auth.uid() is null then
    return new;
  end if;
  select * into u from public.users where id = auth.uid();
  if tg_op = 'INSERT' then
    new.profissional_id := case when u.clinica_id = new.clinica_id then u.id end;
    new.profissional_nome := u.full_name;
    new.created_at := clock_timestamp();
    new.anulado_em := null;
    new.anulado_por := null;
    new.anulado_motivo := null;
    return new;
  end if;
  -- Atendimento ou conta excluídos: só o vínculo some.
  if new.profissional_id is null and not exists (select 1 from public.users where id = old.profissional_id) then
    old.profissional_id := null;
  end if;
  if new.evolucao_id is null and not exists (select 1 from public.evolucoes where id = old.evolucao_id) then
    old.evolucao_id := null;
  end if;
  if new is not distinct from old then
    return new;
  end if;
  if old.anulado_em is not null or (to_jsonb(new) - array['anulado_em', 'anulado_por', 'anulado_motivo'])
      is distinct from (to_jsonb(old) - array['anulado_em', 'anulado_por', 'anulado_motivo']) then
    raise exception 'Registro do mapa dos dentes não pode ser alterado. Anule e registre de novo.' using errcode = '23514';
  end if;
  perform public.exigir_motivo(new.anulado_motivo);
  new.anulado_em := now();
  new.anulado_por := u.full_name;
  return new;
end;
$$ language plpgsql security definer set search_path = '';
drop trigger if exists guard_odontograma_registros on public.odontograma_registros;
create trigger guard_odontograma_registros before insert or update on public.odontograma_registros
  for each row execute function public.guard_odontograma_registros();

-- Acrescenta os tipos e modelos da biblioteca que a empresa não tem, pelo nome. Não altera os que ela já tem.
-- Modelo de especialidade desativada ou excluída não entra.
create or replace function public.incluir_modelos(p_clinica uuid)
returns integer as $$
declare
  incluidos integer;
begin
  insert into public.tipos_modelo (clinica_id, nome, uso, aviso)
    select p_clinica, t.nome, t.uso, t.aviso from jsonb_to_recordset(public.modelos_iniciais() -> 'tipos') t(nome text, uso text, aviso text)
    on conflict do nothing;
  insert into public.modelos_clinicos (clinica_id, tipo_id, nome, especialidades, referencia, campos, conteudo)
    select p_clinica, y.id, m.nome, e.ids, m.referencia, coalesce(m.campos, '[]'), m.conteudo
    from jsonb_to_recordset(public.modelos_iniciais() -> 'modelos') m(tipo text, nome text, especialidades jsonb, referencia text, campos jsonb, conteudo text)
    join jsonb_to_recordset(public.modelos_iniciais() -> 'tipos') t(codigo text, nome text, uso text) on t.codigo = m.tipo
    join public.tipos_modelo y on y.clinica_id = p_clinica and y.uso = t.uso and lower(trim(y.nome)) = lower(t.nome)
    cross join lateral (select coalesce(array_agg(x.id), '{}') ids from public.especialidades x
      where x.clinica_id = p_clinica and x.ativo and m.especialidades ? x.nome) e
    where (m.especialidades = '[]' or cardinality(e.ids) > 0)
      and not exists (select 1 from public.modelos_clinicos z where z.clinica_id = p_clinica and z.tipo_id = y.id and lower(trim(z.nome)) = lower(m.nome));
  get diagnostics incluidos = row_count;
  return incluidos;
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.incluir_modelos(uuid) from public, anon, authenticated;

create or replace function public.incluir_modelos_padrao()
returns integer as $$
begin
  if public.clinica_atual() is null or not public.current_user_has_any('especialidades.manage') then
    raise exception 'Você não pode alterar os modelos.' using errcode = '42501';
  end if;
  return public.incluir_modelos(public.clinica_atual());
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.incluir_modelos_padrao() from public, anon;
grant execute on function public.incluir_modelos_padrao() to authenticated;

create or replace function public.preparar_clinica(p_clinica uuid)
returns void as $$
begin
  insert into public.roles (clinica_id, code, name, description, is_system, permissions)
  select p_clinica, v.* from (values
  ('SUPER_ADMIN', 'Administrador', 'Acesso total irrestrito ao CliniCare OS.', true, '["*"]'::jsonb),
  ('DIRETORIA', 'Diretoria Clínica', 'Visão executiva, prontuários, contratos, financeiro e auditoria.', true, '["dashboard.view","agenda.view","agendamentos.view","atividades.view","pacientes.view","pacientes.view_all","prontuarios.view","contratos.view","pacotes.view","financeiro.view","profissionais.view","estoque.view","audit.view","empresas.view","chamados.abrir","financeiro.aprovar","controladoria.view","mail.use","social.view","social.post","painel.view"]'::jsonb),
  ('PROFISSIONAL', 'Profissional / Terapeuta', 'Agenda, prontuários, evoluções, anamnese e relatórios IA.', true, '["area.profissional.view","agenda.view","agenda.manage","agendamentos.view","agendamentos.manage","atividades.view","atividades.manage","pacientes.view","pacientes.manage","prontuarios.view","prontuarios.manage","prontuarios.compartilhar","relatorios.ai.generate","chamados.abrir","mail.use","social.view","social.post"]'::jsonb),
  ('SECRETARIA', 'Recepção / Secretária', 'Recepção, agenda, pacientes, contratos e pacotes.', true, '["dashboard.view","area.secretaria.view","agenda.view","agenda.manage","agendamentos.view","agendamentos.manage","pacientes.view","pacientes.view_all","pacientes.manage","contratos.view","contratos.manage","pacotes.view","profissionais.view","estoque.view","empresas.view","chamados.abrir","mail.use","social.view","social.post","painel.view","salas.manage"]'::jsonb),
  ('FINANCEIRO', 'Financeiro', 'Cobranças, recebimentos, notas fiscais e contratos.', true, '["dashboard.view","financeiro.view","financeiro.manage","notafiscal.manage","contratos.view","contratos.manage","contrato_modelos.manage","pacotes.view","pacotes.manage","pacientes.view","pacientes.view_all","empresas.view","empresas.manage","chamados.abrir","controladoria.view","controladoria.manage","mail.use","social.view","social.post"]'::jsonb),
  ('PACIENTE', 'Paciente', 'Acesso exclusivo ao Portal do Paciente.', true, '["area.paciente.view","portal.agendamentos.view","portal.prontuario.view","portal.pagamentos.view"]'::jsonb),
  ('PAINEL', 'Painel de Chamada', 'Para a TV da recepção: só abre o painel de chamada.', true, '["painel.view"]'::jsonb)) v
  on conflict (clinica_id, code) do nothing;

  -- Só na primeira vez: depois, o que a empresa mudou ou apagou fica como ela deixou.
  if not exists (select 1 from public.especialidades where clinica_id = p_clinica)
     and not exists (select 1 from public.modelos_clinicos where clinica_id = p_clinica) then
    insert into public.especialidades (clinica_id, nome, conselho, cor, odontograma)
      select p_clinica, e.nome, e.conselho, e.cor, coalesce(e.odontograma, false) from jsonb_to_recordset(public.modelos_iniciais() -> 'especialidades') e(nome text, conselho text, cor text, odontograma boolean);
    perform public.incluir_modelos(p_clinica);
    -- "Fonoaudióloga", "Dentista"... digitados à mão viram a especialidade; o que não for reconhecido fica como está.
    update public.users u set especialidades = array[x.id]
      from public.especialidades x
      join (values ('Fonoaudiologia', '^fono'), ('Odontologia', '^(odont|dentista|cirurgi[ãa]o?[- ]dentista)'), ('Psicologia', '^psic[oó]log'),
        ('Fisioterapia', '^fisio'), ('Nutrição', '^nutri'), ('Medicina', '^m[eé]dic')) r(nome, padrao) on r.nome = x.nome
      where x.clinica_id = p_clinica and u.clinica_id = p_clinica and u.especialidades = '{}' and trim(u.especialidade) ~* r.padrao;
  end if;

  insert into public.password_policies (clinica_id, min_length, require_uppercase, require_number, require_special, force_change_first_login, expiration_days, max_attempts)
  select p_clinica, 6, false, true, false, true, 90, 5
  where not exists (select 1 from public.password_policies where clinica_id = p_clinica);

  insert into public.centros_custo (clinica_id, codigo, nome)
  select p_clinica, v.* from (values ('100', 'Administração'), ('200', 'Atendimento clínico'), ('300', 'Recepção')) v
  where not exists (select 1 from public.centros_custo where clinica_id = p_clinica);

  insert into public.plano_contas (clinica_id, codigo, nome, classe)
  select p_clinica, v.* from (values
  ('3.01', 'Atendimentos particulares', 'RECEITA'), ('3.02', 'Convênios', 'RECEITA'), ('3.03', 'Outras receitas', 'RECEITA'),
  ('3.90', 'Impostos sobre serviços', 'DEDUCAO'),
  ('4.01', 'Repasse a profissionais', 'CUSTO'), ('4.02', 'Materiais e insumos', 'CUSTO'),
  ('5.01', 'Salários e encargos', 'DESPESA'), ('5.02', 'Aluguel e condomínio', 'DESPESA'),
  ('5.03', 'Água, energia e internet', 'DESPESA'), ('5.04', 'Sistemas e assinaturas', 'DESPESA'),
  ('5.05', 'Marketing', 'DESPESA'), ('5.06', 'Serviços de terceiros', 'DESPESA'),
  ('5.90', 'Depreciação', 'DEPRECIACAO'), ('6.01', 'Tarifas e juros', 'FINANCEIRO'),
  ('7.01', 'Imposto sobre o lucro', 'IMPOSTO'), ('9.01', 'Investimentos e empréstimos', 'FORA')) v
  where not exists (select 1 from public.plano_contas where clinica_id = p_clinica);
end;
$$ language plpgsql security definer set search_path = '';
select public.preparar_clinica(id) from public.clinicas;

-- Nova empresa cliente. Antes, crie a conta do administrador em Authentication > Users e rode
-- no SQL Editor: select public.criar_clinica('Nome da empresa', 'email-do-admin');
-- Depois cadastre a assinatura em Empresas Clientes: sem ela a empresa fica bloqueada.
create or replace function public.criar_clinica(p_nome text, p_email_admin text)
returns uuid as $$
declare
  nova uuid;
  conta public.users;
begin
  select * into conta from public.users where lower(email) = lower(trim(p_email_admin));
  if conta.id is null then
    raise exception 'Crie antes a conta % em Authentication > Users.', p_email_admin;
  end if;
  -- Com uma clínica só, a conta nova entra nela como paciente. Fora isso, já é de alguém.
  if conta.clinica_id is not null and (conta.role <> 'PACIENTE'
      or exists (select 1 from public.pacientes where usuario_id = conta.id or (lower(email) = lower(conta.email) and acesso_plataforma_ativo))) then
    raise exception 'A conta % já pertence a uma clínica.', p_email_admin;
  end if;
  insert into public.clinicas (nome) values (p_nome) returning id into nova;
  perform public.preparar_clinica(nova);
  update public.users set clinica_id = nova, role = 'SUPER_ADMIN',
    role_id = (select id from public.roles where clinica_id = nova and code = 'SUPER_ADMIN')
    where id = conta.id;
  return nova;
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.preparar_clinica(uuid), public.criar_clinica(text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Plataforma: o Super Admin cria empresas e entra em uma por vez para dar suporte
-- Cada entrada, saída e mudança de situação fica na auditoria da própria empresa.
-- -----------------------------------------------------------------------------
alter table public.suporte_acessos enable row level security;
drop policy if exists "suporte_acessos_ninguem" on public.suporte_acessos;
create policy "suporte_acessos_ninguem" on public.suporte_acessos for all to authenticated using (false) with check (false);

-- O Super Admin não é usuário da empresa que atende: o registro guarda o nome dele, não o vínculo.
create or replace function public.soltar_suporte()
returns trigger as $$
declare
  coluna text;
begin
  if auth.uid() is null or new.clinica_id is not distinct from (select clinica_id from public.users where id = auth.uid()) then
    return new;
  end if;
  foreach coluna in array tg_argv loop
    if to_jsonb(new) ->> coluna = auth.uid()::text then
      if tg_table_name = 'publicacao_curtidas' then
        raise exception 'Curtidas não estão disponíveis no suporte.' using errcode = '42501';
      end if;
      new := jsonb_populate_record(new, jsonb_build_object(coluna, null));
    end if;
  end loop;
  return new;
end;
$$ language plpgsql security definer set search_path = '';

-- O nome começa com "zz" para rodar depois dos triggers que carimbam o autor.
do $$
declare
  f record;
begin
  for f in select c.conrelid::regclass::text tabela, string_agg(quote_literal(a.attname), ', ') colunas
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
      where c.contype = 'f' and c.confrelid = 'public.users'::regclass and a.attname <> 'clinica_id'
        and (select relname::text from pg_class where oid = c.conrelid) in (select * from public.tabelas_da_clinica())
      group by c.conrelid loop
    execute format('drop trigger if exists zz_suporte on %s', f.tabela);
    execute format('create trigger zz_suporte before insert or update on %s for each row execute function public.soltar_suporte(%s)', f.tabela, f.colunas);
  end loop;
end $$;

create or replace function public.exigir_plataforma()
returns void as $$
begin
  if not public.plataforma_admin() then
    raise exception 'Só o Super Admin do CliniCare pode fazer isso.' using errcode = '42501';
  end if;
end;
$$ language plpgsql security definer stable set search_path = '';

create or replace function public.exigir_motivo(p_motivo text)
returns void as $$
begin
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'Informe o motivo.' using errcode = '23514';
  end if;
end;
$$ language plpgsql immutable set search_path = '';

-- Pega erro de digitação no ano (ex.: 2207), que geraria centenas de cobranças.
create or replace function public.exigir_prazo(p_fim date)
returns void as $$
begin
  if p_fim > public.hoje() + 3660 then
    raise exception 'A validade passa de 10 anos. Confira a data.' using errcode = '23514';
  end if;
end;
$$ language plpgsql stable set search_path = '';

create or replace function public.resumo_assinatura(p_clinica uuid)
returns jsonb as $$
  select jsonb_build_object('nome', c.nome, 'razao_social', c.razao_social, 'documento', c.documento, 'plano', a.plano, 'ciclo', a.ciclo,
    'valor', a.valor, 'inicio', a.inicio, 'fim', a.fim, 'limite_usuarios', a.limite_usuarios)
  from public.clinicas c left join public.assinaturas a on a.clinica_id = c.id where c.id = p_clinica;
$$ language sql security definer stable set search_path = '';

create or replace function public.registrar_evento(p_clinica uuid, p_tipo text, p_motivo text, p_antes jsonb, p_depois jsonb)
returns void as $$
  insert into public.assinatura_eventos (clinica_id, tipo, motivo, antes, depois, autor_nome, autor_email)
  select p_clinica, p_tipo, nullif(trim(p_motivo), ''), p_antes, p_depois, u.full_name, u.email from public.users u where u.id = auth.uid();
$$ language sql security definer set search_path = '';

-- O que o app precisa saber ao abrir: empresa em uso, se é Super Admin, se está em suporte e, sem
-- acesso, o motivo do bloqueio (para o paciente, só que está indisponível).
create or replace function public.contexto_da_sessao()
returns jsonb as $$
  select jsonb_build_object('id', c.id, 'nome', c.nome, 'plataforma', public.plataforma_admin(),
    'suporte', c.id is distinct from u.clinica_id,
    'bloqueio', case when atual.id is not null then null when upper(u.role) = 'PACIENTE' then 'indisponivel'
      when u.status <> 'ativo' then 'usuario'
      when c.status <> 'ativa' then 'suspensa'
      when exists (select 1 from public.assinaturas a where a.clinica_id = c.id) then 'vencida' else 'sem_assinatura' end,
    'expira_em', (select s.expira_em from public.suporte_acessos s where s.user_id = u.id and s.clinica_id = c.id))
  from public.users u cross join (select public.clinica_atual() id) atual
  join public.clinicas c on c.id = coalesce(atual.id, u.clinica_id)
  where u.id = auth.uid();
$$ language sql security definer stable set search_path = '';

-- Dados cadastrais que o administrador da empresa também altera, em Minha Empresa.
create or replace function public.cadastro_da_empresa(c public.clinicas)
returns jsonb as $$
  select jsonb_build_object('regime_tributario', c.regime_tributario, 'inscricao_estadual', c.inscricao_estadual, 'inscricao_municipal', c.inscricao_municipal,
    'responsavel_tecnico', c.responsavel_tecnico, 'registro_responsavel', c.registro_responsavel, 'email', c.email, 'telefone', c.telefone, 'site', c.site,
    'cep', c.cep, 'endereco', c.endereco, 'cidade', c.cidade, 'estado', c.estado);
$$ language sql immutable set search_path = '';
revoke execute on function public.cadastro_da_empresa(public.clinicas) from public, anon, authenticated;

drop function if exists public.listar_clinicas();
create function public.listar_clinicas()
returns table (id uuid, nome text, documento text, status text, administradora boolean, created_at timestamptz, usuarios int, administradores text,
  razao_social text, plano text, ciclo text, valor numeric, inicio date, fim date, limite_usuarios int, cancelada_em date,
  em_atraso numeric, recebido_no_mes numeric, cadastro jsonb) as $$
begin
  perform public.exigir_plataforma();
  return query select c.id, c.nome, c.documento, c.status, c.administradora, c.created_at, public.equipe_ativa(c.id),
      (select string_agg(u.email, ', ' order by u.email) from public.users u
        where u.clinica_id = c.id and u.status = 'ativo' and public.role_is_admin(u.role_id, u.role)),
      c.razao_social, a.plano, a.ciclo, a.valor, a.inicio, a.fim, a.limite_usuarios, a.cancelada_em,
      (select coalesce(sum(b.valor), 0) from public.assinatura_cobrancas b
        where b.clinica_id = c.id and b.pago_em is null and not b.isenta and b.vencimento < public.hoje()),
      (select coalesce(sum(b.valor), 0) from public.assinatura_cobrancas b
        where b.clinica_id = c.id and date_trunc('month', b.pago_em) = date_trunc('month', public.hoje())),
      public.cadastro_da_empresa(c)
    from public.clinicas c left join public.assinaturas a on a.clinica_id = c.id order by c.administradora desc, c.nome;
end;
$$ language plpgsql security definer stable set search_path = '';

create or replace function public.suporte_sair()
returns void as $$
declare
  saiu uuid;
begin
  delete from public.suporte_acessos where user_id = auth.uid() returning clinica_id into saiu;
  if saiu is not null then
    insert into public.audit_logs (clinica_id, action, entity, details) values (saiu, 'SUPORTE_SAIDA', 'suporte', 'O suporte do CliniCare saiu da empresa.');
  end if;
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.suporte_entrar(p_clinica uuid)
returns void as $$
begin
  perform public.exigir_plataforma();
  if not exists (select 1 from public.clinicas where id = p_clinica and not administradora) then
    raise exception 'Empresa não encontrada.' using errcode = '23514';
  end if;
  perform public.suporte_sair();
  insert into public.suporte_acessos values (auth.uid(), p_clinica, now() + interval '8 hours');
  insert into public.audit_logs (clinica_id, action, entity, details) values (p_clinica, 'SUPORTE_ENTRADA', 'suporte', 'O suporte do CliniCare entrou na empresa.');
end;
$$ language plpgsql security definer set search_path = '';

drop function if exists public.clinica_situacao(uuid, text);
create or replace function public.clinica_situacao(p_clinica uuid, p_status text, p_motivo text)
returns void as $$
declare
  era text;
begin
  perform public.exigir_plataforma();
  perform public.exigir_motivo(p_motivo);
  select status into era from public.clinicas where id = p_clinica for update;
  perform set_config('clinicare.situacao', p_clinica::text, true);
  update public.clinicas set status = p_status where id = p_clinica and not administradora;
  if not found then
    raise exception 'Empresa não encontrada.' using errcode = '23514';
  end if;
  perform set_config('clinicare.situacao', '', true);
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details) values (p_clinica, 'EMPRESA_SITUACAO', 'Clinica', p_clinica::text, 'Situação da empresa: ' || p_status);
  perform public.registrar_evento(p_clinica, case p_status when 'suspensa' then 'suspensao' when 'arquivada' then 'arquivamento'
    else case era when 'arquivada' then 'restauracao' else 'reativacao' end end, p_motivo, null, null);
end;
$$ language plpgsql security definer set search_path = '';

-- Cobranças futuras em aberto acompanham o contrato: são refeitas a cada mudança. As vencidas, pagas
-- e isentas ficam. Contrato que começa ou volta no meio de um ciclo já cobra o ciclo atual.
create or replace function public.gerar_cobrancas(p_clinica uuid, p_fim_anterior date)
returns void as $$
declare
  a public.assinaturas;
  meses int;
  desde date;
begin
  select * into a from public.assinaturas where clinica_id = p_clinica;
  meses := case a.ciclo when 'anual' then 12 when 'semestral' then 6 when 'trimestral' then 3 else 1 end;
  desde := greatest(least(public.hoje(), p_fim_anterior + 1), (public.hoje() - make_interval(months => meses))::date + 1, a.inicio);
  if p_fim_anterior is null then
    desde := greatest((public.hoje() - make_interval(months => meses))::date + 1, a.inicio);
  end if;
  delete from public.assinatura_cobrancas where clinica_id = p_clinica and pago_em is null and not isenta and vencimento > public.hoje();
  if coalesce(a.valor, 0) = 0 then
    return;
  end if;
  insert into public.assinatura_cobrancas (clinica_id, vencimento, valor)
    select p_clinica, d.dia, a.valor
    from (select (a.inicio + make_interval(months => n * meses))::date dia from generate_series(0, 600) n) d
    where d.dia between desde and a.fim
    on conflict (clinica_id, vencimento) do nothing;
end;
$$ language plpgsql security definer set search_path = '';

-- Altera uma empresa: identificação fiscal e assinatura. Com p_clinica nulo cria, mas só por
-- dentro de criar_empresa_completa: empresa sem administrador não existe.
create or replace function public.empresa_salvar(p_clinica uuid, p_dados jsonb)
returns uuid as $$
declare
  alvo uuid := p_clinica;
  a public.assinaturas := jsonb_populate_record(null::public.assinaturas, p_dados);
  era public.assinaturas;
  antes jsonb;
  depois jsonb;
  cadastro_antes jsonb;
  cadastro_depois jsonb;
  v_nome text := trim(p_dados ->> 'nome');
  v_razao text := nullif(trim(p_dados ->> 'razao_social'), '');
  v_documento text := nullif(trim(p_dados ->> 'documento'), '');
begin
  perform public.exigir_plataforma();
  if v_razao is null or v_documento is null then
    raise exception 'Informe a razão social e o CNPJ ou CPF.' using errcode = '23514';
  end if;
  if a.plano is null or a.inicio is null or a.fim is null then
    raise exception 'Informe o plano e o período de validade da assinatura.' using errcode = '23514';
  end if;
  perform public.exigir_prazo(a.fim);
  a.ciclo := coalesce(a.ciclo, 'mensal');
  select * into era from public.assinaturas where clinica_id = alvo for update;
  antes := public.resumo_assinatura(alvo);
  select public.cadastro_da_empresa(c) into cadastro_antes from public.clinicas c where c.id = alvo;
  begin
    if alvo is null then
      if current_setting('clinicare.empresa_nova', true) is distinct from 'sim' then
        raise exception 'A empresa nova é criada junto com o administrador. Recarregue a página e tente de novo.' using errcode = '23514';
      end if;
      insert into public.clinicas (nome, razao_social, documento) values (v_nome, v_razao, v_documento) returning id into alvo;
      perform public.preparar_clinica(alvo);
    else
      update public.clinicas set nome = v_nome, razao_social = v_razao, documento = v_documento where id = alvo and not administradora;
      if not found then
        raise exception 'Empresa não encontrada.' using errcode = '23514';
      end if;
    end if;
  exception when unique_violation then
    raise exception 'Já existe uma empresa com este CNPJ ou CPF. Confira também as arquivadas.' using errcode = '23514';
  end;
  insert into public.assinaturas (clinica_id, plano, ciclo, valor, inicio, fim, limite_usuarios)
    values (alvo, a.plano, a.ciclo, a.valor, a.inicio, a.fim, a.limite_usuarios)
    on conflict (clinica_id) do update set plano = excluded.plano, ciclo = excluded.ciclo, valor = excluded.valor,
      inicio = excluded.inicio, fim = excluded.fim, limite_usuarios = excluded.limite_usuarios, updated_at = now();
  -- Dados cadastrais: só os campos enviados mudam. Não são do contrato, por isso não pedem motivo.
  cadastro_depois := cadastro_antes || (select coalesce(jsonb_object_agg(d.key, nullif(trim(d.value), '')), '{}')
    from jsonb_each_text(p_dados) d where cadastro_antes ? d.key);
  if cadastro_depois is distinct from cadastro_antes then
    update public.clinicas c set (regime_tributario, inscricao_estadual, inscricao_municipal, responsavel_tecnico, registro_responsavel, email, telefone, site, cep, endereco, cidade, estado)
      = (select n.regime_tributario, n.inscricao_estadual, n.inscricao_municipal, n.responsavel_tecnico, n.registro_responsavel, n.email, n.telefone, n.site, n.cep, n.endereco, n.cidade, n.estado
        from jsonb_populate_record(null::public.clinicas, cadastro_depois) n) where c.id = alvo;
    insert into public.audit_logs (clinica_id, action, entity, entity_id, details, before, after)
      values (alvo, 'UPDATE', 'Clinica', alvo::text, 'Dados cadastrais alterados pelo CliniCare.', cadastro_antes, cadastro_depois);
  end if;
  depois := public.resumo_assinatura(alvo);
  if antes is not distinct from depois then
    return alvo;
  end if;
  if era.id is not null then
    perform public.exigir_motivo(p_dados ->> 'motivo');
  end if;
  if era.id is null or (era.ciclo, era.valor, era.inicio, era.fim) is distinct from (a.ciclo, a.valor, a.inicio, a.fim) then
    perform public.gerar_cobrancas(alvo, era.fim);
  end if;
  perform public.registrar_evento(alvo, case when era.id is null then 'contratacao' else 'alteracao' end, p_dados ->> 'motivo', antes, depois);
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details, after)
    values (alvo, case when p_clinica is null then 'CREATE' else 'UPDATE' end, 'Clinica', alvo::text, 'Cadastro e assinatura gravados pelo CliniCare.', depois);
  return alvo;
end;
$$ language plpgsql security definer set search_path = '';

-- Exclui de vez uma empresa cadastrada por engano ou para teste, com os logins dela. Só passa quem
-- não tem nada além de cadastros básicos: tabela fora das listas com qualquer registro impede.
create or replace function public.empresa_excluir(p_clinica uuid, p_nome text, p_motivo text)
returns void as $$
declare
  c public.clinicas;
  t text;
  tem boolean;
  usadas text[] := '{}';
  resumo jsonb := public.resumo_assinatura(p_clinica);
  logins text;
  apagar constant text[] := array['assinatura_cobrancas', 'assinatura_eventos', 'assinaturas', 'audit_logs', 'centros_custo', 'convites',
    'plano_contas', 'password_policies', 'profissionais', 'contratos_modelo', 'pacotes_servico', 'modelos_clinicos', 'tipos_modelo', 'salas', 'horarios_atendimento', 'agenda_bloqueios'];
begin
  perform public.exigir_plataforma();
  perform public.exigir_motivo(p_motivo);
  select * into c from public.clinicas where id = p_clinica and not administradora for update;
  if c.id is null then
    raise exception 'Empresa não encontrada.' using errcode = '23514';
  end if;
  if trim(coalesce(p_nome, '')) <> trim(c.nome) then
    raise exception 'O nome digitado não é igual ao da empresa.' using errcode = '23514';
  end if;
  for t in select x from public.tabelas_da_clinica() x where x <> all (apagar || array['users', 'roles', 'especialidades']) order by 1 loop
    execute format('select exists (select 1 from public.%I where clinica_id = $1)', t) into tem using c.id;
    if tem then
      usadas := usadas || replace(t, '_', ' ');
    end if;
  end loop;
  if exists (select 1 from public.assinatura_cobrancas where clinica_id = c.id and pago_em is not null) then
    usadas := usadas || 'pagamentos da assinatura'::text;
  end if;
  if cardinality(usadas) > 0 then
    raise exception 'Esta empresa já foi usada (%) e não pode ser excluída. Use Arquivar.', array_to_string(usadas, ', ') using errcode = '23514';
  end if;
  select string_agg(email, ', ' order by email) into logins from public.users where clinica_id = c.id;
  foreach t in array apagar loop
    execute format('delete from public.%I where clinica_id = $1', t) using c.id;
  end loop;
  delete from auth.users where id in (select id from public.users where clinica_id = c.id);
  delete from public.roles where clinica_id = c.id;
  delete from public.especialidades where clinica_id = c.id;
  delete from public.clinicas where id = c.id;
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details, before)
    select id, 'EMPRESA_EXCLUIDA', 'Clinica', c.id::text, 'Excluiu a empresa ' || c.nome || '. Motivo: ' || trim(p_motivo), resumo || jsonb_build_object('logins', logins)
    from public.clinicas where administradora;
end;
$$ language plpgsql security definer set search_path = '';
revoke execute on function public.empresa_excluir(uuid, text, text) from public, anon;
grant execute on function public.empresa_excluir(uuid, text, text) to authenticated;

-- Empresa e assinatura, em nome do Super Admin da sessão.
create or replace function public.criar_empresa_completa(p_dados jsonb)
returns uuid as $$
declare
  nova uuid;
begin
  perform set_config('clinicare.empresa_nova', 'sim', true);
  nova := public.empresa_salvar(null, p_dados);
  perform set_config('clinicare.empresa_nova', '', true);
  return nova;
end;
$$ language plpgsql security definer set search_path = '';

-- Empresa nova, passo 1: confere tudo e guarda o pedido; nada é criado. O passo 2 é o cadastro da
-- conta do administrador com o código devolvido aqui, que cria a empresa na mesma transação.
create or replace function public.empresa_preparar(p_dados jsonb, p_admin_nome text, p_admin_email text)
returns uuid as $$
declare
  v_email text := lower(trim(p_admin_email));
  v_nome text := trim(p_admin_nome);
  pedido uuid;
begin
  perform public.exigir_plataforma();
  if coalesce(v_nome, '') = '' or coalesce(v_email, '') = '' then
    raise exception 'Informe o nome e o e-mail do administrador.' using errcode = '23514';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) or exists (select 1 from public.users where lower(email) = v_email) then
    raise exception 'O e-mail % já tem conta no CliniCare. Cada conta pertence a uma só empresa: use outro e-mail para o administrador.', v_email using errcode = '23514';
  end if;
  -- Ensaio: cria e desfaz, para mostrar agora qualquer erro dos dados.
  begin
    perform public.criar_empresa_completa(p_dados);
    raise exception 'ensaio' using errcode = 'CC001';
  exception when sqlstate 'CC001' then
    null;
  end;
  delete from public.empresas_pendentes where email = v_email or created_at < now() - interval '1 hour';
  insert into public.empresas_pendentes (email, admin_nome, dados, criado_por)
    values (v_email, v_nome, p_dados, auth.uid()) returning id into pedido;
  return pedido;
end;
$$ language plpgsql security definer set search_path = '';

-- Passo 2, chamado por handle_new_user. Aqui não há sessão: o Super Admin que fez o pedido é
-- assumido (e conferido de novo) enquanto a empresa é criada, para constar como autor.
create or replace function public.empresa_concluir(p_pedido text, p_usuario uuid, p_email text)
returns void as $$
declare
  pedido public.empresas_pendentes;
  nova uuid;
begin
  delete from public.empresas_pendentes
    where id::text = p_pedido and email = lower(p_email) and created_at > now() - interval '1 hour' returning * into pedido;
  if pedido.id is null then
    raise exception 'Pedido de empresa nova inválido ou vencido.' using errcode = '23514';
  end if;
  perform set_config('request.jwt.claim.sub', pedido.criado_por::text, true);
  nova := public.criar_empresa_completa(pedido.dados);
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
    values (nova, 'USER_CREATE', 'User', p_usuario::text, 'Criou o administrador ' || pedido.email || '.');
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.users (clinica_id, id, email, full_name, role, role_id, status, must_change_password)
    values (nova, p_usuario, p_email, pedido.admin_nome, 'SUPER_ADMIN',
      (select id from public.roles where clinica_id = nova and code = 'SUPER_ADMIN'), 'ativo', true);
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.assinatura_renovar(p_clinica uuid, p_fim date, p_valor numeric, p_motivo text)
returns void as $$
declare
  era public.assinaturas;
  antes jsonb := public.resumo_assinatura(p_clinica);
begin
  perform public.exigir_plataforma();
  perform public.exigir_prazo(p_fim);
  select * into era from public.assinaturas where clinica_id = p_clinica for update;
  if era.id is null then
    raise exception 'Cadastre a assinatura antes de renovar.' using errcode = '23514';
  end if;
  if p_fim is null or p_fim <= era.fim or p_fim < public.hoje() then
    raise exception 'A nova validade precisa ser depois da atual e de hoje.' using errcode = '23514';
  end if;
  update public.assinaturas set fim = p_fim, valor = p_valor, cancelada_em = null, updated_at = now() where id = era.id;
  perform public.gerar_cobrancas(p_clinica, era.fim);
  perform public.registrar_evento(p_clinica, 'renovacao', p_motivo, antes, public.resumo_assinatura(p_clinica));
  insert into public.audit_logs (clinica_id, action, entity, entity_id, details)
    values (p_clinica, 'ASSINATURA_RENOVADA', 'Assinatura', era.id::text, 'Assinatura renovada até ' || to_char(p_fim, 'DD/MM/YYYY') || '.');
end;
$$ language plpgsql security definer set search_path = '';

-- Não renovar: a empresa usa até o fim da validade. Renovar depois desfaz o cancelamento.
create or replace function public.assinatura_cancelar(p_clinica uuid, p_motivo text)
returns void as $$
begin
  perform public.exigir_plataforma();
  perform public.exigir_motivo(p_motivo);
  update public.assinaturas set cancelada_em = public.hoje(), updated_at = now() where clinica_id = p_clinica and cancelada_em is null;
  if not found then
    raise exception 'Não há assinatura para cancelar.' using errcode = '23514';
  end if;
  perform public.registrar_evento(p_clinica, 'cancelamento', p_motivo, null, null);
  insert into public.audit_logs (clinica_id, action, entity, details) values (p_clinica, 'ASSINATURA_CANCELADA', 'Assinatura', 'A assinatura não será renovada.');
end;
$$ language plpgsql security definer set search_path = '';

-- Visão geral de todas as empresas: previsto e recebido por mês, atrasos e últimas movimentações.
create or replace function public.assinaturas_painel()
returns jsonb as $$
begin
  perform public.exigir_plataforma();
  return jsonb_build_object(
    'meses', (select jsonb_agg(jsonb_build_object('mes', m.mes,
        'previsto', (select coalesce(sum(b.valor), 0) from public.assinatura_cobrancas b join public.clinicas c on c.id = b.clinica_id
          where not b.isenta and (c.status <> 'arquivada' or b.pago_em is not null) and date_trunc('month', b.vencimento)::date = m.mes),
        'recebido', (select coalesce(sum(b.valor), 0) from public.assinatura_cobrancas b where date_trunc('month', b.pago_em)::date = m.mes)) order by m.mes)
      from (select (date_trunc('month', public.hoje()) + make_interval(months => n))::date mes from generate_series(-5, 6) n) m),
    'atrasadas', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'clinica_id', c.id, 'empresa', c.nome, 'vencimento', b.vencimento, 'valor', b.valor) order by b.vencimento), '[]')
      from public.assinatura_cobrancas b join public.clinicas c on c.id = b.clinica_id
      where b.pago_em is null and not b.isenta and b.vencimento < public.hoje() and c.status <> 'arquivada'),
    'eventos', (select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc), '[]')
      from (select x.*, c.nome empresa from public.assinatura_eventos x join public.clinicas c on c.id = x.clinica_id order by x.created_at desc limit 15) e));
end;
$$ language plpgsql security definer stable set search_path = '';

-- p_acao: 'pagar', 'isentar' ou 'reabrir' (desfaz as outras duas).
create or replace function public.cobranca_registrar(p_cobranca uuid, p_acao text, p_dados jsonb)
returns void as $$
declare
  c public.assinatura_cobrancas;
  pago date := nullif(p_dados ->> 'pago_em', '')::date;
begin
  perform public.exigir_plataforma();
  select * into c from public.assinatura_cobrancas where id = p_cobranca for update;
  if c.id is null or p_acao not in ('pagar', 'isentar', 'reabrir') or (p_acao = 'reabrir') = (c.pago_em is null and not c.isenta) then
    raise exception 'Esta cobrança já mudou. Atualize a página.' using errcode = '23514';
  end if;
  if p_acao = 'pagar' and (pago is null or pago > public.hoje()) then
    raise exception 'Informe a data do pagamento, até hoje.' using errcode = '23514';
  end if;
  if p_acao <> 'pagar' then
    perform public.exigir_motivo(p_dados ->> 'motivo');
  end if;
  update public.assinatura_cobrancas set pago_em = case when p_acao = 'pagar' then pago end,
    forma = case when p_acao = 'pagar' then p_dados ->> 'forma' end, isenta = (p_acao = 'isentar') where id = c.id;
  perform public.registrar_evento(c.clinica_id, 'cobranca_' || p_acao, p_dados ->> 'motivo', null,
    jsonb_build_object('vencimento', c.vencimento, 'valor', c.valor, 'pago_em', case when p_acao = 'pagar' then pago end, 'forma', case when p_acao = 'pagar' then p_dados ->> 'forma' end));
end;
$$ language plpgsql security definer set search_path = '';

create or replace function public.assinatura_detalhe(p_clinica uuid)
returns jsonb as $$
begin
  perform public.exigir_plataforma();
  return jsonb_build_object(
    'cobrancas', (select coalesce(jsonb_agg(to_jsonb(c) order by c.vencimento desc), '[]') from public.assinatura_cobrancas c where c.clinica_id = p_clinica),
    'eventos', (select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc), '[]') from public.assinatura_eventos e where e.clinica_id = p_clinica));
end;
$$ language plpgsql security definer stable set search_path = '';

-- Uma única vez, no SQL Editor, com a conta do Super Admin já criada em Authentication > Users:
--   select public.criar_administradora('Nome', 'email-do-super-admin');
create or replace function public.criar_administradora(p_nome text, p_email_admin text)
returns uuid as $$
declare
  nova uuid := public.criar_clinica(p_nome, p_email_admin);
begin
  update public.clinicas set administradora = true where id = nova;
  return nova;
end;
$$ language plpgsql security definer set search_path = '';

revoke execute on function public.exigir_motivo(text), public.exigir_prazo(date), public.resumo_assinatura(uuid), public.gerar_cobrancas(uuid, date),
  public.registrar_evento(uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.criar_empresa_completa(jsonb), public.empresa_concluir(text, uuid, text) from public, anon, authenticated;
revoke execute on function public.empresa_preparar(jsonb, text, text) from public, anon;
grant execute on function public.empresa_preparar(jsonb, text, text) to authenticated;
revoke execute on function public.exigir_plataforma(), public.criar_administradora(text, text) from public, anon, authenticated;
revoke execute on function public.contexto_da_sessao(), public.listar_clinicas(), public.suporte_sair(), public.suporte_entrar(uuid),
  public.clinica_situacao(uuid, text, text), public.empresa_salvar(uuid, jsonb), public.assinatura_renovar(uuid, date, numeric, text),
  public.assinatura_cancelar(uuid, text), public.cobranca_registrar(uuid, text, jsonb), public.assinatura_detalhe(uuid), public.assinaturas_painel() from public, anon;
grant execute on function public.contexto_da_sessao(), public.listar_clinicas(), public.suporte_sair(), public.suporte_entrar(uuid),
  public.clinica_situacao(uuid, text, text), public.empresa_salvar(uuid, jsonb), public.assinatura_renovar(uuid, date, numeric, text),
  public.assinatura_cancelar(uuid, text), public.cobranca_registrar(uuid, text, jsonb), public.assinatura_detalhe(uuid), public.assinaturas_painel() to authenticated;

drop trigger if exists vincular_portal on public.pacientes;
create trigger vincular_portal after insert or update of email, acesso_plataforma_ativo on public.pacientes
  for each row execute function public.vincular_portal();

-- Faz a API do Supabase enxergar as colunas novas imediatamente.
notify pgrst, 'reload schema';
