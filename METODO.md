# Metodo: HTML Pages + Bubble

> Fluxo universal para criar paginas HTML locais e servir via Bubble, usando Data API e Workflow API direto no codigo.

---

## Visao Geral

```
HTML local (pages/*.html)
    |
    v
Testar no navegador (file:// ou localhost)
    |
    v
Subir pro Bubble (MCP / Script / Manual)
    |
    v
Bubble renderiza via HTML Element (iframe about:blank)
    |
    v
Dados via Bubble Data API (fetch direto)
Auth via Bubble Workflow API (login/signup)
```

### Por que esse metodo?

- **UI livre**: HTML/CSS puro, sem limitacoes do editor visual do Bubble
- **Versionamento**: Arquivos `.html` no Git
- **IA como dev**: IA cria e edita HTML inteiro via MCP
- **Sem intermediarios**: API direto no HTML, sem proxy, sem Toolbox
- **Bubble como plataforma**: Hosting, banco de dados e auth

### O que NAO usamos

- ~~Toolbox / JavascripttoBubble~~ -> API direto no HTML
- ~~Proxy / Edge Functions~~ -> Fetch direto na Bubble Data API
- ~~Comunicacao iframe <-> parent~~ -> Tudo self-contained no HTML

---

## 1. Estrutura de Arquivos

```
projeto/
└── pages/
    ├── login.html
    ├── cadastro.html
    ├── dashboard.html
    ├── pagina-a.html
    ├── pagina-b.html
    └── ...
```

Cada arquivo e uma pagina completa e independente (HTML + CSS + JS inline).

---

## 2. Template Base — Pagina com Sidebar

Todas as paginas internas seguem este esqueleto:

```html
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Nome da Pagina</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
  <style>
    /* Reset */
    *, *::before, *::after { margin: 0; padding: 0; box-sizing: border-box; }

    body {
      font-family: 'Inter', sans-serif;
      min-height: 100vh;
      background: var(--bg-body);
      color: var(--text-primary);
      overflow-x: hidden;
    }

    /* Esconder scrollbar do iframe */
    html, body { scrollbar-width: none; -ms-overflow-style: none; }
    html::-webkit-scrollbar, body::-webkit-scrollbar { display: none; }

    /* Toast de notificacao */
    .toast {
      position: fixed; bottom: 24px; left: 50%;
      transform: translateX(-50%) translateY(80px);
      padding: 12px 24px; border-radius: 10px;
      font-size: 14px; font-weight: 500; z-index: 9999;
      opacity: 0; transition: all 0.3s ease; pointer-events: none;
    }
    .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
    .toast.success { background: rgba(16,185,129,0.15); color: #6ee7b7; border: 1px solid rgba(16,185,129,0.2); }
    .toast.error { background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.2); }

    /* Sidebar */
    .sidebar {
      width: 240px; min-height: 100vh; background: var(--bg-card);
      border-right: 1px solid var(--border);
      display: flex; flex-direction: column; padding: 24px 0;
      position: fixed; top: 0; left: 0; z-index: 100;
      transition: width 0.3s ease; overflow: hidden;
    }
    .sidebar.collapsed { width: 64px; }

    /* Main wrapper */
    .main-wrapper {
      margin-left: 240px; min-height: 100vh;
      transition: margin-left 0.3s ease;
    }
    .sidebar.collapsed ~ .main-wrapper { margin-left: 64px; }

    /* Top header */
    .top-header {
      height: 60px; display: flex; align-items: center;
      justify-content: space-between; padding: 0 24px;
      background: var(--bg-card);
      border-bottom: 1px solid var(--border);
      position: sticky; top: 0; z-index: 50;
    }

    /* Loading shimmer */
    .header-loading {
      background: linear-gradient(90deg, rgba(255,255,255,0.04) 25%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.04) 75%);
      background-size: 200% 100%; animation: shimmer 1.5s infinite;
      min-width: 60px; border-radius: 6px;
    }
    @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

    /* Responsivo */
    @media (max-width: 768px) {
      .sidebar { transform: translateX(-100%); }
      .sidebar.mobile-open { transform: translateX(0); }
      .main-wrapper { margin-left: 0 !important; }
    }
  </style>
</head>
<body>

  <!-- SIDEBAR -->
  <nav class="sidebar">
    <div class="sidebar-logo">
      <span class="logo-text">App</span>
    </div>
    <div class="sidebar-nav">
      <a class="nav-item active" id="nav-dashboard" href="/dashboard" target="_top">
        <span class="nav-text">Dashboard</span>
      </a>
      <!-- outros links -->
    </div>
  </nav>

  <!-- MAIN -->
  <div class="main-wrapper">
    <header class="top-header">
      <h2 class="header-title">Nome da Pagina</h2>
    </header>
    <div class="main">
      <!-- CONTEUDO DA PAGINA -->
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    // === CONFIG ===
    var BUBBLE_APP   = 'https://SEU-APP.bubbleapps.io/version-test';
    var BUBBLE_TOKEN = 'SEU_TOKEN_AQUI';

    // === BUBBLE DATA API (CRUD) ===
    function api(action, type, opts) {
      opts = opts || {};
      var url = BUBBLE_APP + '/api/1.1/obj/' + type;
      var method = 'GET';
      var body = null;

      switch(action) {
        case 'get':    url += '/' + opts.id; break;
        case 'create': method = 'POST'; body = opts.data; break;
        case 'update': method = 'PATCH'; url += '/' + opts.id; body = opts.data; break;
        case 'delete': method = 'DELETE'; url += '/' + opts.id; break;
        case 'list':
          var params = [];
          if (opts.limit) params.push('limit=' + opts.limit);
          if (opts.cursor) params.push('cursor=' + opts.cursor);
          if (opts.sort_field) params.push('sort_field=' + opts.sort_field);
          if (opts.descending) params.push('descending=' + opts.descending);
          if (opts.constraints) params.push('constraints=' + encodeURIComponent(JSON.stringify(opts.constraints)));
          if (params.length) url += '?' + params.join('&');
          break;
      }

      var headers = { 'Authorization': 'Bearer ' + BUBBLE_TOKEN };
      if (body) headers['Content-Type'] = 'application/json';

      return fetch(url, {
        method: method,
        headers: headers,
        body: body ? JSON.stringify(body) : null
      }).then(function(r) { return r.json(); });
    }

    // === NAVEGACAO ===
    function bubbleUrl(page) {
      if (window.location.protocol === 'file:' || window.location.hostname === 'localhost')
        return page + '.html';
      var ref = document.referrer || '';
      if (ref.includes('/version-test') || ref.includes('bubbleapps.io'))
        return '/version-test/' + page;
      return '/' + page;
    }

    // === TOAST ===
    function showToast(msg, type) {
      var t = document.getElementById('toast');
      t.textContent = msg;
      t.className = 'toast ' + type + ' show';
      setTimeout(function() { t.classList.remove('show'); }, 3000);
    }

    // === INIT ===
    function init() {
      // Ajustar links da sidebar
      document.querySelectorAll('.nav-item[id^="nav-"]').forEach(function(el) {
        var page = el.id.replace('nav-', '');
        el.href = bubbleUrl(page);
      });
    }
    init();
  </script>
</body>
</html>
```

---

## 3. Template — Pagina de Login (sem sidebar)

Paginas de auth usam layout proprio (ex: split-screen) sem sidebar:

```html
<body>
  <div class="brand-side"><!-- Branding --></div>
  <div class="form-side">
    <input type="email" id="email">
    <input type="password" id="password">
    <button onclick="doLogin()">Entrar</button>
  </div>

  <script>
    var BUBBLE_APP = 'https://SEU-APP.bubbleapps.io/version-test';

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
        if (data.status === 'success') {
          localStorage.setItem('app_token', data.response.token);
          localStorage.setItem('app_user', JSON.stringify(data.response.user));
          window.top.location.href = bubbleUrl('dashboard');
        }
      });
    }

    function doSignup(dados) {
      return fetch(BUBBLE_APP + '/api/1.1/wf/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados)
      }).then(function(r) { return r.json(); });
    }
  </script>
</body>
```

> Os workflows `login` e `signup` precisam existir no Bubble Backend Workflows com "Expose as a public API workflow" habilitado.

---

## 4. Funcao `api()` — Exemplos de Uso

```javascript
// LISTAR
api('list', 'produto').then(function(res) {
  var itens = res.response.results;
});

// LISTAR com filtro
api('list', 'pedido', {
  constraints: [{ key: 'status', constraint_type: 'equals', value: 'ativo' }],
  limit: 50
});

// BUSCAR por ID
api('get', 'cliente', { id: '1234567890x' });

// CRIAR
api('create', 'cliente', {
  data: { nome: 'ACME Ltda', email: 'contato@acme.com' }
});

// ATUALIZAR
api('update', 'cliente', {
  id: '1234567890x',
  data: { nome: 'ACME Corp' }
});

// DELETAR
api('delete', 'cliente', { id: '1234567890x' });
```

---

## 5. Nomes de Campos no Bubble

O Bubble tem IDs tecnicos e nomes de display. No CRUD, usar sempre o **nome de display**:

| ID tecnico (NAO usar) | Display (USAR) |
|---|---|
| `nome_text` | `nome` |
| `email_text` | `email` |
| `ativo_boolean` | `ativo` |

O email do User fica aninhado: `user.authentication.email.email`

---

## 6. Navegacao — `bubbleUrl()` e `target="_top"`

Links da sidebar usam `target="_top"` para navegar no nivel do Bubble (sair do iframe):

```html
<a class="nav-item" id="nav-dashboard" href="/dashboard" target="_top">Dashboard</a>
```

A funcao `bubbleUrl()` detecta o ambiente e ajusta:

| Ambiente | Resultado |
|---|---|
| `file://` ou `localhost` | `pagina.html` |
| Bubble version-test | `/version-test/pagina` |
| Bubble live | `/pagina` |

---

## 7. Testar Localmente

Abrir o HTML direto no navegador:

```bash
# Windows
start pages/login.html

# macOS
open pages/login.html
```

- `bubbleUrl()` retorna `.html` em ambiente local
- `fetch()` para a Bubble API funciona (CORS do Bubble aceita)

---

## 8. Subir HTML para o Bubble

### Configuracao no Bubble (uma vez)

1. Criar tabela `paginas` com campos:
   - `pagina` -> Option Set ou texto (login, dashboard, etc.)
   - `html` -> Text (conteudo HTML inteiro)

2. Criar uma pagina no Bubble para cada rota

3. Adicionar HTML Element na pagina:
   - Conteudo: `Do a search for paginas where pagina = "dashboard" -> first item's html`

### Metodo A: Via MCP (recomendado)

A IA usa o MCP Server do Bubble para atualizar o campo `html`:

```
1. Ler o arquivo pages/dashboard.html
2. Buscar registro na tabela "paginas" onde pagina = "dashboard"
3. Atualizar o campo "html" com o conteudo do arquivo
```

Ferramentas MCP: `bubble_list_records`, `bubble_update_record`

### Metodo B: Via Script

```javascript
const fs = require('fs');
const token = 'SEU_BUBBLE_API_TOKEN';
const base = 'https://SEU-APP.bubbleapps.io/version-test/api/1.1/obj/paginas';

const ids = {
  login: 'ID_DO_REGISTRO',
  dashboard: 'ID_DO_REGISTRO',
};

async function syncAll() {
  for (const [page, id] of Object.entries(ids)) {
    const html = fs.readFileSync('pages/' + page + '.html', 'utf8');
    await fetch(base + '/' + id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ html: html })
    });
    console.log(page + ': synced');
  }
}
syncAll();
```

### Metodo C: Manual

Copiar conteudo do `.html` e colar no campo `html` da tabela `paginas` no Bubble.

---

## 9. Como o Bubble Renderiza

O Bubble renderiza o HTML Element como iframe `about:blank`:

```
Bubble Page (window.top)
  URL: https://app.bubbleapps.io/dashboard
  |
  +-- HTML Element (iframe about:blank)
      Origin: null
      Aqui roda seu HTML/CSS/JS
      fetch() direto pro Bubble Data API
```

### O que funciona / nao funciona no iframe

| Funciona | Nao funciona |
|---|---|
| `fetch()` para APIs | `window.top.location` (cross-origin) |
| `document.referrer` | `localStorage` compartilhado com parent |
| CSS e JS inline | `window.parent.bubble_fn_xxx` |
| SVG inline | Redirect automatico (loop de F5) |

---

## 10. Design System (Dark Theme)

### Variaveis de cor

```css
:root {
  --bg-body:        #06060a;
  --bg-card:        #09090f;
  --text-primary:   #e8e8f0;
  --text-secondary: #52526a;
  --text-tertiary:  #8888a0;
  --accent:         #6366f1;
  --accent-2:       #3b82f6;
  --success:        #10b981;
  --error:          #ef4444;
  --warning:        #f59e0b;
  --border:         rgba(255,255,255,0.04);
}
```

### Espacamento

| Elemento | Valor |
|---|---|
| Font | Inter (Google Fonts) |
| Border radius cards | `16px` |
| Border radius inputs/botoes | `12px` |
| Border radius pills | `100px` |
| Padding cards | `24px` |
| Gap padrao | `12px` - `16px` |

---

## 11. Seguranca — Privacy Rules

### O problema

O `BUBBLE_TOKEN` fica visivel no HTML (DevTools). Sem protecao, qualquer pessoa com o token pode acessar todos os dados.

### A solucao

**Privacy Rules** do Bubble limitam o que a API retorna, independente do token.

### Como configurar

Para cada Data Type, em **Data -> Privacy**:

**Regra para usuario logado:**
```
When: Current User is logged in
  -> Find this in searches: SIM
  -> View all fields: SIM (ou campos especificos)
```

**Regra padrao (Everyone else):**
```
When: (sem condicao)
  -> Find this in searches: NAO
  -> View all fields: NAO
```

### Restringir por usuario

Para que cada user veja so os dados dele:

```
Data Type: registro
Rule: "Owner only"
When: This registro's responsavel is Current User
  -> Find + View: SIM

Default:
  -> Find + View: NAO
```

Resultado: `api('list', 'registro')` retorna so os registros do user logado.

### Privacy Rule para User

```
Data Type: User
Rule: "Own data only"
When: This User is Current User
  -> nome, email, telefone: SIM
  -> campos sensiveis: NAO

Default: tudo NAO
```

### O que fica protegido vs exposto

| Item | Status |
|---|---|
| API Token | Exposto no HTML |
| Dados de outros users | Protegido (Privacy Rules) |
| Estrutura das tabelas | Visivel (schema da API) |
| Workflows login/signup | Protegido (Bubble valida server-side) |
| HTML das paginas | Visivel (frontend, sem dado sensivel) |

> O token e publico, mas as Privacy Rules garantem que cada user so acessa os proprios dados.

---

## 12. Checklist para Nova Pagina

- [ ] Criar `pages/nome.html`
- [ ] Copiar template base (sidebar + header + main)
- [ ] Definir `BUBBLE_APP` e `BUBBLE_TOKEN` no script
- [ ] Implementar `api()` para CRUD
- [ ] Marcar `.active` no nav-item correto
- [ ] Ajustar links com `bubbleUrl()` no `init()`
- [ ] Adicionar loading states (shimmer)
- [ ] Testar localmente no browser
- [ ] Criar registro na tabela `paginas` no Bubble
- [ ] Criar pagina no Bubble com HTML Element
- [ ] Configurar HTML Element: `search paginas where pagina = nome -> html`
- [ ] Sincronizar HTML via MCP/Script
- [ ] Testar no Bubble (version-test)

---

## 13. Problemas Comuns

| Sintoma | Causa | Solucao |
|---|---|---|
| Loop infinito de F5 | Redirect dentro do iframe | Nao fazer redirect no iframe |
| 401 na API | Token errado ou expirado | Verificar `BUBBLE_TOKEN` |
| `[object Object]` no email | Auth do Bubble e objeto | Usar `authentication.email.email` |
| Links quebrados | `bubbleUrl()` nao detecta ambiente | Checar `document.referrer` |
| Scrollbar no iframe | Iframe resize | `scrollbar-width: none` |
| CORS blocked | Bubble bloqueando origem | Habilitar CORS no Bubble Settings |
| Campos nao retornam | Nao expostos na API | Settings -> API -> expor cada campo |
| `nome_text` no response | ID tecnico | Usar nome display: `nome` |
