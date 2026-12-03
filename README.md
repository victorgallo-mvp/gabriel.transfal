# Checklist de Frota

Checklist fotográfico mensal e ordens de serviço dos cavalos da Transfal.
Monorepo: `api/` (Node + Express + PostgreSQL) e `web/` (React + Vite, PWA).

## Rodar local

```bash
npm run instalar          # dependências (raiz, api, web)
cp api/.env.example api/.env   # preencher DATABASE_URL, JWT_SECRET e usuários iniciais
createdb checklist_frota
npm run migrate
npm run seed              # 111 cavalos + admin e viewer (idempotente)
npm run dev               # API :3040, storage local :3041, web :5240
npm test                  # testes de integração (usa o banco checklist_frota_test)
```

Abrir http://localhost:5240. No celular, na mesma rede Wi-Fi, usar o endereço "Network" que o Vite imprime.

## Fotos

- Nunca passam pela API nem entram no Postgres. O cliente comprime (1920px, WebP ou JPEG, mais miniatura de 300px), pede uma URL assinada em `POST /api/uploads/presign` e envia direto ao storage.
- Produção: Cloudflare R2 (variáveis `R2_*`). O bucket precisa de CORS liberando `PUT` e `GET` para a origem do front.
- Desenvolvimento sem `R2_*`: `api/src/storage-local.js`, um processo separado que imita o R2 e grava em `api/.storage-local/`.

## Regras que o banco garante

- Um checklist por cavalo por mês: `UNIQUE (cavalo_id, mes_ref)`.
- "Sem checklist" exige justificativa; irregular exige descrição; OS concluída exige valor.
- Toda rota de escrita exige papel `admin` (barreira única em `api/src/app.js`).
- A situação atual do cavalo é derivada: OS aguardando peça = pendente, OS aberta = irregular, sem OS em aberto = vale o checklist do mês.

## Offline

Tudo que é registrado no celular vai primeiro para uma fila no aparelho (IndexedDB, `web/src/fila.js`) e só sai dela quando o servidor confirma. O service worker (`web/public/sw.js`) só existe no build de produção: `npm --prefix web run build && npm --prefix web run preview` (porta 5241).

## Deploy (Railway)

API: `npm start` em `api/` (roda as migrations e sobe). Definir `NODE_ENV=production`, as variáveis do `.env.example` e, se o front ficar em outro domínio, `WEB_ORIGIN` na API e `VITE_API_URL` no build do front.

## Histórico anterior ao sistema

Os PDFs individuais e os resumos mensais que o Gabriel fazia em Word podem ser carregados:

```bash
# 1. extrai dados e fotos (precisa de Python com PyMuPDF: pip install pymupdf)
python3 -I api/scripts/historico/extrair.py "<pasta CHECK-LIST 2026>" "<pasta RESUMO CHECK-LIST 2026>" api/.historico
# 2. grava no banco e no storage configurado no .env (local ou R2). Pode rodar de novo: não duplica.
node api/scripts/importar-historico.js            # --simular só mostra os totais
```

Registros importados ficam com `origem = 'importado'`: OS antigas entram concluídas e sem valor,
checklists entram sem horário. As divergências dos documentos ficam em `api/.historico/pontos-de-atencao.txt`.
