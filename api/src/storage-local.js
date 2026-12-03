// Storage de desenvolvimento: processo SEPARADO da API que imita o R2
// (PUT com URL assinada, GET público). Em produção não é usado.
import http from 'node:http';
import path from 'node:path';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { config } from './config.js';
import { assinaturaLocal } from './armazenamento.js';

const { pasta, porta } = config.storageLocal;
const TIPOS = { '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const LIMITE = 15 * 1024 * 1024;

function caminhoSeguro(key) {
  if (!/^[\w\-./]+$/.test(key) || key.includes('..')) return null;
  const destino = path.join(pasta, key);
  return destino.startsWith(pasta + path.sep) ? destino : null;
}

const servidor = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();

  const url = new URL(req.url, 'http://local');
  const key = decodeURIComponent(url.pathname.slice(1));
  const destino = caminhoSeguro(key);
  if (!destino) return res.writeHead(400).end('chave inválida');

  try {
    if (req.method === 'PUT') {
      const exp = Number(url.searchParams.get('exp'));
      const ok = exp > Date.now() / 1000 && url.searchParams.get('sig') === assinaturaLocal(key, exp);
      if (!ok) return res.writeHead(403).end('assinatura inválida ou expirada');
      if (Number(req.headers['content-length'] || 0) > LIMITE) return res.writeHead(413).end();
      await mkdir(path.dirname(destino), { recursive: true });
      try {
        await pipeline(req, createWriteStream(destino));
      } catch (erro) {
        await rm(destino, { force: true });
        throw erro;
      }
      return res.writeHead(200).end();
    }
    if (req.method === 'GET') {
      const info = await stat(destino).catch(() => null);
      if (!info?.isFile()) return res.writeHead(404).end();
      res.writeHead(200, {
        'Content-Type': TIPOS[path.extname(destino)] || 'application/octet-stream',
        'Content-Length': info.size,
        'Cache-Control': 'no-cache',
      });
      return createReadStream(destino).pipe(res);
    }
    res.writeHead(405).end();
  } catch (erro) {
    console.error(erro);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

servidor.listen(porta, () => console.log(`storage local (imitando R2) em http://localhost:${porta}`));
