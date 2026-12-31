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
4. **Lembretes:** a recepção abre o WhatsApp com a mensagem pronta, na Fila de Atendimento. Quem envia é a pessoa; o sistema marca só que o lembrete foi aberto.
5. **Atendimento:** histórico, registro, dentes, documentos e conclusão em uma tela. O rascunho é salvo sozinho e o paciente não o vê.
6. **Concluir:** só quem atendeu. Trava o registro, conclui a consulta e cria a cobrança, se houver valor e não houver pagamento, mensalidade ou pacote em vigor. Correção entra como **complemento**.
7. **Documentos:** o paciente só vê no portal os que o profissional liberar. Não há assinatura digital: a via oficial é a impressa e assinada.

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

## Geração de relatórios com IA (opcional)

Sem a chave configurada, o recurso fica desligado e nenhum dado sai do Supabase.

> Os termos da API do Gemini vedam o uso em prática clínica. Valide com o jurídico ou troque o fornecedor em `functions/gerar-relatorio/provedor.ts`.

```sh
supabase functions deploy gerar-relatorio --project-ref SEU_PROJETO
supabase secrets set GEMINI_API_KEY=... --project-ref SEU_PROJETO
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
