// Fotos ficam no Cloudflare R2. O servidor só assina URLs: o celular envia direto ao bucket.
// Sem credenciais R2 (desenvolvimento), usa o storage local (src/storage-local.js), que
// imita o mesmo contrato: URL assinada de PUT + URL pública de leitura.
import crypto from 'node:crypto';
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from './config.js';

const { r2, storageLocal } = config;
export const usandoR2 = Boolean(r2.accountId && r2.accessKeyId && r2.secretAccessKey && r2.bucket && r2.publicBase);

if (config.producao && !usandoR2) {
  throw new Error('Em produção as variáveis R2_* são obrigatórias (fotos não podem ficar no servidor).');
}

const s3 = usandoR2
  ? new S3Client({
      region: 'auto',
      endpoint: `https://${r2.accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: r2.accessKeyId, secretAccessKey: r2.secretAccessKey },
    })
  : null;

const VALIDADE_S = 15 * 60;

export const assinaturaLocal = (key, exp) =>
  crypto.createHmac('sha256', config.jwtSecret).update(`${key}:${exp}`).digest('hex');

/** URL para o cliente enviar (PUT) o arquivo direto ao storage. */
export async function urlDeEnvio(key, contentType) {
  if (usandoR2) {
    const comando = new PutObjectCommand({ Bucket: r2.bucket, Key: key, ContentType: contentType });
    return getSignedUrl(s3, comando, { expiresIn: VALIDADE_S });
  }
  const exp = Math.floor(Date.now() / 1000) + VALIDADE_S;
  return `${storageLocal.publicBase}/${key}?exp=${exp}&sig=${assinaturaLocal(key, exp)}`;
}

export const urlPublica = (key) =>
  key ? `${usandoR2 ? r2.publicBase : storageLocal.publicBase}/${key}` : null;

/** Lê um objeto (usado só na geração de PDF sob demanda). */
export async function lerObjeto(key) {
  if (usandoR2) {
    const resposta = await s3.send(new GetObjectCommand({ Bucket: r2.bucket, Key: key }));
    return Buffer.from(await resposta.Body.transformToByteArray());
  }
  return readFile(path.join(storageLocal.pasta, key));
}

/** Grava um objeto direto no storage. Só para scripts de carga (ex.: importar histórico), nunca em rota. */
export async function gravarObjeto(key, conteudo, contentType) {
  if (usandoR2) {
    await s3.send(new PutObjectCommand({ Bucket: r2.bucket, Key: key, Body: conteudo, ContentType: contentType }));
    return;
  }
  const destino = path.join(storageLocal.pasta, key);
  await mkdir(path.dirname(destino), { recursive: true });
  await writeFile(destino, conteudo);
}

export const comUrls = (foto) => ({
  ...foto,
  url: urlPublica(foto.r2_key),
  thumb_url: urlPublica(foto.thumb_key),
});
