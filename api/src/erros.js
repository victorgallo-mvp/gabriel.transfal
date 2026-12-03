export class ErroHttp extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

export const exigir = (condicao, mensagem, status = 400) => {
  if (!condicao) throw new ErroHttp(status, mensagem);
};

export const inteiro = (valor, nome) => {
  const n = Number(valor);
  exigir(Number.isInteger(n) && n > 0, `${nome} inválido`);
  return n;
};

// eslint-disable-next-line no-unused-vars
export function tratarErros(erro, req, res, next) {
  if (erro instanceof ErroHttp) return res.status(erro.status).json({ erro: erro.message });
  if (erro.type === 'entity.too.large') return res.status(413).json({ erro: 'Corpo da requisição grande demais' });
  if (erro.type === 'entity.parse.failed') return res.status(400).json({ erro: 'JSON inválido' });
  if (erro.code === '23505') {
    const mensagem = erro.constraint === 'checklist_unico_por_mes'
      ? 'Este cavalo já tem checklist neste mês'
      : erro.constraint === 'cavalos_frota_key' ? 'Já existe um cavalo com esse número de frota'
      : 'Registro duplicado';
    return res.status(409).json({ erro: mensagem, restricao: erro.constraint });
  }
  if (erro.code === '23514' || erro.code === '23503' || erro.code === '23502') {
    return res.status(400).json({ erro: 'Dados inválidos', restricao: erro.constraint });
  }
  console.error(erro);
  res.status(500).json({ erro: 'Erro interno' });
}
