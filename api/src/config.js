import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Todas as datas do sistema são tratadas no fuso de São Paulo.
process.env.TZ = 'America/Sao_Paulo';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envPath)) process.loadEnvFile(envPath); // não sobrescreve variáveis já definidas

const e = process.env;

export const config = {
  porta: Number(e.PORT || 3040),
  databaseUrl: e.DATABASE_URL,
  jwtSecret: e.JWT_SECRET,
  producao: e.NODE_ENV === 'production',
  // Origem do front quando ele roda em outro domínio (ex.: Vercel). Vazio = mesmo domínio/proxy.
  webOrigin: e.WEB_ORIGIN || '',
  r2: {
    accountId: e.R2_ACCOUNT_ID,
    accessKeyId: e.R2_ACCESS_KEY_ID,
    secretAccessKey: e.R2_SECRET_ACCESS_KEY,
    bucket: e.R2_BUCKET,
    publicBase: (e.R2_PUBLIC_BASE || '').replace(/\/$/, ''),
  },
  storageLocal: {
    porta: Number(e.STORAGE_LOCAL_PORT || 3041),
    pasta: fileURLToPath(new URL('../.storage-local', import.meta.url)),
    publicBase: (e.STORAGE_LOCAL_PUBLIC_BASE || '/_storage').replace(/\/$/, ''),
  },
};

if (!config.databaseUrl) throw new Error('DATABASE_URL não definida (veja .env.example)');
if (!config.jwtSecret) throw new Error('JWT_SECRET não definida (veja .env.example)');
