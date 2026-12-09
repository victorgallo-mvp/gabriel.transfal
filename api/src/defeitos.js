// Classificação automática da peça/serviço a partir da descrição livre da OS.
// Uma OS pode cair em mais de uma categoria (ex.: "estribo e para-choque").
const CATEGORIAS = [
  ['Para-choque', /PARA[\s-]?CHOQUE/],
  ['Bigode', /BIGODE/],
  ['Estribo', /ESTRIBO/],
  ['Para-lama', /PARA[\s-]?LAMA|PARALAMA/],
  ['Retrovisor', /RETROVISOR/],
  ['Farol e lanterna', /FAROL|LANTERNA|SINALEIRA/],
  ['Grade', /GRADE/],
  ['Cabine e portas', /CABINE|PORTA\b|TETO|DEFLETOR|SPOILER|AEROF/],
  ['Capa e acabamento', /CAPA|ACABAMENTO|TAMPA|MOLDURA/],
  ['Chassi e suportes', /CHASSI|SUPORTE|TRA[CÇ][AÃ]O/],
  ['Lavagem e polimento', /LAVAGEM|POLIMENTO|FAIXA|ADESIV/],
];

const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

export function categoriasDoDefeito(descricao) {
  const texto = semAcento(descricao);
  const achadas = CATEGORIAS.filter(([, re]) => re.test(texto)).map(([nome]) => nome);
  return achadas.length ? achadas : ['Outros'];
}
