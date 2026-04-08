# Guia Definitivo: Vibecoding no Bubble com Seguranca Real

Este guia mostra como criar aplicacoes no Bubble usando HTML/JS local com deploy instantaneo, **protegendo credenciais de API** com Supabase Edge Functions como proxy seguro e autenticacao em camadas.

---

## O Problema

Quando injetamos HTML/JS customizado no Bubble e chamamos a Data API ou Workflow API via `fetch()` no frontend, o **`BUBBLE_API_TOKEN`** fica exposto no codigo-fonte (DevTools > Sources/Network). Qualquer pessoa pode copiar esse token e acessar sua API diretamente.

**O que um atacante consegue com o token exposto:**
- Ler, criar, alterar e deletar registros via Data API
- Disparar workflows via Workflow API
- Enumerar a estrutura das suas tabelas

---

## A Solucao: Arquitetura em 3 Camadas

```
Navegador (HTML no Bubble)
    |
    | 1. Envia: session_token + PROXY_KEY
    v
Supabase Edge Function (proxy)
    |
    | 2. Valida origem, PROXY_KEY e session_token
    | 3. Anexa BUBBLE_API_TOKEN (server-side)
    v
Bubble Data/Workflow API
    |
    | 4. Privacy Rules filtram dados por usuario
    v
Resposta -> Edge Function -> Navegador
```

### As 3 camadas de defesa

| Camada | O que protege | Onde configura |
|---|---|---|
| **1. Supabase Edge Function** | Esconde o BUBBLE_API_TOKEN do frontend | `supabase/functions/bubble-proxy/index.ts` |
| **2. Autenticacao do usuario** | Garante que so usuarios logados acessam a API | Session token validado na Edge Function |
| **3. Privacy Rules do Bubble** | Cada usuario so ve seus proprios dados | Data > Privacy no editor do Bubble |

> **Nenhuma camada sozinha e suficiente.** A seguranca vem da combinacao das tres.

---

## Camada 1: Supabase Edge Function (Proxy)

### O que a Edge Function faz

1. Recebe a requisicao do frontend
2. Valida o header `Origin` (dominio do Bubble)
3. Valida a `PROXY_KEY`
4. Valida o `session_token` do usuario contra o Bubble
5. Anexa o `BUBBLE_API_TOKEN` verdadeiro (armazenado nos Secrets do Supabase)
6. Repassa a requisicao ao Bubble
7. Retorna os dados ao frontend

### Estrutura da Edge Function

```typescript
// supabase/functions/bubble-proxy/index.ts
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

const BUBBLE_API_TOKEN = Deno.env.get("BUBBLE_API_TOKEN")!;
const PROXY_KEY = Deno.env.get("PROXY_KEY")!;
const BUBBLE_APP = Deno.env.get("BUBBLE_APP_URL")!;

// Dominios permitidos (ajuste para os seus)
const ALLOWED_ORIGINS = [
  "https://SEU-APP.bubbleapps.io",
  "https://SEU-DOMINIO-CUSTOMIZADO.com",
];

serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";

  // --- CORS preflight ---
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders(origin),
    });
  }

  try {
    // 1. Validar origem
    if (!ALLOWED_ORIGINS.includes(origin)) {
      return jsonError("Origem nao permitida", 403, origin);
    }

    const body = await req.json();

    // 2. Validar PROXY_KEY
    if (body.proxy_key !== PROXY_KEY) {
      return jsonError("Proxy key invalida", 401, origin);
    }

    // 3. Validar session_token do usuario
    if (!body.session_token) {
      return jsonError("Session token obrigatorio", 401, origin);
    }

    const userValid = await validateBubbleSession(body.session_token);
    if (!userValid) {
      return jsonError("Sessao invalida ou expirada", 401, origin);
    }

    // 4. Montar e repassar requisicao ao Bubble
    const { action, type, data, id, constraints, limit, cursor, sort_field, descending } = body;
    const result = await callBubbleAPI({ action, type, data, id, constraints, limit, cursor, sort_field, descending });

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
    });

  } catch (err) {
    return jsonError("Erro interno: " + err.message, 500, origin);
  }
});

// --- Funcoes auxiliares ---

async function validateBubbleSession(sessionToken: string): Promise<boolean> {
  // Valida o token de sessao contra o Bubble
  // O endpoint /api/1.1/obj/user retorna o usuario se o token for valido
  const res = await fetch(`${BUBBLE_APP}/api/1.1/obj/user`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  return res.ok;
}

async function callBubbleAPI(params: any): Promise<any> {
  const { action, type, data, id, constraints, limit, cursor, sort_field, descending } = params;

  let url = `${BUBBLE_APP}/api/1.1/obj/${type}`;
  let method = "GET";
  let body: string | null = null;

  switch (action) {
    case "get":
      url += `/${id}`;
      break;
    case "create":
      method = "POST";
      body = JSON.stringify(data);
      break;
    case "update":
      method = "PATCH";
      url += `/${id}`;
      body = JSON.stringify(data);
      break;
    case "delete":
      method = "DELETE";
      url += `/${id}`;
      break;
    case "list": {
      const qs: string[] = [];
      if (limit) qs.push(`limit=${limit}`);
      if (cursor) qs.push(`cursor=${cursor}`);
      if (sort_field) qs.push(`sort_field=${sort_field}`);
      if (descending) qs.push(`descending=${descending}`);
      if (constraints) qs.push(`constraints=${encodeURIComponent(JSON.stringify(constraints))}`);
      if (qs.length) url += `?${qs.join("&")}`;
      break;
    }
  }

  const headers: Record<string, string> = { Authorization: `Bearer ${BUBBLE_API_TOKEN}` };
  if (body) headers["Content-Type"] = "application/json";

  const res = await fetch(url, { method, headers, body });
  return res.json();
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function jsonError(msg: string, status: number, origin: string): Response {
  return new Response(JSON.stringify({ error: msg }), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}
```

### Configurar Secrets no Supabase

```bash
npx supabase secrets set BUBBLE_API_TOKEN="seu_token_aqui"
npx supabase secrets set PROXY_KEY="chave_aleatoria_longa_aqui"
npx supabase secrets set BUBBLE_APP_URL="https://SEU-APP.bubbleapps.io/version-test"
```

Para gerar uma PROXY_KEY forte:

```bash
openssl rand -hex 32
```

### Deploy da Edge Function

```bash
npx supabase functions deploy bubble-proxy --no-verify-jwt
```

> **Sobre `--no-verify-jwt`:** Esta flag desabilita a verificacao automatica de JWT do Supabase. Usamos isso porque o frontend roda dentro de um iframe do Bubble (origin `null`) e nao tem como obter um JWT do Supabase. A seguranca e garantida pela validacao manual de origem + PROXY_KEY + session_token dentro da propria funcao.

---

## Camada 2: Autenticacao do Usuario

### Como funciona

1. O usuario faz login via Bubble Workflow API (`/api/1.1/wf/login`)
2. O Bubble retorna um `token` de sessao
3. Esse token e salvo no `localStorage` do iframe
4. Toda requisicao ao proxy envia esse token
5. A Edge Function valida o token contra o Bubble antes de processar

### Login no frontend

```javascript
function doLogin() {
  var email = document.getElementById('email').value.trim();
  var password = document.getElementById('password').value;

  fetch(BUBBLE_APP + '/api/1.1/wf/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email, password: password })
  })
  .then(function(r) { return r.json(); })
  .then(function(data) {
    if (data.response && data.response.token) {
      localStorage.setItem('session_token', data.response.token);
      localStorage.setItem('user_id', data.response.user_id);
      window.top.location.href = bubbleUrl('dashboard');
    } else {
      showToast('Email ou senha incorretos', 'error');
    }
  })
  .catch(function() {
    showToast('Erro ao conectar', 'error');
  });
}
```

> **Nota:** O login ainda vai direto ao Bubble (sem proxy) porque e o momento em que obtemos o session_token. O endpoint `/wf/login` nao expoe o BUBBLE_API_TOKEN — ele usa autenticacao por email/senha.

### Requisicao autenticada ao proxy

```javascript
var EDGE_FN_URL = 'https://SEU-PROJECT.supabase.co/functions/v1/bubble-proxy';
var PROXY_KEY = 'sua_proxy_key_publica';

function api(action, type, opts) {
  opts = opts || {};
  var sessionToken = localStorage.getItem('session_token');

  if (!sessionToken) {
    window.top.location.href = bubbleUrl('login');
    return Promise.reject('Nao autenticado');
  }

  return fetch(EDGE_FN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      proxy_key: PROXY_KEY,
      session_token: sessionToken,
      action: action,
      type: type,
      id: opts.id || null,
      data: opts.data || null,
      constraints: opts.constraints || null,
      limit: opts.limit || null,
      cursor: opts.cursor || null,
      sort_field: opts.sort_field || null,
      descending: opts.descending || null
    })
  })
  .then(function(r) {
    if (r.status === 401) {
      localStorage.removeItem('session_token');
      window.top.location.href = bubbleUrl('login');
      return Promise.reject('Sessao expirada');
    }
    return r.json();
  });
}
```

### Exemplos de uso

```javascript
// Listar registros
api('list', 'produto', { limit: 50 }).then(function(res) {
  console.log(res.response.results);
});

// Criar registro
api('create', 'cliente', {
  data: { nome: 'ACME Ltda', email: 'contato@acme.com' }
});

// Atualizar
api('update', 'cliente', { id: '123abc', data: { nome: 'ACME Corp' } });

// Deletar
api('delete', 'cliente', { id: '123abc' });
```

---

## Camada 3: Privacy Rules do Bubble

As Privacy Rules sao a **ultima linha de defesa**. Mesmo que alguem consiga passar pelo proxy, o Bubble so retorna dados que o usuario tem permissao de ver.

### Configuracao por Data Type

Acesse **Data > Privacy** no editor do Bubble e configure para cada tabela:

**Regra 1 — Dono do registro:**
```
When: This registro's criado_por is Current User
  -> Find this in searches: SIM
  -> View all fields: SIM (ou campos especificos)
  -> Modify via API: SIM
  -> Delete via API: SIM
```

**Regra 2 — Padrao (todos os outros):**
```
When: (sem condicao — Everyone else)
  -> Find this in searches: NAO
  -> View all fields: NAO
  -> Modify via API: NAO
  -> Delete via API: NAO
```

### Privacy Rule para o tipo User

```
Regra: "Proprio usuario"
When: This User is Current User
  -> nome, email, telefone: SIM
  -> campos sensiveis (role, tokens internos): NAO

Padrao (Everyone else):
  -> Tudo: NAO
```

### Resultado pratico

Com Privacy Rules configuradas, `api('list', 'pedido')` retorna **apenas os pedidos do usuario logado**, mesmo que a requisicao nao tenha filtro explicito.

### Campos que devem ser expostos na API

Em **Settings > API**, marque apenas os campos necessarios para o frontend. Campos internos (tokens, flags de admin, dados de outros usuarios) devem ficar desmarcados.

---

## Rate Limiting (Protecao contra abuso)

A PROXY_KEY fica visivel no frontend (inevitavel). Para evitar abuso, implemente rate limiting na Edge Function:

```typescript
// Adicionar no inicio da Edge Function
const RATE_LIMIT = new Map<string, { count: number; reset: number }>();
const MAX_REQUESTS = 60; // por minuto
const WINDOW_MS = 60_000;

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = RATE_LIMIT.get(ip);

  if (!entry || now > entry.reset) {
    RATE_LIMIT.set(ip, { count: 1, reset: now + WINDOW_MS });
    return true;
  }

  entry.count++;
  return entry.count <= MAX_REQUESTS;
}

// Usar dentro do serve():
const clientIP = req.headers.get("x-forwarded-for") || "unknown";
if (!checkRateLimit(clientIP)) {
  return jsonError("Rate limit excedido. Tente novamente em 1 minuto.", 429, origin);
}
```

> **Nota:** Este rate limiting e in-memory e reseta quando a funcao reinicia. Para producao com alto trafego, considere usar o banco do Supabase ou um servico como Upstash Redis.

---

## Cache Inteligente (Economia de WU)

O Bubble cobra por Workload Units (WU). Requisicoes repetidas consomem cota. Use o Supabase como cache:

### Tabela de cache no Supabase

```sql
CREATE TABLE public.cache (
  key TEXT PRIMARY KEY,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Limpar cache antigo automaticamente (> 5 minutos)
CREATE OR REPLACE FUNCTION cleanup_old_cache()
RETURNS void AS $$
  DELETE FROM public.cache WHERE created_at < now() - interval '5 minutes';
$$ LANGUAGE sql;
```

### Logica de cache na Edge Function

```typescript
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

async function cachedBubbleCall(cacheKey: string, bubbleFn: () => Promise<any>): Promise<any> {
  // Tentar cache primeiro
  const { data: cached } = await supabase
    .from("cache")
    .select("data, created_at")
    .eq("key", cacheKey)
    .single();

  if (cached) {
    const age = Date.now() - new Date(cached.created_at).getTime();
    if (age < 5 * 60 * 1000) { // 5 minutos
      return cached.data;
    }
  }

  // Cache miss ou expirado — buscar no Bubble
  const result = await bubbleFn();

  // Salvar no cache (upsert)
  await supabase
    .from("cache")
    .upsert({ key: cacheKey, data: result, created_at: new Date().toISOString() });

  return result;
}

// Invalidar cache apos criar/atualizar/deletar
async function invalidateCache(type: string): Promise<void> {
  await supabase.from("cache").delete().like("key", `%${type}%`);
}
```

**Ganho tipico:** ~700ms (cache) vs ~3000ms (Bubble direto).

---

## Workflow de Desenvolvimento

### Estrutura do projeto

```
projeto/
├── pages/
│   ├── login.html
│   ├── dashboard.html
│   ├── create_page.mjs        # Cria registro na tabela "paginas" do Bubble
│   └── deploy.mjs             # Atualiza HTML no Bubble
├── supabase/
│   └── functions/
│       └── bubble-proxy/
│           └── index.ts
├── .env                        # NUNCA commitar (esta no .gitignore)
└── .gitignore
```

### Ciclo de desenvolvimento

1. **Crie/edite o HTML localmente** — UI completa com CSS e JS inline
2. **Aponte `fetch()` para a Edge Function** — nunca para a Bubble API diretamente
3. **Teste no navegador** — abra o HTML local (`file://` ou `localhost`), as chamadas ao proxy funcionam
4. **Deploy da Edge Function** (se alterou):
   ```bash
   npx supabase functions deploy bubble-proxy --no-verify-jwt
   ```
5. **Deploy do HTML para o Bubble:**
   ```bash
   node pages/deploy.mjs update minha_pagina ./pages/minha_pagina.html ID_REGISTRO
   ```
6. **Atualize o Bubble (F5)** — a pagina reflete o novo HTML

### Configuracao no Bubble (uma vez)

1. Criar tabela `paginas` com campos: `pagina` (text), `html` (text)
2. Criar uma pagina no Bubble para cada rota
3. Adicionar HTML Element: `Do a search for paginas where pagina = "dashboard" -> first item's html`
4. Habilitar Backend Workflows `login` e `signup` como API workflows publicos
5. Configurar Privacy Rules para todas as tabelas
6. Em Settings > API, expor apenas os campos necessarios

---

## Navegacao entre Paginas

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

Links da sidebar usam `target="_top"` para sair do iframe:

```html
<a href="/dashboard" target="_top" id="nav-dashboard">Dashboard</a>
```

---

## O que fica exposto vs protegido

| Item | Status | Por que |
|---|---|---|
| `BUBBLE_API_TOKEN` | **Protegido** | So existe nos Secrets do Supabase |
| `PROXY_KEY` | Exposto no frontend | Sozinha nao faz nada sem session_token valido |
| `session_token` | Exposto (localStorage) | Temporario, vinculado ao usuario logado |
| `EDGE_FN_URL` | Exposto no frontend | Protegida por origem + PROXY_KEY + session |
| Dados de outros usuarios | **Protegido** | Privacy Rules + session_token |
| Estrutura das tabelas | Parcialmente visivel | Campos nao expostos na API ficam ocultos |
| HTML das paginas | Visivel | Frontend, nao contem dados sensiveis |

---

## Limitacoes conhecidas

1. **CORS nao e barreira absoluta:** O header `Origin` pode ser forjado via curl/Postman. Por isso a validacao de origem e apenas uma das camadas, nao a unica.

2. **Rate limiting in-memory:** Reseta quando a Edge Function reinicia. Para apps em producao com muitos usuarios, use Upstash Redis ou uma tabela no Supabase.

3. **Session token no localStorage:** Se o usuario tiver uma extensao maliciosa no navegador, o token pode ser lido. Mitigue com sessoes curtas e logout automatico por inatividade.

4. **`--no-verify-jwt`:** A Edge Function aceita requisicoes sem JWT do Supabase. A seguranca depende inteiramente da validacao manual implementada no codigo.

---

## Checklist para nova pagina

- [ ] Criar `pages/nome.html` usando template base (sidebar + header)
- [ ] Configurar `EDGE_FN_URL` e `PROXY_KEY` no script
- [ ] Implementar `api()` apontando para o proxy (nunca direto ao Bubble)
- [ ] Verificar que `session_token` e enviado em toda requisicao
- [ ] Testar localmente no navegador
- [ ] Se criou nova action na Edge Function, fazer deploy no Supabase
- [ ] Criar registro na tabela `paginas` do Bubble
- [ ] Deploy do HTML via `deploy.mjs`
- [ ] Configurar Privacy Rules para novos Data Types
- [ ] Testar no Bubble (version-test) com usuario real

---

## Problemas comuns

| Sintoma | Causa provavel | Solucao |
|---|---|---|
| 403 no proxy | Origem nao esta em `ALLOWED_ORIGINS` | Adicionar dominio na Edge Function |
| 401 "Sessao invalida" | Token expirou ou usuario deslogou | Redirecionar para login |
| 401 "Proxy key invalida" | PROXY_KEY do frontend diferente do Secret | Verificar valor em ambos os lados |
| Dados vazios mesmo logado | Privacy Rules bloqueando | Verificar regras em Data > Privacy |
| CORS error no navegador | Preflight falhando | Verificar `corsHeaders()` na Edge Function |
| Dados de outro usuario aparecendo | Privacy Rules nao configuradas | Adicionar regra "dono do registro" |
| Loop infinito de F5 | Redirect dentro do iframe | Nao fazer redirect dentro do iframe |
| ~3s de latencia | Cache nao ativo ou expirado | Verificar tabela `public.cache` |
