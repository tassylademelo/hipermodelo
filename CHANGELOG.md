# Histórico de versões

## 1.1.0

- Nova página de apresentação antes da tela de geração: explica o que o Hipermodelo faz, como funciona em três passos, o que vem no documento e reforça que nenhum arquivo é enviado ou armazenado. O botão **Começar agora** leva à tela de geração (endereço `#gerar`, que também pode ser usado como atalho).
- Nova opção **Ocultar a data de geração do documento**: remove a data da capa, da ficha técnica e do rodapé do documento gerado.
- Atalho **Gerar documentação** no cabeçalho e link **Início** na tela de geração.
- Animações discretas na apresentação, desativadas automaticamente para quem configura o sistema com movimento reduzido.
- Teste automático cobre a apresentação e a nova opção.

## 1.0.0

Primeira versão pública.

- Leitura de arquivos `.pbit` (e `model.bim`) direto no navegador, sem envio de dados.
- Documento em sete seções: visão geral, fontes e linhagem, modelo e relacionamentos, dicionário de dados, catálogo de medidas, páginas e visuais, glossário.
- Resumos em linguagem simples no início de cada seção e explicação de cada item da ficha técnica.
- Tratamentos do Power Query em formato de → para.
- Diagrama do modelo, relacionamentos com tradução em frase e RLS.
- Leitura automática das medidas DAX e significado provável das colunas pelo prefixo do nome.
- Inventário de páginas e visuais com esquema da página, tipo, título, campos e filtros.
- Padrão visual do Design System gov.br, tabelas br-table, tema claro e escuro.
- Opção de ocultar servidores nas strings de conexão.
