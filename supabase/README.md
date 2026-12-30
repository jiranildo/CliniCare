# Supabase do CliniCare

Teste sempre em um projeto separado antes de aplicar em produção.

1. **Banco:** execute `schema.sql` no SQL Editor (pode ser reexecutado). Ele também cria o bucket privado `uploads`.
2. **Cadastro:** ative *Confirm email* em Authentication > Providers > Email.
3. **Primeiro administrador:** comando comentado em `schema.sql` (procure por "PRIMEIRO ADMINISTRADOR").
4. **Arquivos:** em Storage > Policies, remova políticas antigas do bucket `uploads` que não sejam `uploads_select`, `uploads_insert` e `uploads_delete`.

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
