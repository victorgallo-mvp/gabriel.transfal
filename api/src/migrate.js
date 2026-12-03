import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { pool } from './db.js';

const pasta = fileURLToPath(new URL('../migrations', import.meta.url));

export async function migrar() {
  await pool.query(`CREATE TABLE IF NOT EXISTS migracoes (
    nome text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now())`);
  const { rows } = await pool.query('SELECT nome FROM migracoes');
  const aplicadas = new Set(rows.map((r) => r.nome));
  const novas = readdirSync(pasta).filter((f) => f.endsWith('.sql') && !aplicadas.has(f)).sort();
  for (const nome of novas) {
    const cliente = await pool.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query(readFileSync(path.join(pasta, nome), 'utf8'));
      await cliente.query('INSERT INTO migracoes (nome) VALUES ($1)', [nome]);
      await cliente.query('COMMIT');
      console.log(`migração aplicada: ${nome}`);
    } catch (erro) {
      await cliente.query('ROLLBACK');
      throw erro;
    } finally {
      cliente.release();
    }
  }
  return novas;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const novas = await migrar();
  if (!novas.length) console.log('banco já está atualizado');
  await pool.end();
}
