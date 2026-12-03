import pg from 'pg';
import { config } from './config.js';

pg.types.setTypeParser(1082, (v) => v); // date -> 'YYYY-MM-DD' (sem virar Date e trocar de dia)
pg.types.setTypeParser(1700, (v) => Number(v)); // numeric -> number

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  options: '-c timezone=America/Sao_Paulo',
});

export const query = (texto, params) => pool.query(texto, params);

export async function transacao(fn) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await fn(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (erro) {
    await cliente.query('ROLLBACK');
    throw erro;
  } finally {
    cliente.release();
  }
}
