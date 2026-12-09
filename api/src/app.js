import { config } from './config.js';
import express from 'express';
import cookieParser from 'cookie-parser';
import { authRouter, autenticar, somenteAdminEscreve } from './auth.js';
import { tratarErros } from './erros.js';
import { cavalosRouter } from './rotas/cavalos.js';
import { checklistsRouter } from './rotas/checklists.js';
import { ordensRouter } from './rotas/ordens.js';
import { uploadsRouter } from './rotas/uploads.js';
import { relatoriosRouter } from './rotas/relatorios.js';
import { indicadoresRouter } from './rotas/indicadores.js';

export const app = express();
app.set('trust proxy', 1);

// Front em outro domínio (ex.: Vercel): libera só a origem configurada, com cookie.
if (config.webOrigin) {
  app.use((req, res, next) => {
    if (req.headers.origin === config.webOrigin) {
      res.setHeader('Access-Control-Allow-Origin', config.webOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
}

// Limite pequeno de propósito: só metadados passam pela API. Foto vai direto ao R2.
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.get('/api/saude', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRouter);

// Daqui para baixo: tudo exige sessão, e toda escrita exige admin.
app.use('/api', autenticar, somenteAdminEscreve);
app.use('/api/cavalos', cavalosRouter);
app.use('/api/checklists', checklistsRouter);
app.use('/api/ordens', ordensRouter);
app.use('/api/uploads', uploadsRouter);
app.use('/api/relatorios', relatoriosRouter);
app.use('/api/indicadores', indicadoresRouter);
// Falhas de envio vistas no aparelho (ex.: foto que não chega ao R2): só registra no log.
app.post('/api/diagnostico', (req, res) => {
  const texto = JSON.stringify(req.body ?? {}).slice(0, 1500);
  console.warn(`[aparelho] ${req.usuario?.email ?? '?'} ${req.get('user-agent') ?? ''} ${texto}`);
  res.status(204).end();
});
app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada' }));

app.use(tratarErros);
