#!/usr/bin/env python3
"""Gera examples/exemplo-obras-municipais.pbit: um modelo 100% fictício para testar e demonstrar o Hipermodelo.

O .pbit é um ZIP; o Power BI Desktop grava DataModelSchema e Report/Layout em UTF-16 LE, e é assim que fazemos aqui.
Uso: python tools/gerar_exemplo.py
"""
import json
import pathlib
import uuid
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'examples' / 'exemplo-obras-municipais.pbit'


def lt():
    return str(uuid.uuid4())


def col(name, dt, fmt=None, **kw):
    c = {'name': name, 'dataType': dt, 'sourceColumn': name, 'lineageTag': lt(), 'summarizeBy': 'none'}
    if fmt:
        c['formatString'] = fmt
    c.update(kw)
    return c


def m_pg(schema, table, steps=''):
    return [
        'let',
        '    Fonte = PostgreSQL.Database(Servidor, "obras"),',
        f'    Tabela = Fonte{{[Schema="{schema}",Item="{table}"]}}[Data]' + (',' if steps else ''),
        *([steps] if steps else []),
        'in',
        '    ' + ('Resultado' if steps else 'Tabela'),
    ]


tables = [
    {
        'name': 'Municípios', 'lineageTag': lt(), 'description': 'Cadastro dos municípios atendidos pelo programa.',
        'columns': [col('id_municipio', 'int64', description='Código IBGE do município.'), col('nm_municipio', 'string'), col('sg_uf', 'string'),
                    col('nm_regiao', 'string'), col('qt_populacao', 'int64', '#,0')],
        'hierarchies': [{'name': 'Localização', 'levels': [{'name': 'Região', 'ordinal': 0, 'column': 'nm_regiao'}, {'name': 'UF', 'ordinal': 1, 'column': 'sg_uf'}, {'name': 'Município', 'ordinal': 2, 'column': 'nm_municipio'}]}],
        'partitions': [{'name': 'p', 'mode': 'import', 'source': {'type': 'm', 'expression': m_pg('cadastro', 'municipio',
            '    Resultado = Table.TransformColumns(Tabela, {{"nm_municipio", Text.Proper, type text}})')}}],
    },
    {
        'name': 'Programas', 'lineageTag': lt(),
        'columns': [col('id_programa', 'int64'), col('nm_programa', 'string'), col('ds_eixo', 'string'), col('ano_lancamento', 'int64')],
        'partitions': [{'name': 'p', 'mode': 'import', 'source': {'type': 'm', 'expression': m_pg('cadastro', 'programa')}}],
    },
    {
        'name': 'Obras', 'lineageTag': lt(), 'description': 'Uma linha por obra contratada.',
        'columns': [col('id_obra', 'int64'), col('id_municipio', 'int64'), col('id_programa', 'int64'), col('ds_obra', 'string'),
                    col('st_obra', 'string'), col('dt_inicio', 'dateTime', 'dd/MM/yyyy'), col('dt_previsao_fim', 'dateTime', 'dd/MM/yyyy'),
                    col('vl_contratado', 'decimal', 'R$ #,0.00'), col('pc_execucao_fisica', 'double', '0.0%'),
                    {'type': 'calculated', 'name': 'Faixa de execução', 'dataType': 'string', 'lineageTag': lt(),
                     'expression': ['SWITCH(', '    TRUE(),', '    Obras[pc_execucao_fisica] >= 1, "Concluída",', '    Obras[pc_execucao_fisica] >= 0.5, "Mais da metade",', '    "Início"', ')']}],
        'partitions': [{'name': 'p', 'mode': 'import', 'source': {'type': 'm', 'expression': m_pg('obras', 'obra', '\n'.join([
            '    Renomeadas = Table.RenameColumns(Tabela, {{"situacao", "st_obra"}, {"valor", "vl_contratado"}}),',
            '    Tipos = Table.TransformColumnTypes(Renomeadas, {{"dt_inicio", type date}, {"dt_previsao_fim", type date}, {"vl_contratado", Currency.Type}}),',
            '    SemCanceladas = Table.SelectRows(Tipos, each [st_obra] <> "CANCELADA"),',
            '    Situacao = Table.ReplaceValue(SemCanceladas, "EM_EXECUCAO", "Em execução", Replacer.ReplaceText, {"st_obra"}),',
            '    Resultado = Table.RemoveColumns(Situacao, {"usuario_cadastro", "dh_ultima_alteracao"})']))}}],
    },
    {
        'name': 'Pagamentos', 'lineageTag': lt(),
        'columns': [col('id_pagamento', 'int64'), col('id_obra', 'int64'), col('dt_pagamento', 'dateTime', 'dd/MM/yyyy'),
                    col('dt_empenho', 'dateTime', 'dd/MM/yyyy'), col('vl_pago', 'decimal', 'R$ #,0.00')],
        'partitions': [{'name': 'p', 'mode': 'import', 'source': {'type': 'm', 'expression': [
            'let',
            '    Fonte = Value.NativeQuery(PostgreSQL.Database(Servidor, "obras"), "SELECT p.id_pagamento, p.id_obra, p.dt_pagamento, p.dt_empenho, p.vl_pago FROM financeiro.pagamento p WHERE p.vl_pago > 0", null, [EnableFolding=true])',
            'in',
            '    Fonte']}}],
    },
    {
        'name': 'Calendário', 'lineageTag': lt(), 'description': 'Tabela de datas do modelo.',
        'columns': [{'type': 'calculatedTableColumn', 'name': 'Data', 'dataType': 'dateTime', 'sourceColumn': '[Data]', 'formatString': 'dd/MM/yyyy', 'lineageTag': lt()},
                    {'type': 'calculatedTableColumn', 'name': 'Ano', 'dataType': 'int64', 'sourceColumn': '[Ano]', 'lineageTag': lt()},
                    {'type': 'calculatedTableColumn', 'name': 'Mês', 'dataType': 'string', 'sourceColumn': '[Mês]', 'lineageTag': lt(), 'sortByColumn': 'Nº Mês'},
                    {'type': 'calculatedTableColumn', 'name': 'Nº Mês', 'dataType': 'int64', 'sourceColumn': '[Nº Mês]', 'isHidden': True, 'lineageTag': lt()}],
        'partitions': [{'name': 'p', 'mode': 'import', 'source': {'type': 'calculated', 'expression': [
            'ADDCOLUMNS(', '    CALENDAR(MIN(Obras[dt_inicio]), MAX(Obras[dt_previsao_fim])),', '    "Ano", YEAR([Date]),',
            '    "Mês", FORMAT([Date], "mmm"),', '    "Nº Mês", MONTH([Date])', ')']}}],
    },
    {
        'name': 'Controle de Atualização', 'lineageTag': lt(),
        'columns': [col('DataHoraAtualizacao', 'dateTime', 'dd/MM/yyyy HH:mm')],
        'partitions': [{'name': 'p', 'mode': 'import', 'source': {'type': 'm', 'expression': [
            'let', '    Agora = DateTimeZone.RemoveZone(DateTimeZone.SwitchZone(DateTimeZone.FixedUtcNow(), -3)),',
            '    Resultado = #table(type table [DataHoraAtualizacao = datetime], {{Agora}})', 'in', '    Resultado']}}],
    },
]

measures = [
    ('Total de Obras', 'DISTINCTCOUNT(Obras[id_obra])', '#,0', 'Quantidade de obras contratadas no filtro atual.'),
    ('Valor Contratado', 'SUM(Obras[vl_contratado])', 'R$ #,0.00', None),
    ('Valor Pago', 'SUM(Pagamentos[vl_pago])', 'R$ #,0.00', None),
    ('% Pago', 'DIVIDE([Valor Pago], [Valor Contratado])', '0.0%', 'Percentual do valor contratado que já foi pago.'),
    ('Obras Concluídas', 'CALCULATE([Total de Obras], Obras[st_obra] = "Concluída")', '#,0', None),
    ('Pagamentos por Empenho', 'CALCULATE([Valor Pago], USERELATIONSHIP(Pagamentos[dt_empenho], \'Calendário\'[Data]))', 'R$ #,0.00', None),
    ('Execução Média', 'AVERAGE(Obras[pc_execucao_fisica])', '0.0%', None),
    ('Total de Obras Card', 'FORMAT([Total de Obras], "#,0")', None, None),
    ('Valor Pago Card', 'FORMAT([Valor Pago] / 1000000, "R$ #,0.0") & " mi"', None, None),
    ('Cor Execução', 'IF([Execução Média] >= 0.5, "#168821", "#E52207")', None, None),
    ('Barra Execução HTML', '"<div style=\'width:" & FORMAT([Execução Média], "0%") & ";background:#1351B4;height:8px\'></div>"', None, None),
    ('Teste Total Linhas', 'COUNTROWS(Obras)', None, None),
]
tables.append({'name': 'Medidas', 'lineageTag': lt(),
               'columns': [{'type': 'calculatedTableColumn', 'name': 'Column', 'dataType': 'string', 'isHidden': True, 'sourceColumn': '[Column]'}],
               'partitions': [{'name': 'p', 'mode': 'import', 'source': {'type': 'calculated', 'expression': 'ROW("Column", BLANK())'}}],
               'measures': [dict({'name': n, 'expression': e, 'lineageTag': lt()}, **({'formatString': f} if f else {}), **({'description': d} if d else {})) for n, e, f, d in measures]})

relationships = [
    {'name': lt(), 'fromTable': 'Obras', 'fromColumn': 'id_municipio', 'toTable': 'Municípios', 'toColumn': 'id_municipio'},
    {'name': lt(), 'fromTable': 'Obras', 'fromColumn': 'id_programa', 'toTable': 'Programas', 'toColumn': 'id_programa'},
    {'name': lt(), 'fromTable': 'Pagamentos', 'fromColumn': 'id_obra', 'toTable': 'Obras', 'toColumn': 'id_obra'},
    {'name': lt(), 'fromTable': 'Pagamentos', 'fromColumn': 'dt_pagamento', 'toTable': 'Calendário', 'toColumn': 'Data'},
    {'name': lt(), 'fromTable': 'Pagamentos', 'fromColumn': 'dt_empenho', 'toTable': 'Calendário', 'toColumn': 'Data', 'isActive': False},
    {'name': lt(), 'fromTable': 'Obras', 'fromColumn': 'dt_inicio', 'toTable': 'Calendário', 'toColumn': 'Data', 'isActive': False},
]

model = {
    'name': 'SemanticModel', 'compatibilityLevel': 1567,
    'model': {
        'culture': 'pt-BR', 'defaultPowerBIDataSourceVersion': 'powerBI_V3', 'tables': tables, 'relationships': relationships,
        'roles': [{'name': 'Gestor estadual', 'modelPermission': 'read',
                   'tablePermissions': [{'name': 'Municípios', 'filterExpression': 'Municípios[sg_uf] IN {"SP", "RJ", "MG"}'}]}],
        'expressions': [{'name': 'Servidor', 'kind': 'm', 'expression': '"db-obras.exemplo.local:5432" meta [IsParameterQuery=true, Type="Text", IsParameterQueryRequired=true]'}],
        'annotations': [{'name': 'PBIDesktopVersion', 'value': '2.148.0.0 (exemplo)'}],
    },
}

# ---------- relatório ----------
def m(n):
    return {'Measure': {'Expression': {'SourceRef': {'Source': 'm'}}, 'Property': n}, 'Name': f'Medidas.{n}'}


def c(alias, table, n):
    return {'Column': {'Expression': {'SourceRef': {'Source': alias}}, 'Property': n}, 'Name': f'{table}.{n}'}


def visual(vtype, frm, sel, x, y, w, h, title=None, objects=None, filters=None):
    sv = {'visualType': vtype, 'projections': {'Values': [{'queryRef': s['Name']} for s in sel]}, 'prototypeQuery': {'Version': 2, 'From': frm, 'Select': sel}}
    if title:
        sv['vcObjects'] = {'title': [{'properties': {'text': {'expr': {'Literal': {'Value': f"'{title}'"}}}}}]}
    if objects:
        sv['objects'] = objects
    cfg = {'name': uuid.uuid4().hex[:20], 'layouts': [{'id': 0, 'position': {'x': x, 'y': y, 'width': w, 'height': h}}], 'singleVisual': sv}
    return {'x': x, 'y': y, 'z': 0, 'width': w, 'height': h, 'config': json.dumps(cfg, ensure_ascii=False), 'filters': json.dumps(filters or [], ensure_ascii=False)}


M_, O_, MU, P_, CA = ({'Name': 'm', 'Entity': 'Medidas', 'Type': 0}, {'Name': 'o', 'Entity': 'Obras', 'Type': 0},
                      {'Name': 'u', 'Entity': 'Municípios', 'Type': 0}, {'Name': 'p', 'Entity': 'Programas', 'Type': 0},
                      {'Name': 'c', 'Entity': 'Calendário', 'Type': 0})
cor = {'dataPoint': [{'properties': {'fill': {'solid': {'color': {'expr': {'Measure': {'Expression': {'SourceRef': {'Entity': 'Medidas'}}, 'Property': 'Cor Execução'}}}}}}}]}
texto = {'general': [{'properties': {'paragraphs': [{'textRuns': [{'value': 'Painel de Obras Municipais — dados fictícios'}]}]}}]}

pg1 = [
    visual('textbox', [], [], 20, 10, 700, 50, objects=texto),
    visual('card', [M_], [m('Total de Obras Card')], 20, 70, 290, 110, 'Obras contratadas'),
    visual('card', [M_], [m('Valor Pago Card')], 330, 70, 290, 110, 'Valor pago'),
    visual('card', [M_], [m('% Pago')], 640, 70, 290, 110, '% do contratado já pago'),
    visual('slicer', [MU], [c('u', 'Municípios', 'sg_uf')], 950, 70, 310, 110, 'UF'),
    visual('clusteredBarChart', [P_, M_], [c('p', 'Programas', 'nm_programa'), m('Valor Contratado')], 20, 200, 610, 300, 'Valor contratado por programa'),
    visual('lineChart', [CA, M_], [c('c', 'Calendário', 'Mês'), m('Valor Pago'), m('Pagamentos por Empenho')], 650, 200, 610, 300, 'Pagamentos ao longo do ano'),
    visual('clusteredColumnChart', [MU, M_], [c('u', 'Municípios', 'nm_regiao'), m('Execução Média')], 20, 520, 610, 180, 'Execução física por região', objects=cor),
    visual('htmlContent443BE3AD55E043BF878BED274D3A6855', [M_], [m('Barra Execução HTML')], 650, 520, 610, 180),
]
pg2 = [
    visual('tableEx', [O_, MU, M_], [c('o', 'Obras', 'ds_obra'), c('u', 'Municípios', 'nm_municipio'), c('o', 'Obras', 'Faixa de execução'), m('Valor Contratado'), m('Valor Pago')], 20, 20, 1240, 600, 'Detalhamento das obras',
           filters=[{'name': 'f', 'expression': {'Column': {'Expression': {'SourceRef': {'Entity': 'Obras'}}, 'Property': 'st_obra'}}, 'type': 'Categorical'}]),
]
pg3 = [visual('multiRowCard', [O_, M_], [c('o', 'Obras', 'ds_obra'), m('Valor Pago')], 0, 0, 320, 240)]

layout = {
    'id': 0,
    'sections': [
        {'name': 'ReportSection1', 'displayName': 'Visão geral', 'ordinal': 0, 'width': 1280, 'height': 720, 'displayOption': 1, 'visualContainers': pg1, 'config': '{}', 'filters': '[]'},
        {'name': 'ReportSection2', 'displayName': 'Obras em detalhe', 'ordinal': 1, 'width': 1280, 'height': 720, 'displayOption': 1, 'visualContainers': pg2, 'config': '{}',
         'filters': json.dumps([{'name': 'pf', 'expression': {'Column': {'Expression': {'SourceRef': {'Entity': 'Programas'}}, 'Property': 'ds_eixo'}}, 'type': 'Categorical'}])},
        {'name': 'ReportSection3', 'displayName': 'Dica - Obra', 'ordinal': 2, 'width': 320, 'height': 240, 'displayOption': 3, 'visualContainers': pg3,
         'config': json.dumps({'visibility': 1, 'objects': {'pageSize': [{'properties': {'type': {'expr': {'Literal': {'Value': "'Tooltip'"}}}}}]}}), 'filters': '[]'},
    ],
    'config': json.dumps({'version': '5.59', 'themeCollection': {'baseTheme': {'name': 'CY24SU10'}, 'customTheme': {'name': 'Tema_Exemplo_Obras4815162342108.json'}}}),
    'filters': json.dumps([{'name': 'rf', 'expression': {'Column': {'Expression': {'SourceRef': {'Entity': 'Calendário'}}, 'Property': 'Ano'}}, 'type': 'Categorical'}]),
}


def u16(s):
    return s.encode('utf-16-le')


OUT.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('Version', u16('1.28'))
    z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
    z.writestr('DataModelSchema', u16(json.dumps(model, ensure_ascii=False, indent=2)))
    z.writestr('Report/Layout', u16(json.dumps(layout, ensure_ascii=False)))
    z.writestr('Report/StaticResources/RegisteredResources/Tema_Exemplo_Obras4815162342108.json',
               json.dumps({'name': 'Tema Exemplo Obras', 'dataColors': ['#1351B4', '#168821', '#FFCD07']}, ensure_ascii=False))
    z.writestr('Settings', u16('{}'))
    z.writestr('Metadata', u16('{}'))
print(f'Exemplo gerado: {OUT}')
