import { supabase } from '@/lib/supabase';
import { createClient } from '@supabase/supabase-js';
import {
  loadLocalDb,
  saveLocalDb,
  getLocalSession,
  setLocalSession,
  getDataMode,
  setDataMode,
  sortRows,
  appendLocalAudit,
  makeId,
  nowISO,
} from './localStore';
import { BUCKET, caminhoNoBucket, linkDireto, montarCaminho, validarArquivo } from '@/lib/arquivos';
import { criarMascara } from '@/lib/ia-privacidade';
import { filtrarPorAcesso, validarAcesso, vincularAtendimento } from './localAcessos';
import { aoExcluir, aplicarRegras, filtrarModulos } from './localModulos';
import { PERFIS_PADRAO } from '@/lib/rbac/default-roles';
import { ALL_PERMISSION_CODES } from '@/lib/rbac/permission-catalog';
import { isAdminRole } from '@/lib/rbac/access-control';
import { hojeISO } from '@/lib/datas';

// Mapeamento de nomes de entidade -> tabelas (Supabase e LocalStore)
const entityMap = {
  Paciente: 'pacientes',
  PacienteAcesso: 'paciente_acessos',
  PacienteArquivo: 'paciente_arquivos',
  Agendamento: 'agendamentos',
  Profissional: 'profissionais',
  User: 'users',
  Role: 'roles',
  AuditLog: 'audit_logs',
  PasswordPolicy: 'password_policies',
  Contrato: 'contratos',
  ContratoModelo: 'contratos_modelo',
  ContratoPacote: 'contratos_pacote',
  PacoteServico: 'pacotes_servico',
  EstoqueItem: 'estoque_itens',
  Financeiro: 'financeiro',
  Pagamento: 'pagamentos',
  Recebimento: 'recebimentos',
  NotaFiscal: 'notas_fiscais',
  Atividade: 'atividades',
  Anamnese: 'anamneses',
  Evolucao: 'evolucoes',
  Prontuario: 'prontuarios',
  RelatorioGerado: 'relatorios_gerados',
  Empresa: 'empresas',
  EmpresaContato: 'empresa_contatos',
  EmpresaConta: 'empresa_contas',
  EmpresaInteracao: 'empresa_interacoes',
  Integracao: 'integracoes',
  IntegracaoEndpoint: 'integracao_endpoints',
  IntegracaoLog: 'integracao_logs',
  Chamado: 'chamados',
  ChamadoEvento: 'chamado_eventos',
  CentroCusto: 'centros_custo',
  PlanoConta: 'plano_contas',
  ContaBancaria: 'contas_bancarias',
  DespesaRecorrente: 'despesas_recorrentes',
  Titulo: 'titulos',
  TituloBaixa: 'titulo_baixas',
  MovimentoBancario: 'movimentos_bancarios',
  Orcamento: 'orcamentos',
  Publicacao: 'publicacoes',
  PublicacaoCurtida: 'publicacao_curtidas',
  PublicacaoComentario: 'publicacao_comentarios',
};

const getTable = (entityName) =>
  entityMap[entityName] || entityName.toLowerCase() + 's';

const sanitizePayload = (data) => {
  const sanitized = { ...data };
  Object.keys(sanitized).forEach((key) => {
    if (sanitized[key] === '') {
      sanitized[key] = null;
    }
  });
  return sanitized;
};

const isNetworkFailure = (error) => {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('networkerror') ||
    msg.includes('fetch') ||
    msg.includes('enotfound') ||
    msg.includes('err_name_not_resolved')
  );
};

let cachedMode = getDataMode(); // 'auto' | 'local' | 'supabase'

const shouldUseLocal = () => cachedMode === 'local';

const activateLocalFallback = (reason) => {
  if (cachedMode !== 'local') {
    console.warn('[CliniCare] Ativando modo local de demonstração:', reason);
    cachedMode = 'local';
    setDataMode('local');
  }
};

/**
 * Enriquece o objeto do usuário com as permissões efetivas do seu perfil (Role).
 */
const enrichUserWithPermissions = (rawUser, roles = []) => {
  if (!rawUser) return null;
  const roleCode = rawUser.role || 'PACIENTE';
  const matchedRole =
    roles.find((r) => r.id === rawUser.role_id) ||
    roles.find((r) => String(r.code).toLowerCase() === String(roleCode).toLowerCase()) ||
    PERFIS_PADRAO.find((r) => String(r.code).toLowerCase() === String(roleCode).toLowerCase());

  const permissions = isAdminRole(roleCode)
    ? ALL_PERMISSION_CODES
    : Array.isArray(rawUser.permissions) && rawUser.permissions.length > 0
      ? rawUser.permissions
      : matchedRole?.permissions || [];

  const sanitized = { ...rawUser };
  delete sanitized.password_local;

  return {
    ...sanitized,
    role: matchedRole?.code || roleCode,
    role_id: matchedRole?.id || rawUser.role_id || null,
    role_name: matchedRole?.name || roleCode,
    permissions,
    full_name: rawUser.full_name || rawUser.name || rawUser.email || 'Usuário',
  };
};

const getCurrentActor = () => {
  const session = getLocalSession();
  return session?.user || null;
};

/** Usuário da sessão local com as permissões atuais do perfil (não as do login). */
const getLocalActor = (db) => {
  const id = getLocalSession()?.user?.id;
  return enrichUserWithPermissions((db.users || []).find((u) => u.id === id), db.roles);
};

const logAuditSafe = (payload) => {
  if (shouldUseLocal()) {
    const db = loadLocalDb();
    appendLocalAudit(db, {
      ...payload,
      user: payload.user || getCurrentActor(),
    });
    saveLocalDb(db);
    return;
  }
  // Em Supabase, tenta gravar silenciosamente sem bloquear o fluxo principal
  supabase
    .from('audit_logs')
    .insert({
      action: payload.action,
      entity: payload.entity,
      entity_id: payload.entity_id || null,
      user_id: payload.user?.id || null,
      user_name: payload.user?.full_name || payload.user?.email || 'Sistema',
      user_email: payload.user?.email || null,
      details: payload.details || '',
      before: payload.before || null,
      after: payload.after || null,
    })
    .then(() => {})
    .catch(() => {});
};

let lotePendente = null;
const assinarEmLote = (caminho) => {
  if (!lotePendente) {
    const caminhos = new Set();
    lotePendente = {
      caminhos,
      resultado: new Promise((resolve) => setTimeout(resolve, 20)).then(async () => {
        lotePendente = null;
        const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls([...caminhos], 3600);
        if (error) throw error;
        return new Map(data.map((item) => [item.path, item.signedUrl]));
      }),
    };
  }
  lotePendente.caminhos.add(caminho);
  return lotePendente.resultado.then((links) => links.get(caminho) || null);
};

const visiveis = (db, tabela) => {
  const ator = getLocalActor(db);
  return filtrarModulos(db, tabela, filtrarPorAcesso(db, tabela, db[tabela] || [], ator), ator);
};

/** A API devolve no máximo 1000 linhas por vez: sem paginar, saldos e relatórios sairiam incompletos. */
const PAGINA = 1000;
const buscarTudo = async (montar) => {
  const linhas = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await montar().order('id').range(de, de + PAGINA - 1);
    if (error) return { data: null, error };
    linhas.push(...(data || []));
    if ((data || []).length < PAGINA) return { data: linhas, error: null };
  }
};

/** Mensagens do Postgres que a pessoa consegue resolver. */
const explicarErro = (error) => {
  if (error?.code === '23503') error.message = 'Este registro está em uso ou depende de outro que não existe mais.';
  if (error?.code === '23505') error.message = 'Já existe um registro com estes dados.';
  return error;
};

const createEntityProxy = (entityName) => {
  const table = getTable(entityName);
  const skipAudit = table === 'audit_logs';

  return {
    list: async (sortStr) => {
      if (shouldUseLocal()) {
        const db = loadLocalDb();
        const rows = visiveis(db, table);
        const sorted = sortRows(rows, sortStr);
        if (table === 'users') {
          return sorted.map((u) => enrichUserWithPermissions(u, db.roles));
        }
        return sorted;
      }

      try {
        const { data, error } = await buscarTudo(() => {
          const query = supabase.from(table).select('*');
          return sortStr ? query.order(sortStr.replace(/^-/, ''), { ascending: !sortStr.startsWith('-') }) : query;
        });
        if (error) {
          if (isNetworkFailure(error)) {
            activateLocalFallback(error.message);
            return createEntityProxy(entityName).list(sortStr);
          }
          console.error(`Error listing ${entityName}:`, error);
          return [];
        }
        return data || [];
      } catch (err) {
        if (isNetworkFailure(err)) {
          activateLocalFallback(err.message);
          return createEntityProxy(entityName).list(sortStr);
        }
        console.error(`Error listing ${entityName}:`, err);
        return [];
      }
    },

    get: async (id) => {
      if (shouldUseLocal()) {
        const db = loadLocalDb();
        const found = visiveis(db, table).find((item) => item.id === id);
        if (!found) throw new Error(`${entityName} não encontrado.`);
        return table === 'users' ? enrichUserWithPermissions(found, db.roles) : found;
      }

      const { data, error } = await supabase.from(table).select('*').eq('id', id).single();
      if (error) {
        if (isNetworkFailure(error)) {
          activateLocalFallback(error.message);
          return createEntityProxy(entityName).get(id);
        }
        throw error;
      }
      return data;
    },

    create: async (data) => {
      const { id, ...rest } = data || {};
      let payload = id ? { ...data } : { ...rest };
      payload = sanitizePayload(payload);

      if (shouldUseLocal()) {
        const db = loadLocalDb();
        if (!Array.isArray(db[table])) db[table] = [];
        const record = {
          ...payload,
          id: payload.id || makeId(table.slice(0, 3)),
          created_at: payload.created_at || nowISO(),
          created_date: payload.created_date || hojeISO(),
          updated_at: nowISO(),
        };
        validarAcesso(db, table, record, getLocalActor(db));
        aplicarRegras(db, table, record, null, getLocalActor(db));
        db[table].unshift(record);
        vincularAtendimento(db, table, record, null, getLocalActor(db));
        if (!skipAudit) {
          appendLocalAudit(db, {
            action: 'CREATE',
            entity: entityName,
            entity_id: record.id,
            user: getCurrentActor(),
            details: `Criou registro em ${entityName} (${record.name || record.full_name || record.nome_completo || record.titulo || record.id})`,
            after: record,
          });
        }
        saveLocalDb(db);
        return table === 'users' ? enrichUserWithPermissions(record, db.roles) : record;
      }

      try {
        const { data: created, error } = await supabase.from(table).insert(payload).select().single();
        if (error) {
          if (isNetworkFailure(error)) {
            activateLocalFallback(error.message);
            return createEntityProxy(entityName).create(data);
          }
          throw explicarErro(error);
        }
        if (!skipAudit) {
          logAuditSafe({
            action: 'CREATE',
            entity: entityName,
            entity_id: created?.id,
            details: `Criou registro em ${entityName}`,
            after: created,
          });
        }
        return created;
      } catch (err) {
        if (isNetworkFailure(err)) {
          activateLocalFallback(err.message);
          return createEntityProxy(entityName).create(data);
        }
        throw err;
      }
    },

    update: async (id, data) => {
      const payload = sanitizePayload(data || {});

      if (shouldUseLocal()) {
        const db = loadLocalDb();
        if (!Array.isArray(db[table])) db[table] = [];
        const idx = db[table].findIndex((item) => item.id === id);
        if (idx === -1) throw new Error(`${entityName} não encontrado para atualização.`);
        const before = { ...db[table][idx] };
        const updated = {
          ...before,
          ...payload,
          id,
          updated_at: nowISO(),
        };
        aplicarRegras(db, table, updated, before, getLocalActor(db));
        db[table][idx] = updated;
        vincularAtendimento(db, table, updated, before, getLocalActor(db));
        if (!skipAudit) {
          appendLocalAudit(db, {
            action: 'UPDATE',
            entity: entityName,
            entity_id: id,
            user: getCurrentActor(),
            details: `Atualizou registro em ${entityName} (${updated.name || updated.full_name || updated.nome_completo || updated.titulo || id})`,
            before,
            after: updated,
          });
        }
        saveLocalDb(db);
        return table === 'users' ? enrichUserWithPermissions(updated, db.roles) : updated;
      }

      try {
        const { data: updated, error } = await supabase.from(table).update(payload).eq('id', id).select().single();
        if (error) {
          if (isNetworkFailure(error)) {
            activateLocalFallback(error.message);
            return createEntityProxy(entityName).update(id, data);
          }
          throw explicarErro(error);
        }
        if (!skipAudit) {
          logAuditSafe({
            action: 'UPDATE',
            entity: entityName,
            entity_id: id,
            details: `Atualizou registro em ${entityName}`,
            after: updated,
          });
        }
        return updated;
      } catch (err) {
        if (isNetworkFailure(err)) {
          activateLocalFallback(err.message);
          return createEntityProxy(entityName).update(id, data);
        }
        throw err;
      }
    },

    delete: async (id) => {
      if (shouldUseLocal()) {
        const db = loadLocalDb();
        const rows = db[table] || [];
        const before = rows.find((item) => item.id === id) || null;
        if (before) validarAcesso(db, table, before, getLocalActor(db));
        aoExcluir(db, table, id);
        db[table] = rows.filter((item) => item.id !== id);
        if (!skipAudit && before) {
          appendLocalAudit(db, {
            action: 'DELETE',
            entity: entityName,
            entity_id: id,
            user: getCurrentActor(),
            details: `Removeu registro de ${entityName} (${before.name || before.full_name || before.nome_completo || before.titulo || id})`,
            before,
          });
        }
        saveLocalDb(db);
        return { success: true };
      }

      try {
        const { data: removidos, error } = await supabase.from(table).delete().eq('id', id).select('id');
        if (error) {
          if (isNetworkFailure(error)) {
            activateLocalFallback(error.message);
            return createEntityProxy(entityName).delete(id);
          }
          throw explicarErro(error);
        }
        // A RLS não gera erro ao bloquear um delete: apenas não remove nada.
        if (!removidos?.length) {
          throw new Error('Registro não encontrado ou sem permissão para excluir.');
        }
        if (!skipAudit) {
          logAuditSafe({
            action: 'DELETE',
            entity: entityName,
            entity_id: id,
            details: `Removeu registro de ${entityName}`,
          });
        }
        return { success: true };
      } catch (err) {
        if (isNetworkFailure(err)) {
          activateLocalFallback(err.message);
          return createEntityProxy(entityName).delete(id);
        }
        throw err;
      }
    },

    filter: async (criteria = {}, sortStr) => {
      if (shouldUseLocal()) {
        const db = loadLocalDb();
        const rows = visiveis(db, table);
        const filtered = sortRows(
          rows.filter((item) => Object.entries(criteria).every(([key, value]) => item?.[key] === value)),
          sortStr
        );
        if (table === 'users') {
          return filtered.map((u) => enrichUserWithPermissions(u, db.roles));
        }
        return filtered;
      }

      try {
        const { data, error } = await buscarTudo(() => {
          let query = supabase.from(table).select('*');
          Object.entries(criteria).forEach(([key, value]) => {
            query = query.eq(key, value);
          });
          return sortStr ? query.order(sortStr.replace(/^-/, ''), { ascending: !sortStr.startsWith('-') }) : query;
        });
        if (error) {
          if (isNetworkFailure(error)) {
            activateLocalFallback(error.message);
            return createEntityProxy(entityName).filter(criteria, sortStr);
          }
          console.error(`Error filtering ${entityName}:`, error);
          return [];
        }
        return data || [];
      } catch (err) {
        if (isNetworkFailure(err)) {
          activateLocalFallback(err.message);
          return createEntityProxy(entityName).filter(criteria, sortStr);
        }
        console.error(`Error filtering ${entityName}:`, err);
        return [];
      }
    },
  };
};

export const base44 = {
  system: {
    getMode: () => (cachedMode === 'local' ? 'local' : 'supabase'),
    isLocalMode: () => cachedMode === 'local',
    setLocalMode: () => {
      cachedMode = 'local';
      setDataMode('local');
    },
    tryReconnectSupabase: () => {
      cachedMode = 'auto';
      setDataMode('auto');
      setLocalSession(null);
      window.location.href = '/';
    },
    logAudit: (payload) => logAuditSafe(payload),
  },

  auth: {
    me: async () => {
      if (shouldUseLocal()) {
        const session = getLocalSession();
        if (!session?.user?.id) return null;
        const db = loadLocalDb();
        const userRow = (db.users || []).find((u) => u.id === session.user.id);
        if (!userRow || userRow.status === 'inativo') {
          setLocalSession(null);
          return null;
        }
        return enrichUserWithPermissions(userRow, db.roles);
      }

      try {
        const { data: { user }, error } = await supabase.auth.getUser();
        if (error) {
          if (isNetworkFailure(error)) {
            activateLocalFallback(error.message);
            return base44.auth.me();
          }
          return null;
        }
        if (!user) return null;

        const { data: profile } = await supabase.from('users').select('*').eq('id', user.id).single();
        const { data: rolesData } = await supabase.from('roles').select('*');
        return enrichUserWithPermissions({ ...user, ...profile }, rolesData || []);
      } catch (err) {
        if (isNetworkFailure(err)) {
          activateLocalFallback(err.message);
          return base44.auth.me();
        }
        return null;
      }
    },

    logout: async () => {
      const actor = getCurrentActor();
      if (shouldUseLocal()) {
        const db = loadLocalDb();
        appendLocalAudit(db, {
          action: 'LOGOUT',
          entity: 'auth',
          entity_id: actor?.id,
          user: actor,
          details: 'Encerrou a sessão.',
        });
        saveLocalDb(db);
        setLocalSession(null);
        window.location.href = '/';
        return;
      }
      await supabase.auth.signOut();
      window.location.reload();
    },

    redirectToLogin: () => {
      window.location.href = '/';
    },

    login: async (email, password) => {
      const normalizedEmail = String(email || '').trim().toLowerCase();

      const localLogin = () => {
        const db = loadLocalDb();
        const userRow = (db.users || []).find(
          (u) => String(u.email).toLowerCase() === normalizedEmail
        );
        if (!userRow || userRow.password_local !== password) {
          return { data: null, error: new Error('Invalid login credentials') };
        }
        if (userRow.status === 'inativo') {
          return { data: null, error: new Error('Esta conta está inativa. Procure o administrador.') };
        }
        const enriched = enrichUserWithPermissions(userRow, db.roles);
        setLocalSession({ user: enriched, logged_at: nowISO() });
        appendLocalAudit(db, {
          action: 'LOGIN',
          entity: 'auth',
          entity_id: enriched.id,
          user: enriched,
          details: `Login realizado em modo local (${enriched.role_name}).`,
        });
        saveLocalDb(db);
        return { data: { user: enriched, session: { access_token: 'local-session' } }, error: null };
      };

      if (shouldUseLocal()) {
        return localLogin();
      }

      try {
        const res = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
        if (res.error && isNetworkFailure(res.error)) {
          activateLocalFallback(res.error.message);
          return localLogin();
        }
        return res;
      } catch (err) {
        if (isNetworkFailure(err)) {
          activateLocalFallback(err.message);
          return localLogin();
        }
        return { data: null, error: err };
      }
    },

    signUp: async (email, password, userData) => {
      const normalizedEmail = String(email || '').trim().toLowerCase();

      const localSignUp = () => {
        const db = loadLocalDb();
        const exists = (db.users || []).some((u) => String(u.email).toLowerCase() === normalizedEmail);
        if (exists) {
          throw new Error('User already registered');
        }
        const defaultRole = db.roles.find((r) => r.code === 'PACIENTE') || db.roles[db.roles.length - 1];
        const newUser = {
          id: makeId('usr'),
          email: normalizedEmail,
          password_local: password,
          full_name: userData?.full_name || normalizedEmail.split('@')[0],
          role: defaultRole?.code || 'PACIENTE',
          role_id: defaultRole?.id || 'role-paciente',
          status: 'ativo',
          must_change_password: false,
          created_at: nowISO(),
        };
        db.users.unshift(newUser);
        const enriched = enrichUserWithPermissions(newUser, db.roles);
        setLocalSession({ user: enriched, logged_at: nowISO() });
        appendLocalAudit(db, {
          action: 'SIGNUP',
          entity: 'auth',
          entity_id: enriched.id,
          user: enriched,
          details: 'Novo cadastro criado pelo formulário de login.',
        });
        saveLocalDb(db);
        return { data: { user: enriched, session: { access_token: 'local-session' } }, error: null };
      };

      if (shouldUseLocal()) return localSignUp();

      try {
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          // O perfil é criado no banco (handle_new_user), sempre como PACIENTE.
          options: { data: { full_name: userData?.full_name } },
        });
        if (error) {
          if (isNetworkFailure(error)) {
            activateLocalFallback(error.message);
            return localSignUp();
          }
          throw error;
        }
        if (data.user && userData) {
          await supabase.from('users').insert({ id: data.user.id, email: normalizedEmail, ...userData });
        }
        return { data, error: null };
      } catch (err) {
        if (isNetworkFailure(err)) {
          activateLocalFallback(err.message);
          return localSignUp();
        }
        throw err;
      }
    },

    adminCreateUser: async (email, password, userData) => {
      const normalizedEmail = String(email || '').trim().toLowerCase();

      if (shouldUseLocal()) {
        const db = loadLocalDb();
        const exists = (db.users || []).some((u) => String(u.email).toLowerCase() === normalizedEmail);
        if (exists) throw new Error('Já existe um usuário com este e-mail.');
        const policy = db.password_policies?.[0];
        const targetRole =
          db.roles.find((r) => r.id === userData?.role_id) ||
          db.roles.find((r) => r.code === userData?.role) ||
          db.roles.find((r) => r.code === 'PROFISSIONAL');

        const newUser = {
          id: makeId('usr'),
          email: normalizedEmail,
          password_local: password,
          full_name: userData?.full_name || normalizedEmail.split('@')[0],
          role: targetRole?.code || userData?.role || 'PROFISSIONAL',
          role_id: targetRole?.id || userData?.role_id || null,
          especialidade: userData?.especialidade || '',
          registro_conselho: userData?.registro_conselho || '',
          status: userData?.status || 'ativo',
          must_change_password: userData?.must_change_password ?? Boolean(policy?.force_change_first_login),
          created_at: nowISO(),
        };
        db.users.unshift(newUser);
        appendLocalAudit(db, {
          action: 'USER_CREATE',
          entity: 'User',
          entity_id: newUser.id,
          user: getCurrentActor(),
          details: `Criou usuário ${newUser.email} com perfil ${targetRole?.name || newUser.role}.`,
        });
        saveLocalDb(db);
        return { data: { user: enrichUserWithPermissions(newUser, db.roles) }, error: null };
      }

      const tempClient = createClient(
        import.meta.env.VITE_PUBLIC_SUPABASE_URL,
        import.meta.env.VITE_PUBLIC_SUPABASE_ANON_KEY,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
            storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
          },
        }
      );

      const { data, error } = await tempClient.auth.signUp({
        email: normalizedEmail,
        password,
        options: { data: userData },
      });

      if (error) throw error;

      if (data.user && userData) {
        const { error: upsertError } = await supabase.from('users').upsert({
          ...sanitizePayload(userData),
          id: data.user.id,
          email: normalizedEmail,
        });
        if (upsertError) throw upsertError;
      }
      return { data, error: null };
    },

    adminUpdateUser: async (userId, password, userData) => {
      if (shouldUseLocal()) {
        const db = loadLocalDb();
        const idx = (db.users || []).findIndex((u) => u.id === userId);
        if (idx === -1) throw new Error('Usuário não encontrado.');
        const before = { ...db.users[idx] };
        const updated = { ...before, ...(userData || {}), id: userId, updated_at: nowISO() };
        if (password) updated.password_local = password;
        db.users[idx] = updated;
        appendLocalAudit(db, {
          action: password ? 'USER_PASSWORD_RESET' : 'USER_UPDATE',
          entity: 'User',
          entity_id: userId,
          user: getCurrentActor(),
          details: password
            ? `Redefiniu a senha do usuário ${updated.email}.`
            : `Atualizou usuário ${updated.email}.`,
        });
        saveLocalDb(db);
        return { success: true, user: enrichUserWithPermissions(updated, db.roles) };
      }

      if (userData) {
        const { error } = await supabase.from('users').update(sanitizePayload(userData)).eq('id', userId);
        if (error) throw error;
      }

      if (password) {
        throw new Error(
          'Alteração de senha de outro usuário no Supabase exige Edge Function / Service Role key.'
        );
      }
      return { success: true };
    },

    updatePassword: async (newPassword) => {
      if (shouldUseLocal()) {
        const session = getLocalSession();
        if (!session?.user?.id) throw new Error('Não autenticado.');
        const db = loadLocalDb();
        const idx = (db.users || []).findIndex((u) => u.id === session.user.id);
        if (idx === -1) throw new Error('Usuário não encontrado.');
        db.users[idx].password_local = newPassword;
        db.users[idx].must_change_password = false;
        db.users[idx].updated_at = nowISO();
        const enriched = enrichUserWithPermissions(db.users[idx], db.roles);
        setLocalSession({ ...session, user: enriched });
        appendLocalAudit(db, {
          action: 'PASSWORD_CHANGE',
          entity: 'auth',
          entity_id: enriched.id,
          user: enriched,
          details: 'Usuário alterou a própria senha.',
        });
        saveLocalDb(db);
        return { data: { user: enriched }, error: null };
      }

      const { data, error } = await supabase.auth.updateUser({
        password: newPassword,
        data: { must_change_password: false },
      });
      if (error) throw error;

      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('users').update({ must_change_password: false }).eq('id', user.id);
      }
      return { data, error: null };
    },

    resetPasswordForEmail: async (email) => {
      if (shouldUseLocal()) {
        logAuditSafe({
          action: 'PASSWORD_RESET_REQUEST',
          entity: 'auth',
          details: `Solicitou recuperação de senha para ${email} (modo local).`,
        });
        return { data: { ok: true }, error: null };
      }
      const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + '/reset-password',
      });
      if (error) throw error;
      return { data, error: null };
    },
  },

  arquivos: {
    /** Envia para a pasta do paciente e devolve o caminho a ser gravado no banco. */
    enviar: async ({ pacienteId, tipo, file }) => {
      validarArquivo(file, tipo);
      if (shouldUseLocal()) return URL.createObjectURL(file);
      const caminho = montarCaminho(pacienteId, tipo, file);
      const { error } = await supabase.storage.from(BUCKET).upload(caminho, file, { contentType: file.type });
      if (error) throw error;
      return caminho;
    },
    /** Link temporário (1 hora). Pedidos simultâneos viram uma única chamada. */
    link: (valor) => {
      const caminho = caminhoNoBucket(valor);
      return caminho && !shouldUseLocal() ? assinarEmLote(caminho) : Promise.resolve(linkDireto(valor));
    },
    /** Abre em nova aba. A aba nasce no clique para não ser bloqueada como pop-up. */
    abrir: async (valor) => {
      const aba = window.open('', '_blank');
      if (aba) aba.opener = null;
      const link = await base44.arquivos.link(valor).catch(() => null);
      if (!link || !aba) {
        aba?.close();
        throw new Error('Não foi possível abrir o arquivo.');
      }
      aba.location.replace(link);
    },
    remover: async (valor) => {
      const caminho = caminhoNoBucket(valor);
      if (!caminho || shouldUseLocal()) return;
      const { error } = await supabase.storage.from(BUCKET).remove([caminho]);
      if (error) throw error;
    },
  },

  acessos: {
    /** Equipe que atende (id, nome e especialidade). */
    listarProfissionais: async () => {
      if (shouldUseLocal()) {
        const db = loadLocalDb();
        return (db.users || [])
          .map((u) => enrichUserWithPermissions(u, db.roles))
          .filter((u) => u.status !== 'inativo' && u.permissions.includes('prontuarios.manage'))
          .map(({ id, full_name, especialidade }) => ({ id, full_name, especialidade }));
      }
      const { data, error } = await supabase.rpc('listar_profissionais');
      if (error) throw error;
      return data || [];
    },
    /** Com quem o usuário pode agendar: quem não vê todos os pacientes agenda só para si. */
    profissionaisDaAgenda: async () => {
      const [equipe, eu] = await Promise.all([base44.acessos.listarProfissionais(), base44.auth.me()]);
      return eu?.permissions?.includes('pacientes.view_all') ? equipe : equipe.filter((p) => p.id === eu?.id);
    },
  },

  chamados: {
    /** Quem pode ser responsável por um chamado: só id e nome. */
    listarAtendentes: async () => {
      if (shouldUseLocal()) {
        const db = loadLocalDb();
        return (db.users || []).map((u) => enrichUserWithPermissions(u, db.roles))
          .filter((u) => u.status !== 'inativo' && u.permissions.includes('chamados.atender'))
          .map(({ id, full_name }) => ({ id, full_name }));
      }
      const { data, error } = await supabase.rpc('listar_atendentes');
      if (error) throw error;
      return data || [];
    },
  },

  /** Clinic Mail: a Edge Function fala com o Gmail; o navegador nunca vê o token do Google. */
  mail: async (acao, dados = {}) => {
    if (shouldUseLocal()) throw new Error('O Clinic Mail não funciona no modo de demonstração.');
    const { data, error } = await supabase.functions.invoke('clinic-mail', { body: { acao, ...dados } });
    if (error) {
      const detalhe = await error.context?.json?.().catch(() => null);
      throw Object.assign(new Error(detalhe?.erro || 'Não foi possível falar com o Clinic Mail.'), { codigo: detalhe?.codigo });
    }
    return data;
  },

  appLogs: {
    logUserInApp: async () => Promise.resolve(),
  },

  entities: new Proxy(
    {},
    {
      get: (target, prop) => {
        if (prop === 'Query') return {};
        return createEntityProxy(prop);
      },
    }
  ),

  integrations: {
    Core: {
      /**
       * Gera texto pela Edge Function `gerar-relatorio`. A chave da IA fica no servidor, que
       * também confere permissão e acesso ao paciente e registra o envio na auditoria.
       */
      InvokeLLM: async ({ prompt, paciente }) => {
        if (shouldUseLocal()) {
          throw new Error('A geração com IA não está disponível no modo de demonstração.');
        }
        const mascara = criarMascara(paciente);
        const { data, error } = await supabase.functions.invoke('gerar-relatorio', {
          body: { prompt: mascara.ocultar(prompt), paciente_id: paciente?.id },
        });
        if (error) {
          const detalhe = await error.context?.json?.().catch(() => null);
          throw new Error(detalhe?.erro || 'Não foi possível gerar o texto com IA.');
        }
        return mascara.restaurar(data.texto);
      },
    },
  },
};
