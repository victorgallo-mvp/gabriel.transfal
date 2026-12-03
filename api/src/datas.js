const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Data (YYYY-MM-DD) de um instante no fuso de São Paulo. */
export const dataSP = (instante) => fmt.format(new Date(instante));
export const hojeSP = () => dataSP(Date.now());
export const mesAtualSP = () => hojeSP().slice(0, 7);

export const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');

const MESES = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO',
  'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];
export const mesExtenso = (mes) => `${MESES[Number(mes.slice(5)) - 1]} ${mes.slice(0, 4)}`;

export const moedaBR = (v) =>
  v == null ? '' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
