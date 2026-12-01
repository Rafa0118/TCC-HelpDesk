# API do iHelpy

O backend atende a recuperação de senha, gerenciamento administrativo de contas e armazenamento privado das fotos dos chamados. O Firebase Authentication valida a identidade; o Firestore continua sendo a fonte dos dados dos chamados e perfis. As fotos são enviadas ao bucket privado `chamados` do Supabase Storage. O frontend nunca recebe credenciais administrativas.

## Desenvolvimento local

1. Instale Node.js 22 ou superior e entre nesta pasta.
2. Copie `.env.example` para `.env`. SMTP é opcional e não bloqueia a inicialização.
3. Baixe uma chave de conta de serviço do projeto Firebase `helpdesktcc10` e salve-a como `serviceAccountKey.json` nesta pasta. Conceda somente as permissões necessárias para administrar o Firebase Authentication. Nunca envie essa chave ao Git.
4. Configure `SUPABASE_SECRET_KEY` no `backend/.env` com uma chave secreta atual do projeto Supabase. Não use nem reutilize qualquer chave que tenha sido compartilhada em mensagens; rotacione-a se já foi exposta. O arquivo `.env` e a chave Firebase são ignorados pelo Git.
5. No Supabase, crie/mantenha o bucket `chamados` como **privado**. Use uma chave `sb_secret_...` somente no backend. A aplicação usa Firebase Admin para as operações Storage; não precisa de policy SELECT pública nem de política Storage permissiva para estas chamadas.
6. No Firebase Console, adicione `localhost` aos domínios autorizados do Authentication.
7. Execute:

```powershell
npm install
npm test
npm start
```

Sirva a pasta `TCC-HelpDesk` na porta 5500 (por exemplo, com a extensão Live Server). A API local usa `http://localhost:3000`. Os testes são isolados e não enviam e-mails nem acessam o Firebase.

O backend valida o Firebase Admin antes de abrir a porta. A verificação SMTP ocorre em segundo plano; APIs e uploads continuam disponíveis mesmo se SMTP estiver ausente ou indisponível. As rotas de redefinição usam o envio nativo do Firebase Authentication e não dependem de SMTP. `GET /api/health` informa os estados do Firebase, SMTP e conectividade do Supabase sem retornar credenciais.

## Upload e visualização de fotografias

- `POST /api/storage/tickets/:ticketId/photo` recebe bytes JPEG, PNG ou WebP (até 5 MB), exige um Firebase ID Token válido e permite upload somente ao professor dono de um chamado já criado. O servidor escolhe o caminho `{uid}/{ticketId}/{uuid}.{ext}`; o cliente não escolhe bucket ou caminho.
- A aplicação salva somente `photoBucket` e `photoPath` no documento do Firestore após o upload. A atualização é transacional; se falhar, o backend tenta remover o objeto enviado. O chamado permanece criado caso o upload falhe.
- `GET /api/storage/tickets/:ticketId/photo` valida novamente o token, consulta o perfil e o chamado no Firestore e emite URL assinada válida por 5 minutos. Professores só acessam os próprios chamados; técnicos e direção podem acessar a fila institucional.
- `DELETE /api/admin/users/:uid` permite que somente um usuário autenticado com perfil `direcao` exclua uma conta. A API impede a exclusão da própria conta e da última conta de direção.
- `POST /api/admin/users/:uid/password-reset` permite que somente a direção solicite o envio de um link de redefinição. O backend valida o ID token e o perfil no Firestore, busca o e-mail pelo UID no Firebase Authentication, confirma que ele corresponde ao perfil e chama `accounts:sendOobCode` com `requestType: PASSWORD_RESET`. O SMTP não é usado nessa operação; UID/e-mail do corpo da requisição não autorizam o envio.
- A rota administrativa diferencia autenticação inválida (`401`), perfil sem autorização (`403`), destinatário inexistente (`404`), dependência externa indisponível (`503`) e erro interno/configuração inválida (`500`).
- A criação de contas fica restrita à função de gerenciamento da direção no painel; o formulário público de cadastro não cria contas.
- `js/core/photo-api.js` aponta por padrão para `http://localhost:3000`. Em produção, defina `window.HELPDESK_API_BASE_URL` para a URL HTTPS da API antes de carregar os scripts do painel.
- Fotos antigas salvas como URL no campo `photo` não são convertidas automaticamente. Novos uploads usam os campos privados `photoPath` e `photoBucket`.

## Publicação no Cloud Run

O repositório atualmente não declara Firebase Hosting nem outro serviço de backend. Publique esta pasta como serviço Node.js separado no Cloud Run. Em produção, use a conta de serviço associada ao Cloud Run (Application Default Credentials) em vez de copiar `serviceAccountKey.json` para a imagem. Se a API não estiver disponível, a página de recuperação usa o envio padrão do Firebase Authentication como alternativa; para manter o template SMTP personalizado, publique a API e configure `window.HELPDESK_API_BASE_URL`.

1. Habilite Cloud Run, Cloud Build e Secret Manager no projeto.
2. Crie `SUPABASE_SECRET_KEY` no Secret Manager e conceda à conta de serviço do Cloud Run acesso de leitura a esse segredo. Configure `SMTP_PASS` somente se for habilitar e-mail.
3. Associe ao Cloud Run uma conta de serviço com acesso ao Firebase Authentication e ao Firestore do projeto.
4. Cadastre o domínio real do frontend em Firebase Authentication > Configurações > Domínios autorizados. Use-o também em `FRONTEND_URL` e `CONTINUE_URL`.
5. A partir da pasta `backend`, publique com valores reais:

```powershell
gcloud run deploy ihelpy-backend `
  --source . `
  --region SUA_REGIAO `
  --service-account CONTA_DE_SERVICO_DO_CLOUD_RUN `
  --allow-unauthenticated `
  --set-env-vars "NODE_ENV=production,FIREBASE_PROJECT_ID=helpdesktcc10,FIREBASE_WEB_API_KEY=SUA_WEB_API_KEY,FRONTEND_URL=https://SEU_DOMINIO,CONTINUE_URL=https://SEU_DOMINIO/login.html,SUPABASE_URL=https://bnpwbswbkwcdhrhjzncl.supabase.co,SUPABASE_BUCKET=chamados" `
  --set-secrets "SUPABASE_SECRET_KEY=SUPABASE_SECRET_KEY:latest"
```

Não publique antes de substituir os valores de exemplo e configurar o segredo e as permissões. Depois do deploy, defina `window.HELPDESK_API_BASE_URL` para a URL HTTPS do serviço Cloud Run antes de carregar `js/core/photo-api.js` e `js/core/password-reset-api.js` no frontend, ou configure um proxy HTTPS no mesmo domínio para `/api`.

## Segurança e configuração

- `POST /api/recuperar-senha` usa a API nativa do Firebase Authentication; e-mails malformados recebem `400` e a resposta pública não confirma se a conta existe. A página de login usa `sendPasswordResetEmail(auth, email)` diretamente pelo SDK do Firebase.
- Configure `FIREBASE_WEB_API_KEY` no `backend/.env` e no ambiente do backend usando a Web API Key da aplicação web do projeto Firebase. Ela é usada pelo endpoint administrativo via `accounts:sendOobCode`; não é uma chave de conta de serviço e não deve ser confundida com credenciais administrativas.
- Para Gmail, use `SMTP_HOST=smtp.gmail.com`, porta `465` (TLS) ou `587` (STARTTLS), a mesma conta em `SMTP_USER` e `EMAIL_FROM`, e uma senha de app válida em `SMTP_PASS` (a conta precisa ter verificação em duas etapas). `SMTP_PASS` é somente configuração local; não a compartilhe nem a registre em logs. A falha de SMTP não impede a inicialização do backend; `/api/health` informa `unconfigured`, `unavailable` ou `connected`.
- O limite padrão é cinco solicitações por IP a cada 15 minutos. CORS aceita `FRONTEND_URL` e, opcionalmente, origens adicionais em `CORS_ORIGINS` separadas por vírgula.
- Erros de entrega SMTP são registrados com identificador de solicitação e código de erro, sem e-mail, link ou credencial. A resposta ao usuário permanece genérica.
- `GET /healthz` verifica se a API está disponível. `GET /api/health` informa os estados das dependências; SMTP e Supabase não bloqueiam a inicialização.
- As rotas de redefinição usam o serviço nativo do Firebase Authentication; a rota administrativa resolve o endereço pelo UID no Firebase Admin e o próprio destinatário conclui a redefinição.
