import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { query } from './db.js';
import { ErroHttp, exigir } from './erros.js';

const COOKIE = 'sessao';
const DIAS = 30;

// Front em outro domínio (Vercel) exige SameSite=None; no mesmo domínio/proxy, Lax.
const opcoesCookie = () => ({
  httpOnly: true,
  secure: config.producao,
  sameSite: config.producao && config.webOrigin ? 'none' : 'lax',
  path: '/',
  maxAge: DIAS * 24 * 60 * 60 * 1000,
});

const publico = (u) => ({ id: u.id, nome: u.nome, email: u.email, role: u.role });

async function usuarioDaSessao(req) {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  let dados;
  try {
    dados = jwt.verify(token, config.jwtSecret);
  } catch {
    return null;
  }
  // Consulta o banco a cada requisição: desativar usuário ou trocar papel vale na hora.
  const { rows } = await query('SELECT id, nome, email, role FROM users WHERE id = $1 AND ativo', [dados.sub]);
  return rows[0] ?? null;
}

export async function autenticar(req, res, next) {
  const usuario = await usuarioDaSessao(req);
  if (!usuario) throw new ErroHttp(401, 'Sessão expirada. Entre novamente.');
  req.usuario = usuario;
  next();
}

/** Barreira única de escrita: qualquer método que não seja leitura exige papel admin. */
export function somenteAdminEscreve(req, res, next) {
  const leitura = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
  if (!leitura && req.usuario?.role !== 'admin') {
    throw new ErroHttp(403, 'Seu perfil é somente leitura.');
  }
  next();
}

// Freio simples contra tentativa de senha em massa (por IP + e-mail, em memória).
const tentativas = new Map();
function registrarFalha(chave) {
  const agora = Date.now();
  const t = tentativas.get(chave);
  if (!t || agora - t.inicio > 15 * 60 * 1000) tentativas.set(chave, { inicio: agora, n: 1 });
  else t.n += 1;
}
const bloqueado = (chave) => {
  const t = tentativas.get(chave);
  return t && Date.now() - t.inicio <= 15 * 60 * 1000 && t.n >= 10;
};

export const authRouter = Router();

authRouter.post('/login', async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const senha = String(req.body?.senha ?? '');
  exigir(email && senha, 'Informe e-mail e senha');
  const chave = `${req.ip}|${email}`;
  if (bloqueado(chave)) throw new ErroHttp(429, 'Muitas tentativas. Aguarde 15 minutos.');

  const { rows } = await query('SELECT * FROM users WHERE lower(email) = $1 AND ativo', [email]);
  const usuario = rows[0];
  const ok = usuario && (await bcrypt.compare(senha, usuario.senha_hash));
  if (!ok) {
    registrarFalha(chave);
    throw new ErroHttp(401, 'E-mail ou senha incorretos');
  }
  tentativas.delete(chave);
  const token = jwt.sign({ sub: usuario.id, role: usuario.role }, config.jwtSecret, { expiresIn: `${DIAS}d` });
  res.cookie(COOKIE, token, opcoesCookie());
  res.json({ usuario: publico(usuario) });
});

authRouter.post('/logout', (req, res) => {
  const { maxAge, ...opcoes } = opcoesCookie();
  res.clearCookie(COOKIE, opcoes);
  res.json({ ok: true });
});

authRouter.get('/me', async (req, res) => {
  const usuario = await usuarioDaSessao(req);
  if (!usuario) throw new ErroHttp(401, 'Não autenticado');
  res.json({ usuario: publico(usuario) });
});
