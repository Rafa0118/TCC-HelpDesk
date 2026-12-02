# Publicação do iHelpy

O frontend está na raiz do repositório (`TCC-HelpDesk/`); o backend Express é o diretório `backend/`. O Firebase Hosting publica os arquivos do frontend e encaminha `/api/**` ao serviço Cloud Run `ihelpy-backend`, na região `southamerica-east1`. O backend valida Firebase ID Tokens nas rotas privadas, usa Firebase Admin para Authentication/Firestore e mantém as fotografias no bucket privado `chamados` do Supabase Storage.

## Variáveis de ambiente

Obrigatórias para iniciar o backend:

- `FIREBASE_PROJECT_ID`: `helpdesktcc10`.
- `FRONTEND_URL`: origem HTTPS do site em produção (sem caminho).
- `CONTINUE_URL`: URL HTTPS permitida para concluir a redefinição de senha, normalmente `/login.html`.

Necessárias para funcionalidades específicas:

- `FIREBASE_WEB_API_KEY`: chave Web do Firebase, usada pelos endpoints de redefinição. Não é uma credencial administrativa; não a substitua pela chave de conta de serviço.
- `SUPABASE_URL`: URL do projeto Supabase.
- `SUPABASE_SECRET_KEY`: chave privada do Supabase, somente no backend.
- `SUPABASE_BUCKET`: nome do bucket privado; use `chamados`.

Opcionais:

- `PORT`: porta local; padrão `8080`. O Cloud Run define esta variável automaticamente. O `.env.example` usa `3000` para desenvolvimento local.
- `NODE_ENV`: configure `production` no Cloud Run.
- `FIREBASE_SERVICE_ACCOUNT_PATH`: caminho de credencial local; não configure no Cloud Run.
- `CORS_ORIGINS`: origens adicionais de desenvolvimento separadas por vírgula. Em produção com Hosting e rewrite de mesma origem normalmente não é necessário.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` e `EMAIL_FROM`: configuração SMTP opcional. A redefinição atual usa o fluxo do Firebase Authentication e não depende de SMTP.

`backend/.env.example` documenta os nomes sem conter credenciais. O `.env`, chaves privadas, `serviceAccountKey.json`, `node_modules`, logs e temporários são excluídos do Git, do contexto Docker e do pacote enviado ao Cloud Build pelo `backend/.gcloudignore`.

## Desenvolvimento local

1. Use Node.js 22 ou superior. A partir de `backend/`, copie `.env.example` para `.env` e preencha as configurações necessárias.
2. Salve a chave de serviço de desenvolvimento em `backend/serviceAccountKey.json`, ou indique outro caminho com `FIREBASE_SERVICE_ACCOUNT_PATH`. A chave não deve ser enviada ao Git.
3. Mantenha o bucket `chamados` privado no Supabase e configure `SUPABASE_SECRET_KEY` no `.env`.
4. Autorize `localhost` em Firebase Authentication > Configurações > Domínios autorizados.
5. Execute `npm.cmd install`, `npm.cmd test` e `npm.cmd start` no PowerShell. A API local atende em `http://localhost:3000` conforme `.env.example`.
6. Sirva a raiz do projeto na porta 5500. `js/core/api-config.js` usa `http://localhost:3000/api` em desenvolvimento e `https://<origem-do-site>/api` em produção. Não é necessário configurar `window.HELPDESK_API_BASE_URL` no Hosting; se definir esse override, informe a origem do backend ou a URL terminada em `/api` (o helper evita duplicar o prefixo).

Os testes automatizados usam dependências simuladas; eles não enviam e-mails nem gravam dados reais em Firebase ou Supabase.

## Configuração do Google Cloud

Confirme o projeto ativo e habilite as APIs:

```powershell
gcloud config set project helpdesktcc10
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com firestore.googleapis.com identitytoolkit.googleapis.com --project helpdesktcc10
```

Crie uma identidade de runtime dedicada para o Cloud Run. Estes comandos são instruções manuais; nenhum recurso é criado automaticamente pelo projeto:

```powershell
gcloud iam service-accounts create ihelpy-runtime --project helpdesktcc10 --display-name "iHelpy Cloud Run runtime"
gcloud projects add-iam-policy-binding helpdesktcc10 --member "serviceAccount:ihelpy-runtime@helpdesktcc10.iam.gserviceaccount.com" --role roles/firebaseauth.admin
gcloud projects add-iam-policy-binding helpdesktcc10 --member "serviceAccount:ihelpy-runtime@helpdesktcc10.iam.gserviceaccount.com" --role roles/datastore.user
```

Esses são os papéis mínimos adequados às operações atuais: Firebase Authentication Admin para consultar/remover contas e Datastore User para ler e atualizar documentos no Firestore. A conta que executa o deploy precisa também de permissões de deploy no Cloud Run/Cloud Build e `roles/iam.serviceAccountUser` sobre a conta de runtime. Isso é separado dos papéis da aplicação.

Em Firebase Authentication, autorize o domínio exato do Firebase Hosting (por exemplo, o domínio `web.app`) e confirme que `CONTINUE_URL` está nesse domínio. Use a URL real do projeto no Supabase. Não torne o bucket público nem altere suas políticas para publicar o backend.

## Secret Manager

Crie `SUPABASE_SECRET_KEY` no Secret Manager e carregue o valor da chave privada pela Google Cloud Console (Secret Manager > Add secret) ou por um arquivo local protegido que não esteja no repositório:

```powershell
gcloud secrets create SUPABASE_SECRET_KEY --replication-policy automatic --project helpdesktcc10
gcloud secrets versions add SUPABASE_SECRET_KEY --data-file "C:\caminho\local\seguro\supabase-secret.txt" --project helpdesktcc10
gcloud secrets add-iam-policy-binding SUPABASE_SECRET_KEY --member "serviceAccount:ihelpy-runtime@helpdesktcc10.iam.gserviceaccount.com" --role roles/secretmanager.secretAccessor --project helpdesktcc10
```

O arquivo local deve conter somente o segredo, ficar fora do repositório e ser removido com segurança depois do uso. Não inclua o valor em comandos, variáveis versionadas ou logs. Se configurar SMTP, crie também um segredo `SMTP_PASS` e conceda à mesma conta acesso somente a esse segredo; adicione `SMTP_PASS=SMTP_PASS:latest` em `--set-secrets`.

## Publicar o backend no Cloud Run

Substitua os valores indicados pela URL pública real do Hosting, pela chave Web do Firebase e pela URL do projeto Supabase. Execute no PowerShell, na pasta `backend/`, depois de configurar a conta de serviço e os segredos:

```powershell
gcloud run deploy ihelpy-backend `
  --project helpdesktcc10 `
  --source . `
  --region southamerica-east1 `
  --service-account ihelpy-runtime@helpdesktcc10.iam.gserviceaccount.com `
  --allow-unauthenticated `
  --set-env-vars "NODE_ENV=production,FIREBASE_PROJECT_ID=helpdesktcc10,FIREBASE_WEB_API_KEY=SUA_FIREBASE_WEB_API_KEY,FRONTEND_URL=https://SEU_DOMINIO_HOSTING,CONTINUE_URL=https://SEU_DOMINIO_HOSTING/login.html,SUPABASE_URL=https://SEU_PROJETO.supabase.co,SUPABASE_BUCKET=chamados" `
  --set-secrets "SUPABASE_SECRET_KEY=SUPABASE_SECRET_KEY:latest"
```

`--allow-unauthenticated` permite que o rewrite do Hosting chegue ao serviço. Ele não remove os controles das rotas: as operações administrativas e de fotografias continuam verificando o Firebase ID Token e o perfil no Firestore. O endpoint público de recuperação permanece limitado por taxa e não revela se uma conta existe. O backend usa Application Default Credentials no Cloud Run; não envie `serviceAccountKey.json`.

## Publicar o frontend no Firebase Hosting

O diretório `public` é `.` (raiz do projeto), que contém as páginas HTML, `css/`, `js/`, `img/` e `dashboard/`. `firebase.json` exclui `backend/`, arquivos de configuração/credenciais, testes e ferramentas, preserva a configuração Firestore/Storage existente e não adiciona fallback geral para `index.html`.

Execute na raiz do projeto:

```powershell
firebase deploy --only hosting --project helpdesktcc10
```

O rewrite `/api/**` usa o serviço `ihelpy-backend` na região `southamerica-east1`. Publique o backend antes do frontend. O alias Firebase existente também aponta para `helpdesktcc10`.

## Rotas, segurança e testes

- `GET /healthz` verifica a disponibilidade HTTP da aplicação; `GET /api/health` consulta o estado de Firebase, Firestore, SMTP e Supabase. Um estado geral `degraded` pode ocorrer se o SMTP opcional estiver ausente.
- `POST /api/storage/tickets/:ticketId/photo` aceita JPEG, PNG ou WebP de até 5 MB, exige token Firebase e permite upload ao professor dono do chamado.
- `GET /api/storage/tickets/:ticketId/photo` exige token, autoriza o dono (professor) ou os perfis técnico/direção e retorna uma URL assinada válida por cinco minutos.
- `POST /api/admin/users/:uid/password-reset` e `DELETE /api/admin/users/:uid` exigem token válido e perfil `direcao`.
- Fotos novas guardam somente `photoBucket` e `photoPath` no Firestore. O servidor verifica que o bucket continua privado e não expõe a chave Supabase ao frontend.

Execute os testes automatizados com `npm.cmd test` em `backend/` e a validação do frontend com `node tools/validate.js` na raiz. Eles validam fluxos simulados; uma verificação de produção de login real, escrita em chamados ou upload exige usuários e dados de teste autorizados, e deve ser feita após o deploy sem usar dados de produção.
