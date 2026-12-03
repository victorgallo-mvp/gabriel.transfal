"""Extrai o histórico que o Gabriel produzia em Word/PDF antes do sistema.

Entrada:  pasta com os PDFs individuais (uma subpasta por mês) e pasta com os resumos mensais.
Saída:    <destino>/historico.json + <destino>/fotos/<AAAA-MM>/<frota>/<tipo>.<ext>

Uso (precisa de PyMuPDF):
    python3 -I extrair.py "<pasta CHECK-LIST 2026>" "<pasta RESUMO CHECK-LIST 2026>" <destino>

O carregamento no banco é feito depois por scripts/importar-historico.js.
"""
import json
import os
import re
import sys
import unicodedata

import fitz

MESES = ['JANEIRO', 'FEVEREIRO', 'MARCO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO',
         'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO']
DATA_RE = re.compile(r'(\d{2})/(\d{2})/(\d{4})')
PLACA_RE = re.compile(r'^[A-Z]{3}\d[A-Z0-9]\d{2}$')


def sem_acento(texto):
    return ''.join(c for c in unicodedata.normalize('NFD', texto) if unicodedata.category(c) != 'Mn')


def mes_do_nome(nome):
    """'CHECK-LIST MARÇO 2026' -> '2026-03'"""
    limpo = sem_acento(nome.upper())
    ano = re.search(r'(20\d{2})', limpo)
    for i, mes in enumerate(MESES):
        if mes in limpo and ano:
            return f'{ano.group(1)}-{i + 1:02d}'
    return None


def data_iso(texto):
    m = DATA_RE.search(texto or '')
    return f'{m.group(3)}-{m.group(2)}-{m.group(1)}' if m else None


def juntar_linhas(texto):
    """Desfaz as quebras de linha das células do Word (inclusive palavras hifenizadas)."""
    saida = ''
    for linha in (l.strip() for l in (texto or '').split('\n')):
        if not linha:
            continue
        if saida.endswith('-'):
            saida += linha
        else:
            saida += (' ' if saida else '') + linha
    return re.sub(r'\s+', ' ', saida).strip()


def ler_checklist(caminho, pasta_fotos):
    doc = fitz.open(caminho)
    texto = '\n'.join(p.get_text() for p in doc)
    linhas = [l.strip() for l in texto.split('\n')]
    reg = {'data': None, 'frota': None, 'placa': None, 'situacao': None, 'descricao': '', 'fotos': [], 'avisos': []}

    # Faixa de identificação: DATA / FROTA / PLACA / SITUAÇÃO e, logo abaixo, os quatro valores.
    for i, linha in enumerate(linhas):
        if sem_acento(linha.upper()) == 'SITUACAO':
            valores = [l for l in linhas[i + 1:i + 8] if l][:4]
            for v in valores:
                if DATA_RE.fullmatch(v):
                    reg['data'] = data_iso(v)
                elif re.fullmatch(r'\d{2,4}', v):
                    reg['frota'] = int(v)
                elif sem_acento(v.upper()) in ('REGULAR', 'IRREGULAR'):
                    reg['situacao'] = sem_acento(v.upper())
                elif PLACA_RE.match(v.upper().replace('-', '').replace(' ', '')) or reg['placa'] is None:
                    reg['placa'] = v.upper().replace('-', '').replace(' ', '')
            break

    for i, linha in enumerate(linhas):
        if sem_acento(linha.upper()) == 'DESCRICAO':
            reg['descricao'] = juntar_linhas('\n'.join(linhas[i + 1:]))
            break

    # Fotos: a posição na página diz qual é qual (modelo fixo do Word).
    detalhes = 0
    for pagina in doc:
        rotulos = []
        for x0, y0, x1, y1, palavra, *_ in pagina.get_text('words'):
            rotulos.append((x0, y0, sem_acento(palavra.upper())))
        imagens = []
        for img in pagina.get_images(full=True):
            for r in pagina.get_image_rects(img[0]):
                if r.width > 80 and r.height > 80:
                    imagens.append((round(r.y0), round(r.x0), img[0]))
        for y, x, xref in sorted(imagens):
            # rótulo mais próximo acima da foto, na mesma coluna
            acima = [(y - ry, palavra) for rx, ry, palavra in rotulos
                     if ry < y + 4 and abs((rx < 300) - (x < 300)) == 0 or
                     (ry < y + 4 and palavra == 'CENTRAL')]
            candidatos = sorted((d, p) for d, p in acima
                                if p in ('CENTRAL', 'ESQUERDA', 'DIREITA', 'TRASEIRA', 'DETALHES') and d < 60)
            chave = candidatos[0][1] if candidatos else None
            tipo = {'CENTRAL': 'dianteira', 'ESQUERDA': 'lateral_esq', 'DIREITA': 'lateral_dir',
                    'TRASEIRA': 'traseira', 'DETALHES': 'detalhe'}.get(chave)
            if tipo is None and pagina.number > 0:
                # rótulo ficou no pé da página anterior: vale a posição na grade do modelo
                linha = sorted({iy for iy, _, _ in imagens}).index(y)
                tipo = [['lateral_esq', 'lateral_dir'], ['traseira', 'detalhe']][min(linha, 1)][x >= 300] if linha < 2 else 'detalhe'
                if any(p == 'TRASEIRA' for _, _, p in rotulos) and linha == 0 and not any(p == 'ESQUERDA' for _, _, p in rotulos):
                    tipo = 'lateral_esq' if x < 300 else 'lateral_dir'
            if tipo is None or any(f['tipo'] == tipo for f in reg['fotos'] if tipo != 'detalhe'):
                tipo = 'detalhe'
            if tipo == 'detalhe':
                detalhes += 1
            nome = tipo if tipo != 'detalhe' else f'detalhe-{detalhes}'
            dados = doc.extract_image(xref)
            ext = 'jpg' if dados['ext'] in ('jpeg', 'jpg') else dados['ext']
            os.makedirs(pasta_fotos, exist_ok=True)
            destino = os.path.join(pasta_fotos, f'{nome}.{ext}')
            with open(destino, 'wb') as arq:
                arq.write(dados['image'])
            reg['fotos'].append({'tipo': tipo, 'arquivo': destino})
    return reg


def ler_resumo(caminho):
    """Lê a tabela do resumo mensal: uma linha por cavalo."""
    doc = fitz.open(caminho)
    linhas = []
    for pagina in doc:
        for tabela in pagina.find_tables().tables:
            for celulas in tabela.extract():
                celulas = [(c or '').strip() for c in celulas]
                if len(celulas) < 6 or sem_acento(celulas[0].upper()).startswith('CAVALO'):
                    continue
                placa, frota, data, situacao, obs, ordens = celulas[:6]
                if not re.fullmatch(r'\d{2,4}', frota):
                    # linha partida entre duas páginas: continua a anterior
                    if linhas and not placa and not frota:
                        linhas[-1]['_obs'] += '\n' + obs
                        linhas[-1]['_os'] += '\n' + ordens
                        continue
                    if not placa:
                        continue
                linhas.append({
                    'placa': placa.upper().replace('-', '').replace(' ', ''),
                    'frota': int(frota) if frota.isdigit() else None,
                    'data': data_iso(data), 'situacao': sem_acento(juntar_linhas(situacao).upper()),
                    '_obs': obs, '_os': ordens,
                })
    for l in linhas:
        l['observacao'] = juntar_linhas(l.pop('_obs'))
        # "ORDEM DE SERVIÇO REALIZADA": blocos "DD/MM/AAAA" + descrição
        ordens, atual = [], None
        for parte in l.pop('_os').split('\n'):
            parte = parte.strip()
            if not parte:
                continue
            if DATA_RE.fullmatch(parte):
                atual = {'data': data_iso(parte), '_d': ''}
                ordens.append(atual)
            else:
                m = DATA_RE.match(parte)
                if m and atual is None or (m and parte.startswith(m.group(0)) and len(parte) > 10):
                    atual = {'data': data_iso(parte), '_d': parte[m.end():].lstrip(' -:')}
                    ordens.append(atual)
                    continue
                if atual is None:
                    atual = {'data': None, '_d': ''}
                    ordens.append(atual)
                atual['_d'] += '\n' + parte
        l['ordens'] = [{'data': o['data'], 'descricao': juntar_linhas(o['_d'])} for o in ordens]
    return linhas


def main():
    pasta_checklists, pasta_resumos, destino = sys.argv[1:4]
    saida = {'checklists': [], 'resumos': {}, 'ignorados': []}

    for sub in sorted(os.listdir(pasta_checklists)):
        caminho_sub = os.path.join(pasta_checklists, sub)
        mes = mes_do_nome(sub)
        if not os.path.isdir(caminho_sub) or not mes:
            continue
        for nome in sorted(os.listdir(caminho_sub)):
            if not nome.lower().endswith('.pdf'):
                continue
            tmp = os.path.join(destino, 'fotos', mes, '_tmp')
            try:
                reg = ler_checklist(os.path.join(caminho_sub, nome), tmp)
            except Exception as erro:  # arquivo corrompido não derruba a carga
                saida['ignorados'].append({'arquivo': f'{sub}/{nome}', 'motivo': str(erro)})
                continue
            reg['mes'] = mes
            reg['arquivo'] = f'{sub}/{nome}'
            # o nome do arquivo traz a frota (ou a placa, quando o cavalo ainda não tinha número)
            m = re.match(r'FROTA\s*(\d+)', nome, re.I)
            reg['frota_arquivo'] = int(m.group(1)) if m else None
            chave = str(reg['frota'] or reg['frota_arquivo'] or reg['placa'] or nome)
            final = os.path.join(destino, 'fotos', mes, chave)
            if os.path.isdir(tmp):
                if os.path.isdir(final):
                    reg['avisos'].append('mais de um PDF para o mesmo cavalo no mês')
                    final += '-b'
                os.rename(tmp, final)
                for f in reg['fotos']:
                    f['arquivo'] = os.path.relpath(f['arquivo'].replace(tmp, final), destino)
            saida['checklists'].append(reg)

    for nome in sorted(os.listdir(pasta_resumos)):
        mes = mes_do_nome(nome)
        if nome.lower().endswith('.pdf') and mes:
            saida['resumos'][mes] = {'arquivo': nome, 'linhas': ler_resumo(os.path.join(pasta_resumos, nome))}

    with open(os.path.join(destino, 'historico.json'), 'w', encoding='utf-8') as arq:
        json.dump(saida, arq, ensure_ascii=False, indent=1)
    print(f"{len(saida['checklists'])} checklists, {len(saida['resumos'])} resumos, "
          f"{len(saida['ignorados'])} ignorados -> {destino}")


if __name__ == '__main__':
    main()
