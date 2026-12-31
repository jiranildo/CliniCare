/** Quem atende o paciente. Quem garante a regra é definir_equipe_do_paciente em supabase/schema.sql. */
export const QUALQUER_PROFISSIONAL = 'Qualquer profissional';

const tem = (pessoa, codigo) => Boolean(pessoa?.permissions?.includes(codigo));

/** Atende pacientes e não enxerga todos (recepção e diretoria enxergam). */
export const ehProfissional = (pessoa) => tem(pessoa, 'prontuarios.manage') && !tem(pessoa, 'pacientes.view_all');

/** O profissional já vem escolhido; o administrador, só se também tiver especialidade. */
export const profissionalInicial = (pessoa) =>
  ehProfissional(pessoa) || (tem(pessoa, 'prontuarios.manage') && pessoa.especialidades?.length) ? pessoa.id : '';

export function podeDefinirEquipe(pessoa, paciente, acessos) {
  if (tem(pessoa, 'pacientes.acessos.manage')) return true;
  if (!tem(pessoa, 'pacientes.manage')) return false;
  if (!paciente?.id || tem(pessoa, 'pacientes.view_all')) return true;
  const atendem = acessos.filter((a) => a.tipo === 'atendimento');
  return paciente.criado_por === pessoa.id
    && atendem.some((a) => a.profissional_id === pessoa.id)
    && atendem.every((a) => a.concedido_por === pessoa.id);
}

/** Quem inicia uma consulta sem profissional passa a ser o profissional dela. */
export const assumirConsulta = (pessoa, agendamento) =>
  !agendamento.profissional_id && tem(pessoa, 'prontuarios.manage') ? { profissional_id: pessoa.id, profissional_nome: pessoa.full_name } : {};
