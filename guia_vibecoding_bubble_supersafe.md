# Guia: Vibecoding no Bubble com HTML/JS Local

Crie paginas completas em HTML/CSS/JS no seu editor local e suba para o Bubble via Data API. O Bubble serve as paginas, a autenticacao e feita pelo Bubble com Toolbox, e chamadas a API passam por um proxy no Supabase para proteger o token.

---

## Como funciona

```
Seu editor (VS Code, Cursor, etc.)
    |
    | 1. Cria/edita pagina.html (HTML + CSS + JS inline)
    v
Script deploy.mjs
    |
    | 2. Envia o HTML para a tabela "paginas" do Bubble via Data API
    v
Bubble
    |
    | 3. Pagina do Bubble exibe o HTML via elemento HTML
    | 4. Autenticacao via Toolbox (login/signup nativos do Bubble)
    | 5. Chamadas a API passam pelo proxy (Supabase Edge Function)
    v
Usuario final ve a pagina funcionando
```

---

## Estrutura do projeto

```
projeto/
├── pages/
│   ├── login.html
│   ├── dashboard.html
│   ├── clientes.html
│   ├── create_page.mjs       # Cria registro na tabela "paginas" do Bubble
│   └── deploy.mjs            # Atualiza HTML no Bubble
├── supabase/
│   └── functions/
│       └── bubble-proxy/
│           └── index.ts       # Proxy para esconder BUBBLE_API_TOKEN
├── .env                       # NUNCA commitar
└── .gitignore
```

---

## Passo 1: Configurar o Bubble (uma vez)

### Criar tabela "paginas"

No editor do Bubble, va em **Data > Data types** e crie o tipo `paginas` com:

| Campo | Tipo |
|---|---|
| `pagina` | text |
| `html` | text |

### Criar paginas no Bubble

Para cada rota da sua aplicacao (login, dashboard, clientes, etc.):

1. Crie uma **pagina no Bubble** com o mesmo nome
2. Adicione um **elemento HTML** na pagina
3. No conteudo do elemento, use a expressao dinamica:

```
Do a search for paginas where pagina = "dashboard" -> first item's html
```

Isso faz o Bubble renderizar o HTML que voce sobe via API.

### Habilitar a Data API

Em **Settings > API**:
- Habilite a Data API
- Marque o tipo `paginas` como acessivel
- Exponha os campos `pagina` e `html`

---

## Passo 2: Criar paginas HTML localmente

Cada pagina e um arquivo `.html` completo com CSS e JS inline. Exemplo minimo:

```html
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Dashboard</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: system-ui, sans-serif; background: #f5f5f5; }
    .container { max-width: 1200px; margin: 0 auto; padding: 20px; }
    .card { background: white; border-radius: 8px; padding: 20px; margin-bottom: 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <h1>Dashboard</h1>
      <div id="content">Carregando...</div>
    </div>
  </div>

  <script>
    var EDGE_FN_URL = 'https://SEU-PROJECT.supabase.co/functions/v1/bubble-proxy';
    var PROXY_KEY = 'sua_proxy_key';

    function api(action, type, opts) {
      opts = opts || {};
      return fetch(EDGE_FN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proxy_key: PROXY_KEY,
          action: action,
          type: type,
          id: opts.id || null,
          data: opts.data || null,
          constraints: opts.constraints || null,
          limit: opts.limit || null
        })
      }).then(function(r) { return r.json(); });
    }

    // Exemplo: carregar dados
    api('list', 'produto', { limit: 50 }).then(function(res) {
      var items = res.response.results;
      document.getElementById('content').innerHTML = items.map(function(p) {
        return '<p>' + p.nome + '</p>';
      }).join('');
    });
  </script>
</body>
</html>
```

> **Regra importante:** Toda chamada `fetch()` vai para o proxy (Edge Function), nunca direto para a API do Bubble. Isso protege o `BUBBLE_API_TOKEN`.

---

## Passo 3: Navegacao entre paginas

Use esta funcao para gerar URLs que funcionam tanto local quanto no Bubble:

```javascript
function bubbleUrl(page) {
  if (window.location.protocol === 'file:' || window.location.hostname === 'localhost')
    return page + '.html';
  var ref = document.referrer || '';
  if (ref.includes('/version-test'))
    return '/version-test/' + page;
  return '/' + page;
}
```

Links usam `target="_top"` para sair do iframe do Bubble:

```html
<a href="/dashboard" target="_top">Dashboard</a>
<a href="/clientes" target="_top">Clientes</a>
```

---

## Passo 4: Script para criar registro de pagina

O `create_page.mjs` cria o registro inicial na tabela `paginas` do Bubble:

```javascript
// pages/create_page.mjs
import 'dotenv/config';
import fs from 'fs';

const BUBBLE_APP = process.env.BUBBLE_APP_URL;
const TOKEN = process.env.BUBBLE_API_TOKEN;

const pageName = process.argv[2];
const htmlFile = process.argv[3];

if (!pageName || !htmlFile) {
  console.log('Uso: node pages/create_page.mjs nome_pagina ./pages/nome_pagina.html');
  process.exit(1);
}

const html = fs.readFileSync(htmlFile, 'utf-8');

const res = await fetch(`${BUBBLE_APP}/api/1.1/obj/paginas`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${TOKEN}`
  },
  body: JSON.stringify({ pagina: pageName, html: html })
});

const data = await res.json();
console.log('Registro criado. ID:', data.id);
console.log('Use este ID no deploy.mjs para atualizar.');
```

**Uso:**

```bash
node pages/create_page.mjs dashboard ./pages/dashboard.html
```

---

## Passo 5: Script de deploy (atualizar HTML)

O `deploy.mjs` atualiza o HTML de uma pagina ja existente no Bubble:

```javascript
// pages/deploy.mjs
import 'dotenv/config';
import fs from 'fs';

const BUBBLE_APP = process.env.BUBBLE_APP_URL;
const TOKEN = process.env.BUBBLE_API_TOKEN;

const action = process.argv[2];   // "update"
const pageName = process.argv[3]; // nome da pagina
const htmlFile = process.argv[4]; // caminho do HTML
const recordId = process.argv[5]; // ID do registro no Bubble

if (action !== 'update' || !pageName || !htmlFile || !recordId) {
  console.log('Uso: node pages/deploy.mjs update nome_pagina ./pages/nome_pagina.html ID_REGISTRO');
  process.exit(1);
}

const html = fs.readFileSync(htmlFile, 'utf-8');

const res = await fetch(`${BUBBLE_APP}/api/1.1/obj/paginas/${recordId}`, {
  method: 'PATCH',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${TOKEN}`
  },
  body: JSON.stringify({ html: html })
});

if (res.ok) {
  console.log(`Pagina "${pageName}" atualizada com sucesso.`);
} else {
  console.log('Erro:', await res.text());
}
```

**Uso:**

```bash
node pages/deploy.mjs update dashboard ./pages/dashboard.html 1234567890x
```

---

## Passo 6: Testar e iterar

### Teste local

Abra o HTML direto no navegador (`file://` ou `localhost`). As chamadas ao proxy funcionam normalmente — a Edge Function responde a qualquer origem listada em `ALLOWED_ORIGINS`.

### Deploy para o Bubble

```bash
# Primeira vez — cria o registro
node pages/create_page.mjs dashboard ./pages/dashboard.html

# Atualizacoes — usa o ID retornado
node pages/deploy.mjs update dashboard ./pages/dashboard.html ID_REGISTRO
```

### Ver no Bubble

Acesse `https://SEU-APP.bubbleapps.io/version-test/dashboard` e a pagina reflete o HTML que voce subiu.

---

## Ciclo rapido de desenvolvimento

1. Edite o HTML no seu editor local
2. Rode `node pages/deploy.mjs update ...`
3. F5 no Bubble — pronto

Nao precisa mexer no editor visual do Bubble. Todo o frontend e controlado pelo HTML que voce sobe.

---

## Proxy no Supabase (protecao do token)

As chamadas `fetch()` do frontend nao vao direto para a API do Bubble. Elas passam por uma **Supabase Edge Function** que funciona como proxy:

1. O frontend envia a requisicao com uma `PROXY_KEY` para a Edge Function
2. A Edge Function valida a origem e a key
3. Anexa o `BUBBLE_API_TOKEN` real (armazenado nos Secrets do Supabase)
4. Repassa a requisicao ao Bubble e retorna a resposta

O codigo completo da Edge Function e os passos de configuracao estao em `supabase/functions/bubble-proxy/index.ts`.

### Setup rapido do proxy

```bash
# Configurar secrets
npx supabase secrets set BUBBLE_API_TOKEN="seu_token"
npx supabase secrets set PROXY_KEY="chave_aleatoria"
npx supabase secrets set BUBBLE_APP_URL="https://SEU-APP.bubbleapps.io/version-test"

# Deploy
npx supabase functions deploy bubble-proxy --no-verify-jwt
```

---

## Arquivo .env

```
BUBBLE_API_TOKEN=seu_token_aqui
BUBBLE_APP_URL=https://SEU-APP.bubbleapps.io/version-test
```

> Este arquivo e usado apenas pelos scripts locais (`create_page.mjs` e `deploy.mjs`). Nunca commitar — deve estar no `.gitignore`.

---

## Checklist para nova pagina

- [ ] Criar `pages/nome.html` com HTML + CSS + JS inline
- [ ] Configurar `EDGE_FN_URL` e `PROXY_KEY` no script (chamadas via proxy)
- [ ] Testar localmente no navegador
- [ ] Criar registro no Bubble: `node pages/create_page.mjs nome ./pages/nome.html`
- [ ] Anotar o ID retornado
- [ ] Criar pagina no Bubble com elemento HTML apontando para `paginas where pagina = "nome"`
- [ ] Deploy: `node pages/deploy.mjs update nome ./pages/nome.html ID`
- [ ] Testar no Bubble (version-test)

---

## Problemas comuns

| Sintoma | Causa provavel | Solucao |
|---|---|---|
| HTML nao aparece no Bubble | Elemento HTML nao esta com a expressao dinamica correta | Verificar `Do a search for paginas where pagina = "nome"` |
| Pagina em branco | Registro na tabela `paginas` nao existe | Rodar `create_page.mjs` primeiro |
| HTML antigo aparecendo | Deploy nao foi feito ou ID errado | Verificar ID no `deploy.mjs` |
| 403 no proxy | Origem nao esta em `ALLOWED_ORIGINS` | Adicionar dominio na Edge Function |
| CORS error | Preflight falhando na Edge Function | Verificar `corsHeaders()` |
| Links nao funcionam | Faltou `target="_top"` | Adicionar nos links para sair do iframe |
