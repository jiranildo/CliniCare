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
import { BUCKET, caminhoNoBucket, linkDireto, montarCaminho, regraDoAnexo, tipoDoArquivo, validarArquivo } from '@/lib/arquivos';
import { combina, numeroDigitado, padroes } from '@/lib/busca-global';
import { criarMascara } from '@/lib/ia-privacidade';
import { definirEquipe, filtrarPorAcesso, importarPacientes, validarAcesso, vincularAtendimento } from './localAcessos';
import { chamarDaFila, mudarFila, painelDeChamadas, registrarChegada, sincronizarFila } from './localFila';
import { agendarPeloPortal, cancelarPeloPortal, concluirAtendimento, confirmarPeloPortal, filtrarPortal, livresDaAgenda, profissionaisDoPortal } from './localJornada';
import { cancelarRecibo, cancelarRepasse, emitirRecibo, fecharRepasse, marcarReceita } from './localFinancas';
import { aoExcluir, aplicarRegras, filtrarModulos, incluirModelosPadrao } from './localModulos';
import { PERFIS_PADRAO } from '@/lib/rbac/default-roles';
import { ALL_PERMISSION_CODES } from '@/lib/rbac/permission-catalog';
import { isAdminRole } from '@/lib/rbac/access-control';
import { hojeISO } from '@/lib/datas';

/** Muda quando o Super Admin troca de empresa: as outras abas recarregam. */
export const CHAVE_EMPRESA = 'clinicare:empresa';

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
  Recibo: 'recibos',
  RepasseRegra: 'repasse_regras',
  Repasse: 'repasses',
  RepasseItem: 'repasse_itens',
  Atividade: 'atividades',
  Anamnese: 'anamneses',
  Evolucao: 'evolucoes',
  Prontuario: 'prontuarios',
  RelatorioGerado: 'relatorios_gerados',
  Especialidade: 'especialidades',
  TipoModelo: 'tipos_modelo',
  ModeloClinico: 'modelos_clinicos',
  DocumentoClinico: 'documentos_clinicos',
  Sala: 'salas',
  FilaAtendimento: 'fila_atendimento',
  EvolucaoComplemento: 'evolucao_complementos',
  HorarioAtendimento: 'horarios_atendimento',
  AgendaBloqueio: 'agenda_bloqueios',
  RegistroDental: 'odontograma_registros',
  Clinica: 'clinicas',
  Assinatura: 'assinaturas',
  AssinaturaCobranca: 'assinatura_cobrancas',
  Empresa: 'empresas',
  EmpresaContato: 'empresa_contatos',
  EmpresaConta: 'empresa_contas',
  EmpresaInteracao: 'empresa_interacoes',
  Integracao: 'integracoes',
  IntegracaoEndpoint: 'integracao_endpoints',
  IntegracaoLog: 'integracao_logs',
  IntegracaoConfig: 'integracao_configs',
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

/** Empresa em uso, segundo o banco: { id, nome, plataforma, suporte, expira_em }. Nulo no modo local. */
let contexto = null;

/**
 * O Super Admin troca de empresa. Dizer em qual ele pensa estar faz o banco recusar a gravação
 * quando outra aba já trocou ou o prazo do suporte acabou.
 */
const comClinica = (dados) => (contexto?.plataforma ? { ...dados, clinica_id: contexto.id } : dados);
/** No suporte, a lista de usuários não inclui o próprio Super Admin, que é de outra empresa. */
const soDaClinica = (query, table) => (contexto?.suporte && table === 'users' ? query.eq('clinica_id', contexto.id) : query);

const chamar = async (funcao, dados) => {
  const { data, error } = await supabase.rpc(funcao, dados);
  if (error) throw error;
  return data;
};
/** Edge Function, com a mensagem de erro escrita por ela. */
const chamarServidor = async (funcao, corpo) => {
  if (shouldUseLocal()) throw new Error('Isto não funciona no modo de demonstração.');
  const { data, error } = await supabase.functions.invoke(funcao, { body: corpo });
  if (error) {
    const detalhe = await error.context?.json?.().catch(() => null);
    throw new Error(detalhe?.erro || 'O servidor das integrações não respondeu. Tente novamente.');
  }
  return data;
};
/** Relê a empresa em uso e avisa as outras abas (ver AuthContext). */
const trocarEmpresa = async (funcao, dados) => {
  await chamar(funcao, dados);
  contexto = await chamar('contexto_da_sessao');
  localStorage.setItem(CHAVE_EMPRESA, `${contexto?.id}|${Date.now()}`);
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
    .insert(comClinica({
      action: payload.action,
      entity: payload.entity,
      entity_id: payload.entity_id || null,
      user_id: payload.user?.id || null,
      user_name: payload.user?.full_name || payload.user?.email || 'Sistema',
      user_email: payload.user?.email || null,
      details: payload.details || '',
      before: payload.before || null,
      after: payload.after || null,
    }))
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
  return filtrarPortal(tabela, filtrarModulos(db, tabela, filtrarPorAcesso(db, tabela, db[tabela] || [], ator), ator), ator);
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
  if (error?.code === '42501' && contexto?.suporte && /row-level security/.test(error.message)) {
    error.message = 'O acesso de suporte terminou ou mudou de empresa. Entre de novo em Empresas Clientes.';
  }
  return error;
};

/** Regra do banco: lá, uma função; na demonstração, a equivalente de localFila.js ou localJornada.js. */
const naRegra = async (local, funcao, dados) => {
  if (!shouldUseLocal()) return chamar(funcao, dados);
  const db = loadLocalDb();
  const resposta = local(db, dados, getLocalActor(db));
  saveLocalDb(db);
  return resposta;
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
          const query = soDaClinica(supabase.from(table).select('*'), table);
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
        const { data: created, error } = await supabase.from(table).insert(comClinica(payload)).select().single();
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
        if (table === 'agendamentos') sincronizarFila(db, updated, before);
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
          let query = soDaClinica(supabase.from(table).select('*'), table);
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

/** Cria a conta de login de outra pessoa sem trocar a sessão de quem está usando o app. */
async function cadastrarConta(email, senha, dados) {
  const avulso = createClient(import.meta.env.VITE_PUBLIC_SUPABASE_URL, import.meta.env.VITE_PUBLIC_SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    },
  });
  const { data, error } = await avulso.auth.signUp({ email, password: senha, options: { data: dados } });
  // Com confirmação de e-mail ativa, o Supabase não acusa conta repetida: devolve um usuário sem identidade.
  if (error?.code === 'user_already_exists' || /already registered/i.test(error?.message) || data?.user?.identities?.length === 0) {
    throw new Error('Já existe uma conta com este e-mail. Use outro.');
  }
  if (error?.code === 'weak_password') throw new Error('Senha fraca: use letras maiúsculas, minúsculas e números.');
  if (error) throw error;
  return data;
}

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
        const { data: sessao } = await supabase.rpc('contexto_da_sessao');
        contexto = sessao || null;
        return { ...enrichUserWithPermissions({ ...user, ...profile }, rolesData || []), empresa: contexto };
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
      if (contexto?.suporte) await supabase.rpc('suporte_sair');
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

      // O convite diz ao banco em que clínica a conta nova entra (ver handle_new_user).
      const { error: erroConvite } = await supabase.from('convites').insert(comClinica({ email: normalizedEmail, perfil: userData?.role || 'PROFISSIONAL' }));
      if (erroConvite) throw erroConvite;

      const data = await cadastrarConta(normalizedEmail, password, userData);

      if (data.user && userData) {
        const { error: upsertError } = await supabase.from('users').upsert({
          ...sanitizePayload(userData),
          id: data.user.id,
          email: normalizedEmail,
        });
        if (upsertError) throw upsertError;
        logAuditSafe({
          action: 'USER_CREATE', entity: 'User', entity_id: data.user.id,
          details: `Criou usuário ${normalizedEmail} com perfil ${userData.role || 'padrão'}.`,
        });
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
        const { data: alterado, error } = await supabase.from('users').update(sanitizePayload(userData)).eq('id', userId).select('email').maybeSingle();
        if (error) throw error;
        if (!alterado) throw new Error('Usuário não encontrado ou sem permissão para alterar.');
        const bloqueio = { ativo: 'liberado', inativo: 'bloqueado' }[userData.status];
        logAuditSafe({
          action: 'USER_UPDATE', entity: 'User', entity_id: userId, after: userData,
          details: `Atualizou usuário ${alterado.email}${bloqueio ? ` (acesso ${bloqueio})` : ''}.`,
        });
      }

      if (password) {
        const { error } = await supabase.functions.invoke('redefinir-senha', { body: { usuario_id: userId, senha: password } });
        if (error) {
          const detalhe = await error.context?.json?.().catch(() => null);
          throw new Error(detalhe?.erro || 'Não foi possível redefinir a senha.');
        }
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
      const { error } = await supabase.storage.from(BUCKET).upload(caminho, file, { contentType: tipoDoArquivo(file) });
      if (error) throw error;
      return caminho;
    },
    /** Envia o arquivo e cria o anexo no prontuário. Se o registro falhar, o arquivo não fica solto. */
    anexar: async ({ file, ...campos }) => {
      const caminho = await base44.arquivos.enviar({ pacienteId: campos.paciente_id, tipo: regraDoAnexo(file), file });
      try {
        return await base44.entities.PacienteArquivo.create({ nome: file.name, caminho, tipo: tipoDoArquivo(file), tamanho: file.size, ...campos });
      } catch (e) {
        await base44.arquivos.remover(caminho).catch(() => {});
        throw e;
      }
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

  /** Busca do cabeçalho em uma entidade (ver busca-global.js). O banco só devolve o que a pessoa pode ver. */
  buscar: async ({ entidade, rota, colunas, campos, numero, ordem, serve }, termo, limite) => {
    const table = getTable(entidade);
    const inteiro = numero ? numeroDigitado(termo) : null;
    const util = (r) => !serve || serve(r, rota);
    if (shouldUseLocal()) {
      const achou = (r) => (inteiro !== null && r[numero] === inteiro) || combina(termo, colunas.map((c) => r[c]));
      return sortRows(visiveis(loadLocalDb(), table).filter((r) => util(r) && achou(r)), ordem).slice(0, limite);
    }
    let query = soDaClinica(supabase.from(table).select(['id', ...new Set([...colunas, ...campos])].join(',')), table);
    for (const padrao of padroes(termo)) {
      query = query.or([...colunas.map((c) => `${c}.imatch."${padrao}"`), ...(inteiro !== null ? [`${numero}.eq.${inteiro}`] : [])].join(','));
    }
    // `serve` tira linhas depois da consulta: pede mais para não faltar.
    const { data, error } = await query.order(ordem.replace(/^-/, ''), { ascending: !ordem.startsWith('-'), nullsFirst: false }).limit(serve ? limite * 5 : limite);
    if (error) throw error;
    return data.filter(util).slice(0, limite);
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
    /** Cadastra em lote a lista já conferida (ver importar-pacientes.js). Devolve { criados, repetidos: posições a partir de 1 }. */
    importarPacientes: (pacientes, profissional) =>
      naRegra(importarPacientes, 'importar_pacientes', { p_pacientes: pacientes, p_profissional: profissional || null }),
    /** Quem atende e com quem é compartilhado. Ninguém atendendo = qualquer profissional pode atender. */
    definirEquipe: async (pacienteId, atende, compartilha) => {
      if (!shouldUseLocal()) return chamar('definir_equipe_do_paciente', { p_paciente: pacienteId, p_atende: atende, p_compartilha: compartilha });
      const db = loadLocalDb();
      definirEquipe(db, pacienteId, atende, compartilha, getLocalActor(db));
      saveLocalDb(db);
    },
  },

  /** Fila do dia e painel de chamada. Quem confere tudo é o banco (funções fila_* e painel_de_chamadas). */
  fila: {
    hoje: async () => {
      const inicio = new Date(`${hojeISO()}T00:00:00-03:00`).toISOString();
      if (shouldUseLocal()) return visiveis(loadLocalDb(), 'fila_atendimento').filter((f) => f.chegou_em >= inicio);
      const { data, error } = await supabase.from('fila_atendimento').select('*').gte('chegou_em', inicio).order('chegou_em');
      if (error) throw error;
      return data;
    },
    /** Com consulta marcada (`agendamento`) ou direto no balcão (`paciente` e, se quiser, `profissional`). */
    registrarChegada: ({ agendamento = null, paciente = null, profissional = null, prioridade }) =>
      naRegra(registrarChegada, 'fila_registrar_chegada', { p_agendamento: agendamento, p_paciente: paciente, p_profissional: profissional, p_prioridade: prioridade }),
    chamar: (id, sala) => naRegra(chamarDaFila, 'fila_chamar', { p_fila: id, p_sala: sala }),
    mudar: (id, { situacao = null, prioridade = null }) => naRegra(mudarFila, 'fila_mudar', { p_fila: id, p_situacao: situacao, p_prioridade: prioridade }),
    painel: async () => (shouldUseLocal() ? painelDeChamadas(loadLocalDb()) : chamar('painel_de_chamadas')),
  },

  atendimento: {
    /** Fecha o registro, a consulta, a cobrança e o retorno de uma vez. Devolve { cobranca, retorno }. */
    concluir: (evolucao, retorno = null) => naRegra(concluirAtendimento, 'concluir_atendimento', { p_evolucao: evolucao, p_retorno: retorno }),
  },

  /** Recibo e repasse: gravados só por estas funções, nunca pelas entidades. */
  financeiro: {
    /** dados: { pagador_nome, pagador_documento, descricao }. Devolve o recibo. */
    emitirRecibo: (pagamento, dados) => naRegra(emitirRecibo, 'recibo_emitir', { p_pagamento: pagamento, p_dados: dados }),
    cancelarRecibo: (id, motivo) => naRegra(cancelarRecibo, 'recibo_cancelar', { p_recibo: id, p_motivo: motivo }),
    marcarReceitaSaude: (ids) => naRegra(marcarReceita, 'recibos_marcar_receita', { p_ids: ids }),
    fecharRepasse: ({ profissional, de, ate, vencimento, total }) =>
      naRegra(fecharRepasse, 'repasse_fechar', { p_profissional: profissional, p_de: de, p_ate: ate, p_vencimento: vencimento, p_total: total }),
    cancelarRepasse: (id, motivo) => naRegra(cancelarRepasse, 'repasse_cancelar', { p_repasse: id, p_motivo: motivo }),
  },

  agenda: {
    livres: ({ profissional, de, ate, ignorar = null }) =>
      naRegra(livresDaAgenda, 'horarios_livres', { p_profissional: profissional, p_de: de, p_ate: ate, p_ignorar: ignorar }),
    /** Série de consultas: ou entram todas, ou nenhuma. */
    criarSerie: async (consultas) => {
      if (shouldUseLocal()) {
        const db = loadLocalDb();
        const ator = getLocalActor(db);
        const novas = consultas.map((c) => ({ ...sanitizePayload(c), id: makeId('age'), created_at: nowISO(), created_date: hojeISO(), updated_at: nowISO() }));
        novas.forEach((c) => {
          aplicarRegras(db, 'agendamentos', c, null, ator);
          db.agendamentos.unshift(c);
          vincularAtendimento(db, 'agendamentos', c, null, ator);
        });
        saveLocalDb(db);
        return novas;
      }
      const { data, error } = await supabase.from('agendamentos').insert(consultas.map((c) => comClinica(sanitizePayload(c)))).select();
      if (error) throw explicarErro(error);
      logAuditSafe({ action: 'CREATE', entity: 'Agendamento', details: `Criou uma série de ${data.length} agendamentos`, after: { ids: data.map((a) => a.id) } });
      return data;
    },
  },

  /** O que o paciente faz sozinho. */
  portal: {
    profissionais: () => naRegra(profissionaisDoPortal, 'portal_profissionais', {}),
    agendar: ({ paciente, profissional, data, horario, motivo = null, remarcar = null }) =>
      naRegra(agendarPeloPortal, 'portal_agendar', { p_paciente: paciente, p_profissional: profissional, p_data: data, p_horario: horario, p_motivo: motivo, p_remarcar: remarcar }),
    confirmar: (id) => naRegra(confirmarPeloPortal, 'portal_confirmar', { p_agendamento: id }),
    cancelar: (id, motivo = null) => naRegra(cancelarPeloPortal, 'portal_cancelar', { p_agendamento: id, p_motivo: motivo }),
  },

  /** Acrescenta os modelos da biblioteca que a empresa ainda não tem. Devolve quantos entraram. */
  incluirModelosPadrao: async () => {
    if (!shouldUseLocal()) return chamar('incluir_modelos_padrao');
    const db = loadLocalDb();
    if (!getLocalActor(db)?.permissions?.includes('especialidades.manage')) throw new Error('Você não pode alterar os modelos.');
    const incluidos = incluirModelosPadrao(db);
    saveLocalDb(db);
    return incluidos;
  },

  /** Empresas que usam o CliniCare. O banco só atende o Super Admin da Administradora. */
  plataforma: {
    listar: async () => (shouldUseLocal() ? [] : chamar('listar_clinicas')),
    entrar: (id) => trocarEmpresa('suporte_entrar', { p_clinica: id }),
    sair: () => trocarEmpresa('suporte_sair'),
    /** A empresa perdeu o acesso com o app aberto (assinatura vencida ou suspensa)? */
    bloqueada: async () => {
      if (shouldUseLocal()) return false;
      const { data } = await supabase.rpc('contexto_da_sessao');
      return Boolean(data?.bloqueio);
    },
    mudarSituacao: (id, status, motivo) => chamar('clinica_situacao', { p_clinica: id, p_status: status, p_motivo: motivo }),
    /** Previsto e recebido por mês, atrasos e movimentações de todas as empresas. */
    painel: () => chamar('assinaturas_painel'),
    /** Cobranças e histórico de uma empresa. */
    detalhe: (id) => chamar('assinatura_detalhe', { p_clinica: id }),
    renovar: (id, { fim, valor, motivo }) => chamar('assinatura_renovar', { p_clinica: id, p_fim: fim, p_valor: valor, p_motivo: motivo }),
    cancelarRenovacao: (id, motivo) => chamar('assinatura_cancelar', { p_clinica: id, p_motivo: motivo }),
    /** acao: pagar, isentar ou reabrir. */
    cobranca: (id, acao, dados) => chamar('cobranca_registrar', { p_cobranca: id, p_acao: acao, p_dados: dados }),
    /** Identificação fiscal, assinatura e dados cadastrais (só os enviados) de uma empresa que já existe. */
    salvarEmpresa: (id, dados) => chamar('empresa_salvar', { p_clinica: id, p_dados: dados }),
    /** Apaga de vez uma empresa que nunca foi usada, com os logins dela. O banco recusa as demais. */
    excluir: (id, { nome, motivo }) => chamar('empresa_excluir', { p_clinica: id, p_nome: nome, p_motivo: motivo }),
    /** Empresa, assinatura e administrador, tudo ou nada: o banco cria a empresa junto com a conta. */
    criarEmpresa: async (dados, { nome, email, senha }) => {
      const pedido = await chamar('empresa_preparar', { p_dados: dados, p_admin_nome: nome, p_admin_email: email });
      await cadastrarConta(email.trim().toLowerCase(), senha, { full_name: nome, empresa_pendente: pedido });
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

  /** Central de Integração: a chave do provedor só vai do navegador para o servidor, nunca volta. */
  integracoes: {
    /** Serviços ligados na empresa: 'ia', 'transcricao', 'whatsapp'. */
    ativas: async () => (shouldUseLocal() ? [] : chamar('integracoes_ativas')),
    consumo: async () => (shouldUseLocal() ? {} : chamar('integracoes_consumo')),
    salvarChave: (servico, { chave, chave2 }) => chamarServidor('integracoes', { acao: 'salvar_chave', servico, chave, chave2 }),
    removerChave: (servico) => chamarServidor('integracoes', { acao: 'remover_chave', servico }),
    /** { ok, mensagem } */
    testar: (servico) => chamarServidor('integracoes', { acao: 'testar', servico }),
    modelos: (servico) => chamarServidor('integracoes', { acao: 'modelos', servico }),
    enviarLembrete: (agendamento_id) => chamarServidor('whatsapp', { acao: 'lembrete', agendamento_id }),
  },

  /** Autorização para gravar a conversa e transcrição. O áudio e o texto são anexos do prontuário (PacienteArquivo). */
  gravacao: {
    /** A autorização em vigor do atendimento. Só quem gravou recebe. */
    daEvolucao: async (evolucao) => {
      const { data, error } = await supabase.from('sessao_gravacoes').select('*').eq('evolucao_id', evolucao).is('retirada_em', null).order('autorizado_em', { ascending: false }).limit(1);
      if (error) throw error;
      return data[0] || null;
    },
    autorizar: async (dados) => {
      const { data, error } = await supabase.from('sessao_gravacoes').insert(comClinica(dados)).select().single();
      if (error) throw explicarErro(error);
      return data;
    },
    /** O paciente voltou atrás: apaga os áudios desta autorização, e o banco apaga os registros e as transcrições. */
    retirar: async (id) => {
      const { data: audios, error: falha } = await supabase.from('paciente_arquivos').select('caminho').eq('gravacao_id', id);
      if (falha) throw explicarErro(falha);
      await Promise.all(audios.map((a) => base44.arquivos.remover(a.caminho)));
      const { data, error } = await supabase.from('sessao_gravacoes').update({ retirada_em: new Date().toISOString() }).eq('id', id).select('id');
      if (error) throw explicarErro(error);
      if (!data.length) throw new Error('Você não tem mais acesso a esta gravação.');
    },
    /** Transcreve um áudio já guardado no prontuário. O texto é guardado junto dele pelo servidor. */
    transcrever: async (arquivo) => {
      const link = await base44.arquivos.link(arquivo.caminho);
      const r = link && await fetch(link).catch(() => null);
      if (!r?.ok) throw new Error('O áudio não foi encontrado. Confira a conexão e tente de novo.');
      const corpo = new FormData();
      corpo.append('arquivo_id', arquivo.id);
      corpo.append('segundos', String(arquivo.segundos || 1));
      corpo.append('audio', new Blob([await r.arrayBuffer()], { type: arquivo.tipo }), 'audio');
      return (await chamarServidor('transcrever', corpo)).texto;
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
