# Supabase do CliniCare

Teste sempre em um projeto separado antes de aplicar em produção.

1. **Banco:** execute `schema.sql` no SQL Editor (pode ser reexecutado). Ele também cria o bucket privado `uploads`.
2. **Cadastro:** ative *Confirm email* em Authentication > Providers > Email.
3. **Primeiro administrador:** comando comentado em `schema.sql` (procure por "PRIMEIRO ADMINISTRADOR").
4. **Arquivos:** em Storage > Policies, remova políticas antigas do bucket `uploads` que não sejam `uploads_select`, `uploads_insert` e `uploads_delete`.

## Empresas clientes

Um único banco atende todas as empresas que usam o CliniCare. Cada uma só vê os próprios dados: a trava fica no banco e vale até para administradores. Para incluir uma empresa:

1. O Super Admin abre **Empresas Clientes > Nova empresa** e informa razão social, CNPJ, assinatura (plano, valor e validade) e o administrador.
   A empresa, a assinatura e a conta do administrador são criadas juntas: se algo falhar (e-mail que já tem conta, CNPJ repetido), nada é gravado.
2. O administrador entra, troca a senha, completa **Minha Empresa** e cadastra perfis, usuários e profissionais.

Cada conta (e-mail) pertence a uma única empresa. **Suspender** bloqueia o acesso da equipe sem apagar nada.

Razão social, CNPJ e assinatura só o Super Admin altera. O administrador os vê em **Minha Empresa**. Ele é avisado no topo do sistema com 90, 60 e 30 dias de antecedência e, depois, toda semana. A partir do dia seguinte ao fim da validade, a empresa inteira perde o acesso, sem perder dados; renovar a validade em **Empresas Clientes > Renovar** libera na hora. Empresa sem assinatura cadastrada não é bloqueada.

### Assinaturas

- **Painel de Assinaturas:** receita, recebido, atrasos, vencimentos e movimentações de todas as empresas.
- **Empresas Clientes > Gerenciar:** renovar, não renovar, suspender, registrar pagamentos e ver o histórico, que ninguém altera.
- **Alterar:** cadastro completo e assinatura. Mudança de nome, razão social, CNPJ ou contrato exige motivo.
- **Arquivar:** para cliente que saiu. Bloqueia o acesso e tira a empresa da lista e dos totais do painel (o que ela já pagou continua contando). Tudo fica guardado, e **Restaurar** devolve o acesso.
- **Excluir:** só para empresa cadastrada por engano ou para teste. Apaga tudo, inclusive os logins, e registra na auditoria da Administradora. O banco recusa se houver paciente, atendimento, pagamento ou qualquer outro uso.
- As cobranças nascem do valor, do ciclo e da validade. As futuras em aberto são refeitas quando o contrato muda. O controle é manual: não há integração com banco. Atraso não bloqueia; o que bloqueia é o fim da validade.
- O limite de usuários conta a equipe ativa, sem os pacientes. Reduzi-lo não tira ninguém; só impede novas entradas.

### Quem atende o paciente

- **No cadastro:** o profissional já vem escolhido como quem atende; pode compartilhar, passar a outro ou não deixar ninguém. A recepção e o administrador escolhem qualquer profissional.
- **Sem profissional:** o paciente é livre e qualquer profissional da clínica atende e vê o prontuário. Continua livre mesmo com consultas marcadas, até alguém da recepção ou o administrador escolher um profissional no cadastro.
- **Na agenda:** o profissional também já vem escolhido. Consulta sem profissional aparece só para quem tem acesso ao paciente; quem inicia o atendimento assume a consulta.
- Profissional que agenda com um colega compartilha o paciente com ele, se for quem atende.
- Excluir o último profissional não torna o paciente livre: ele fica visível só para quem vê todos.

### Fila de atendimento e painel da TV

1. **Salas:** a recepção ou o administrador cadastra em **Agenda & Consultas > Fila de Atendimento > Salas**. Sem sala não há chamada.
2. **TV:** em **Usuários**, crie uma conta com o perfil **Painel de Chamada** e entre com ela no navegador da TV. Ela só abre o painel. Clique em **Ligar som e tela cheia** sempre que a página for recarregada: os navegadores exigem um clique. A conta conta no limite de usuários da assinatura.
3. **Chegada:** botão **Chegou** para quem tem consulta hoje, ou **Chegada no balcão** para os demais, que ganham uma consulta na hora. Quem tem 60 anos ou mais já vem como prioritário.
4. **Chamada:** o profissional escolhe a sala e clica em **Chamar**. Só chama os seus pacientes e os de "Qualquer profissional", que passam a ser dele.

- O painel mostra nome completo, prioridade, sala e profissional. O motivo da prioridade não é gravado.
- Quem entra em atendimento sai da TV um minuto depois da chamada; quem não aparece, depois de 15 minutos, mas continua na fila da equipe.
- Atender, concluir, cancelar, marcar falta ou transferir pela agenda também atualiza a fila.
- O nome só é falado se o aparelho tiver uma voz em português instalada. As vozes on-line não são usadas porque enviariam o nome do paciente para outra empresa. Sem voz, toca só o sinal.

### Da agenda ao documento

1. **Horários:** em **Agenda & Consultas > Horários de Atendimento**, cadastre os dias e horas de cada profissional. Marque **Abrir no portal** só nos períodos que o paciente pode marcar sozinho. Folgas, férias e feriados entram em **Bloquear agenda** e não desmarcam o que já existe.
2. **Conflito:** o banco recusa duas consultas do mesmo profissional no mesmo horário. **Encaixe** libera, e fica marcado na consulta. Consulta sem profissional não ocupa horário.
3. **Portal:** o paciente com login marca, confirma, remarca e cancela. Mudanças só até 24 horas antes; no máximo 3 consultas em aberto marcadas por ele, com 2 horas de antecedência e até 60 dias à frente. Escolher o profissional dá a ele acesso ao prontuário. O valor vem de **Valor da consulta** no cadastro do paciente; vazio, não há cobrança automática.
4. **Lembretes:** na Fila de Atendimento, a recepção abre o WhatsApp com a mensagem pronta ou, com o serviço ativo na Central de Integração, usa **Enviar lembrete**. Também podem sair sozinhos.
5. **Atendimento:** histórico, registro, dentes, documentos e conclusão em uma tela. O rascunho é salvo sozinho e o paciente não o vê.
6. **Concluir:** só quem atendeu. Trava o registro, conclui a consulta e cria a cobrança, se houver valor e não houver pagamento, mensalidade ou pacote em vigor. Correção entra como **complemento**.
7. **Documentos:** o paciente só vê no portal os que o profissional liberar. A via oficial é a impressa e assinada ou o PDF assinado digitalmente, anexado em **Anexar assinado**. O PDF anexado não pode ser trocado nem apagado.

O endereço de e-mail identifica o paciente no portal. Mantenha **Confirm email** ligado em *Authentication > Providers > Email*, ou outra pessoa pode criar a conta com o e-mail dele.

### Especialidades

- **Especialidades** (menu Equipe & Estrutura): cada empresa começa com uma cópia da lista e dos modelos iniciais e altera a sua. Só administradores alteram; para liberar outro perfil, dê a permissão **Gerenciar Especialidades**.
- **Tipos:** dizem onde o modelo aparece (anamnese, atendimento ou documento). Tipo com modelos pode ser renomeado ou desativado, não excluído.
- Os modelos iniciais são pontos de partida: o responsável técnico de cada área deve revisá-los antes do uso.
- A ficha respondida e o documento emitido guardam uma cópia: mudar o modelo não altera o que já foi feito. Documento não se edita nem se apaga: cancela-se, com motivo.
- **Mapa dos dentes:** aparece no prontuário para as especialidades com "Usa o mapa dos dentes". Cada marcação fica no histórico; erro se corrige anulando, com motivo.
- Para mudar a lista inicial, edite `src/lib/modulos/modelos-iniciais.js` e rode `node scripts/gerar-modelos-iniciais.mjs`. Empresas novas já recebem; as outras usam **Modelos > Incluir modelos padrão**, que só acrescenta o que falta.
- Cada modelo mostra a **base normativa** (resolução do conselho ou prática de mercado). Quando a norma mudar, revise os modelos ligados a ela.

### Administradora e Super Admin

A Administradora é a empresa dona do CliniCare. Os administradores dela são os Super Admins. Para criá-la, uma única vez:

1. Crie a conta em Authentication > Users, com um e-mail cuja caixa postal seja sua: quem recebe os e-mails pode redefinir a senha.
2. No SQL Editor: `select public.criar_administradora('Nome', 'email-do-super-admin');`

Outros Super Admins são criados em **Usuários**, dentro da Administradora, com o perfil Administrador.

O Super Admin entra em uma empresa por vez, com acesso total por até 8 horas. Entrada, saída e alterações ficam na auditoria da empresa; a simples leitura de um registro, não.

Com mais de uma empresa cliente, comandos de inclusão no SQL Editor precisam informar `clinica_id`.

## Redefinir a senha de outra pessoa

Em **Usuários**, o administrador da empresa redefine a senha da equipe; o Super Admin, a de qualquer pessoa da empresa em que entrou, inclusive o administrador. Publique a função, sem desligar a verificação de JWT (ela não precisa de segredos):

```sh
supabase functions deploy redefinir-senha --project-ref SEU_PROJETO
```

## Central de Integração (IA, WhatsApp e assinatura)

Cada empresa escolhe os provedores, guarda as chaves e define os limites em **Segurança & Acessos > Central de Integração** (permissão **Gerenciar Integrações**). O contrato e a conta com o provedor são da empresa.

Publique uma única vez, sem desligar a verificação de JWT:

```sh
supabase secrets set INTEGRACOES_CHAVE="$(openssl rand -base64 32)" INTEGRACOES_AGENDADOR="$(openssl rand -hex 32)" --project-ref SEU_PROJETO
supabase functions deploy integracoes gerar-relatorio transcrever whatsapp --project-ref SEU_PROJETO
```

`INTEGRACOES_CHAVE` cifra as chaves de todas as empresas. Se for trocada ou perdida, todas precisam cadastrar as chaves de novo. Guarde uma cópia fora do Supabase.

- **Chaves:** ficam cifradas em `integracao_segredos`, que o navegador não lê. A tela mostra só os 4 últimos caracteres. Trocar o provedor ou o endereço apaga a chave.
- **IA:** Anthropic, OpenAI, Gemini ou outro compatível com o formato da OpenAI. O limite mensal é da empresa e, se quiser, de cada usuário. Cada pedido separa antes o máximo que pode gastar (texto enviado + tamanho máximo da resposta), por isso pode ser recusado um pouco antes de chegar ao limite; depois vale o gasto informado pelo provedor. Pedido sem retorno continua contando pelo máximo.
- **Transcrição da sessão:** OpenAI, Groq ou outro compatível com `/audio/transcriptions` da OpenAI. O limite é em minutos. O navegador envia trechos de 5 minutos, um por vez; o áudio passa pela memória da função `transcrever` e não é guardado. Sem autorização registrada em `sessao_gravacoes` (vale 12 horas), nada é transcrito. Só quem gravou lê a transcrição, que é apagada ao concluir o atendimento ou se o paciente retirar a autorização. O aviso de gravação e uso de IA fica em `evolucoes.apoio_ia`, escrito pelo banco.
- **WhatsApp:** Meta, Twilio, 360dialog ou Z-API. O modelo aprovado precisa ter 4 variáveis, na ordem mostrada na tela. Não há recebimento de respostas.
- **Assinatura:** o profissional assina o PDF fora do sistema e anexa em **Documentos**. O sistema não confere a assinatura. Os provedores já podem ser cadastrados, mas o envio por dentro do sistema ainda não existe.
- **Uso dos dados:** ativar exige confirmar, em nome da empresa, que o contrato permite dados de saúde. Nome e data ficam gravados. Os termos da API do Gemini vedam o uso em prática clínica.

### Lembretes automáticos

O banco chama a função de hora em hora; ela envia o que cada empresa programou. Ative as extensões `pg_cron` e `pg_net` e guarde os dois valores no Vault, para não ficarem à vista no agendamento:

```sql
select vault.create_secret('VALOR_DE_INTEGRACOES_AGENDADOR', 'integracoes_agendador');
select vault.create_secret('CHAVE_ANON_DO_PROJETO', 'integracoes_anon');
select cron.schedule('lembretes-whatsapp', '5 * * * *', $$
  select net.http_post(
    url := 'https://SEU_PROJETO.supabase.co/functions/v1/whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'integracoes_anon'),
      'x-agendador', (select decrypted_secret from vault.decrypted_secrets where name = 'integracoes_agendador')),
    body := '{"acao":"automatico"}'::jsonb, timeout_milliseconds := 120000);
$$);
```

## Clinic Mail (opcional)

Mostra o Gmail de cada pessoa dentro do CliniCare. Sem a configuração, a tela avisa e nada é acessado.

1. No Google Cloud, ative a **Gmail API** e crie um cliente OAuth do tipo *Aplicativo da Web*.
2. Em *URIs de redirecionamento autorizados*, cadastre `https://SEU_DOMINIO/ClinicMail`, igual ao valor de `CLINIC_MAIL_RETORNO`.
3. Na tela de consentimento, inclua o escopo `https://www.googleapis.com/auth/gmail.modify`. Ele é restrito: com Google Workspace, use o tipo *Interno*; com contas Gmail comuns, o Google exige verificação do aplicativo.
4. Publique a função, sem desligar a verificação de JWT:

```sh
supabase functions deploy clinic-mail --project-ref SEU_PROJETO
supabase secrets set GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... \
  CLINIC_MAIL_RETORNO=https://SEU_DOMINIO/ClinicMail \
  CLINIC_MAIL_CHAVE="$(openssl rand -base64 32)" --project-ref SEU_PROJETO
```

Cada pessoa só conecta a conta Google com o mesmo e-mail do login. O token fica cifrado em `google_conexoes`, que o navegador não lê. Trocar `CLINIC_MAIL_CHAVE` obriga todos a conectar de novo.

Nunca use o prefixo `VITE_` em segredos: tudo que começa com `VITE_` pode ir para o navegador.
