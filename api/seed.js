// Seed idempotente: pode rodar quantas vezes quiser, não duplica nem sobrescreve edições.
import { readFileSync } from 'node:fs';
import bcrypt from 'bcryptjs';
import './src/config.js';
import { pool } from './src/db.js';

const frota = JSON.parse(readFileSync(new URL('./dados/frota.json', import.meta.url), 'utf8'));

// Placa antiga (AAA0000) ou Mercosul (AAA0A00)
const PLACA_VALIDA = /^[A-Z]{3}\d([A-Z]|\d)\d{2}$/;
const frotasPorPlaca = new Map();
for (const [numero, placa] of frota) {
  frotasPorPlaca.set(placa, [...(frotasPorPlaca.get(placa) ?? []), numero]);
}

function pontoDeAtencao(numero, placa) {
  const avisos = [];
  const repetidas = frotasPorPlaca.get(placa);
  if (repetidas.length > 1) {
    avisos.push(`Placa repetida na lista da Transfal (frotas ${repetidas.join(' e ')}). Conferir a placa correta.`);
  }
  if (!PLACA_VALIDA.test(placa)) {
    avisos.push('Placa fora do padrão (nem antigo nem Mercosul) na lista da Transfal. Conferir.');
  }
  return avisos.join(' ') || null;
}

let novos = 0;
for (const [numero, placa] of frota) {
  const { rowCount } = await pool.query(
    `INSERT INTO cavalos (frota, placa, ponto_atencao) VALUES ($1, $2, $3)
     ON CONFLICT (frota) DO NOTHING`,
    [numero, placa, pontoDeAtencao(numero, placa)]);
  novos += rowCount;
}
const { rows: [{ total, atencao }] } = await pool.query(
  'SELECT count(*)::int AS total, count(ponto_atencao)::int AS atencao FROM cavalos');
console.log(`cavalos: ${novos} inseridos agora · ${total} no banco · ${atencao} com ponto de atenção`);

const usuarios = [
  ['admin', 'ADMIN', 'Gabriel'],
  ['viewer', 'VIEWER', 'Transfal'],
];
for (const [role, prefixo, nomePadrao] of usuarios) {
  const email = process.env[`${prefixo}_EMAIL`]?.trim().toLowerCase();
  const senha = process.env[`${prefixo}_SENHA`];
  if (!email || !senha) {
    console.log(`usuário ${role}: pulado (defina ${prefixo}_EMAIL e ${prefixo}_SENHA)`);
    continue;
  }
  const { rowCount } = await pool.query(
    `INSERT INTO users (nome, email, senha_hash, role) VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO NOTHING`,
    [process.env[`${prefixo}_NOME`] || nomePadrao, email, await bcrypt.hash(senha, 10), role]);
  console.log(`usuário ${role} (${email}): ${rowCount ? 'criado' : 'já existia, senha mantida'}`);
}

await pool.end();
