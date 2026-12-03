const TZ = 'America/Sao_Paulo';

export const hojeSP = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
export const mesAtual = () => hojeSP().slice(0, 7);

export const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');

export const dataHoraBR = (instante) =>
  instante
    ? new Date(instante).toLocaleString('pt-BR', {
        timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
      })
    : '—';

export const diaBR = (instante) =>
  instante ? new Date(instante).toLocaleDateString('pt-BR', { timeZone: TZ }) : '—';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro',
  'outubro', 'novembro', 'dezembro'];
export const mesExtenso = (mes) => `${MESES[Number(mes.slice(5)) - 1]} de ${mes.slice(0, 4)}`;

export const moeda = (v) =>
  v == null ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "1.250,50" -> 1250.5 (null se inválido) */
export function lerValor(texto) {
  const limpo = String(texto).trim().replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.');
  if (!limpo || Number.isNaN(Number(limpo)) || Number(limpo) < 0) return null;
  return Math.round(Number(limpo) * 100) / 100;
}

export const numeroOS = (n) => `OS #${String(n).padStart(3, '0')}`;

export const STATUS = {
  regular: 'Regular',
  regular_obs: 'Regular c/ observação',
  irregular: 'Irregular',
  pendente: 'Aguardando peça',
  sem_checklist: 'Sem checklist',
  a_vistoriar: 'A vistoriar',
};

export const STATUS_OS = { aberta: 'Aberta', aguardando_peca: 'Aguardando peça', concluida: 'Concluída' };

export const NOME_FOTO = {
  dianteira: 'Dianteira', lateral_esq: 'Lateral esquerda', lateral_dir: 'Lateral direita',
  traseira: 'Traseira', detalhe: 'Detalhe',
};

export const novoId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const buscaCavalo = (c, termo) => {
  const t = termo.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return !t || String(c.frota).includes(t) || c.placa.includes(t);
};
