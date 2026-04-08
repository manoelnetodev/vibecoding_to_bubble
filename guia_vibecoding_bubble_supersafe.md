# 🚀 Guia Definitivo: Vibecoding no Bubble com Segurança Extrema

Este guia demonstra como criar e gerenciar um ambiente de desenvolvimento (Vibecoding) em que você escreve código visual e lógico localmente (no seu editor), faz o deploy de forma rápida para o Bubble, **e garante que as chaves de API do Bubble jamais vazem**, usando o **Supabase** como proxy de segurança.

---

## 🛑 O Problema Original

Quando criamos projetos mistos (onde o Bubble serve as páginas web, mas nós sobrescrevemos o design com puro HTML/JS injetado), frequentemente precisamos chamar o banco de dados do Bubble via Bubble Data/Workflow API. 
Fazer isso no JavaScript front-end significa expor o **`BUBBLE_API_TOKEN`** (Bearer Token) para qualquer pessoa que abra o _Developer Tools_ do Chrome (F12).  Isso permite que pessoas mal intencionadas acessem seu banco de dados completo.

## 🔐 A Solução: Arquitetura Supabase Proxy

Invés do Front-end (Navegador) pedir os dados diretamente ao Bubble, nós adicionamos um intermediário seguro, uma **Edge Function no Supabase**:

1. **O Navegador** pede os dados para o Supabase enviando uma chave genérica de segurança (`PROXY_KEY`) sem permissões reais de banco.
2. **A Edge Function do Supabase** verifica se o pedido veio do domínio correto do Bubble (Origem validada), intercepta o pedido e valida o `PROXY_KEY`.
3. Se estiver tudo OK, **a Edge Function envia o pedido secreto ao Bubble**, anexando, no lado do servidor (protegido), o `BUBBLE_API_TOKEN` verdadeiro.
4. O Bubble retorna os dados para a Edge Function.
5. A Edge Function devolve os dados limpos para o Navegador do Usuário.

> [!IMPORTANT]
> O seu `BUBBLE_API_TOKEN` verdadeiro só existe nos _Secrets_ da área administrativa da configuração da Edge Function do Supabase. Um usuário analisando o site jamais verá seu App Token do Bubble.

---

## 🛠️ O Workflow de "Vibecoding" na Prática

Como é o ciclo diário de trabalho neste projeto para construir uma tela ou funcionalidade do zero?  
Basicamente, **você não toca no editor visual longo e arrastado do Bubble**.

### 1. A Estrutura Local (Repositório)

```text
c:\Users\SuaMaquina\bubble_ia\
├── pages/
│   ├── dashboard2.html           (Cada feature complexa ganha sua página HTML limpa)
│   ├── create_page.mjs           (Script para criar um novo registro no banco do Bubble pelo terminal)
│   └── deploy.mjs                (Script que faz "Push" da página direto pro Bubble)
├── supabase/
│   ├── functions/
│   │   └── bubble-proxy/
│   │       └── index.ts          (Aqui mora toda a inteligência e segurança da sua Edge Function)
│   └── migrations/               (Banco de dados auxiliar para Cache, se existir)
```

### 2. Passo a Passo do Desenvolvimento

1. **Codifique Localmente:**  
   Você cria ou pede para a IA criar uma UI fantástica (`pages/minha_pagina.html`) cheia de animações CSS e requisições dinâmicas JavaScript usando as melhores práticas modernas.
   Em vez de colocar a API Key do Bubble no código, você irá apontar o `fetch` para a url do seu `EDGE_FN_URL`.

2. **Crie a Rota Segura (Edge Function):**  
   Adicione em `supabase/functions/bubble-proxy/index.ts` uma ação (ex: `action === 'minha_funcionalidade'`) implementando o repasse dos dados que a página precisará para o Bubble.

3. **Deploy da Segurança (Supabase):**  
   No terminal, envie a nova rota backend para a nuvem em 5 segundos:  
   ```bash
   npx supabase functions deploy bubble-proxy --no-verify-jwt
   ```

4. **"Hot-Deploy" Instantâneo no Bubble:**  
   Uma vez a página finalizada no local (HTML), você roda o bot deployador no terminal. Ele joga as centenas de linhas de código direto em um campo texto/html banco de dados do Bubble para ser lida e refletida no visual do App:
   ```bash
   node pages/deploy.mjs update minha_pagina ./pages/minha_pagina.html ID_DA_PAGINA_AQUI
   ```
   **Resultado:** Você clica "Atualizar" (F5) no seu aplicativo Bubble web e a nova tela ganha vida na hora lá dentro!

---

## ⚡ Bônus de Performance Suprema: Cache Mágico

Bubble cobra por consumo de servidor (Workload Units - WU). Se você tem um _Dashboard_ pesado ou requisições vitais, carregar dados da Bubble API em todo momento não apenas torna a tela lenta, mas consome a sua cota muito rápido.

**A Solução Inteligente que usamos:**

* **Supabase como Memória Cache Rápida:**
  Nós usamos uma tabela simples de cache no banco relacional do próprio Supabase (`public.cache`).
  Quando a Edge Function responde um pedido longo do Bubble (gastando WU inicialmente), ela manda salvar em paralelo os dados da resposta dentro dessa tabela veloz.

  Nas próximas chamadas, antes de bater de fato no Bubble, o Proxy confere a tabela do Supabase. Se essa informação existir (e for fresca no intervalo de minutos suportado):
   
  Os dados vêm retornados diretamente da nuvem Supabase, consumindo **~700ms**, contra os `~3.0s` da chamada completa passando pelo motor do Bubble.

* Um ganho absurdo de reatividade e de _cost saving_. Se você alterar qualquer dado real, a Edge Function fará a invalidação (`invalidateCache()`) forçando uma nova leitura completa!
---

### Resumo das Melhores Práticas Padrão:

1. **Sempre oculte sua credencial root!** Sua página não é seu banco central. Nunca assuma que os arquivos do Frontend do Bubble estão blindados contra engenharia-reversa.
2. **Sempre use HTTP Header Authorization de Padrão Aberto.** (Sem Header customizado estranho que gera conflito em CORS). A Edge Function restringe origens conhecidas.
3. **Muralha em CORS preflight:** Somente Request e headers padrões para iframes Bubble poderem não engasgar durante Option preflight requests.
4. **Vibecoding Master:** Não trabalhe lutando com lags no editor de HTML do Bubble. Utilize o ecossistema `deploy.mjs` no terminal. Facilita o controle de versão e permite _Rollbacks_ instantâneas caso seu código HTML seja corrompido acidentalmente!
