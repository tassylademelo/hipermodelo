# Hipermodelo

**A documentação do seu modelo Power BI em hipertexto.** Arraste um arquivo `.pbit` e receba um documento técnico completo (fontes, relacionamentos, dicionário de dados, medidas e páginas do relatório), com tudo ligado por links e no padrão visual do Design System gov.br.

O arquivo é lido **só no seu navegador**: nada é enviado para a internet.

👉 **[Usar o Hipermodelo](https://tassylademelo.github.io/hipermodelo/)** · [Ver um documento de exemplo](https://tassylademelo.github.io/hipermodelo/exemplo.html) · [Baixar para usar offline](https://github.com/tassylademelo/hipermodelo/releases/latest)

![Página inicial do Hipermodelo](docs/tela-inicial.png)

---

## Como usar

1. No **Power BI Desktop**, abra o relatório e vá em **Arquivo › Exportar › Modelo do Power BI**. Isso gera um arquivo `.pbit`, que leva o modelo e o layout do relatório, mas **não os dados**.
2. Abra o Hipermodelo, clique em **Começar agora** e arraste o `.pbit` para a área indicada. Para ir direto à tela de geração, use o endereço terminado em `#gerar`.
3. Confira a pré-visualização e clique em **Baixar documento (.html)**.

O documento gerado é um único arquivo HTML: abre em qualquer navegador, pode ser enviado por e-mail e pode ser impresso ou salvo em PDF pelo próprio navegador.

> O `.pbix` não serve: o modelo dentro dele fica em formato binário fechado. Use sempre o `.pbit`. Arquivos `model.bim` também são aceitos (sem a seção de relatório).

### Opções

Em **Opções do documento** você pode:

- trocar o nome do modelo exibido e a trilha de navegação (breadcrumb);
- ocultar os endereços de servidor nas strings de conexão;
- ocultar a data de geração do documento;
- incluir ou não a seção de páginas e visuais.

![Tela de geração](docs/tela-hipermodelo.png)

## O que o documento traz

| Seção | Conteúdo |
|---|---|
| 1. Visão geral | Guia de leitura, resumo em linguagem simples, números gerais e ficha técnica explicada item a item |
| 2. Fontes e linhagem | Origem de cada tabela e os tratamentos do Power Query em formato **de → para** |
| 3. Modelo e relacionamentos | Diagrama do modelo, relacionamentos (com tradução em linguagem simples), tabelas automáticas de data e RLS |
| 4. Dicionário de dados | Uma ficha por tabela: papel no modelo, ligações, código de origem e colunas com significado, tipo, formato e uso no relatório |
| 5. Catálogo de medidas | O que cada medida calcula (descrição oficial ou leitura automática), dependências, onde aparece no relatório e a fórmula DAX |
| 6. Páginas e visuais | Esquema de cada página, tipo e título de cada visual, campos exibidos e filtros |
| 7. Glossário | Termos técnicos explicados para quem não é da área de dados |

Cada seção começa com um resumo em linguagem simples e segue com o detalhamento técnico. O documento tem tema claro e escuro, sumário recolhível e busca de medidas.

| | |
|---|---|
| ![Visão geral](docs/documento-visao-geral.png) | ![Tratamentos de → para](docs/documento-de-para.png) |
| ![Diagrama do modelo](docs/documento-diagrama.png) | ![Catálogo de medidas](docs/documento-medidas.png) |

## Privacidade

- O Hipermodelo é uma página estática. O `.pbit` é aberto e processado pelo seu navegador e **não é enviado a nenhum servidor**.
- O `.pbit` não contém os dados do relatório, só a estrutura (tabelas, colunas, fórmulas, consultas e layout).
- As strings de conexão podem conter endereços de servidor. Use a opção **Ocultar servidores** antes de compartilhar o documento fora da equipe. Se não quiser divulgar quando o documento foi gerado, use **Ocultar a data de geração**.
- A página carrega as fontes Rawline (CDN do gov.br) e Raleway (Google Fonts). Sem internet, o navegador usa uma fonte do sistema e tudo continua funcionando.

## Limitações conhecidas

- **Itens deduzidos:** o significado provável das colunas (sinal ≈), a leitura automática das medidas, o papel das tabelas e o diagrama são deduzidos pelo Hipermodelo e devem ser conferidos. Quanto mais descrições estiverem preenchidas no Power BI, mais o documento usa o texto oficial.
- **Relatórios com conexão dinâmica** (live connection a um modelo publicado ou ao Analysis Services) não trazem o modelo no arquivo; exporte o `.pbit` do arquivo que contém o modelo.
- **Formato PBIR** (novo formato de relatório): o suporte existe, mas ainda não foi validado com arquivos reais.
- **Páginas de detalhamento (drillthrough)** ainda não são identificadas.
- **Tipo original nas alterações de tipo:** o Power Query só registra o tipo novo, então o “De” mostra “tipo da origem”.
- **Navegadores:** é preciso uma versão recente do Edge, Chrome, Firefox ou Safari (o Hipermodelo usa a descompactação nativa do navegador).

Encontrou um problema? Abra uma [issue](https://github.com/tassylademelo/hipermodelo/issues) descrevendo o que aconteceu. **Não anexe arquivos `.pbit` de clientes ou órgãos**; se precisar, monte um exemplo fictício.

## Estrutura do repositório

```
src/
  index.template.html   tela do Hipermodelo (estrutura, tela de geração e navegação)
  intro.html            página de apresentação
  intro.css             estilos e animações da apresentação
  engine.js             leitura do .pbit e montagem do documento
  doc.css               estilos do documento gerado (tokens do DS gov.br)
  doc-runtime.js        interações do documento (menu, tema, busca)
tools/gerar_exemplo.py  gera o .pbit fictício de exemplo
tests/smoke.js          teste automático com navegador (Playwright)
examples/               .pbit fictício e o documento gerado a partir dele
docs/                   capturas de tela usadas neste README
build.py                junta tudo em um único HTML (dist/index.html)
```

## Desenvolvimento

Requisitos: Python 3.8+ para montar e Node.js 18+ para o teste automático.

```bash
python build.py                 # gera dist/index.html e dist/hipermodelo.html
python tools/gerar_exemplo.py   # recria examples/exemplo-obras-municipais.pbit
npm install && npx playwright install chromium
npm test                        # carrega o exemplo e confere o documento
node tests/smoke.js --salvar    # também atualiza examples/exemplo-documentacao.html e as capturas em docs/
```

Edite os arquivos em `src/` e rode `python build.py`. Não edite `dist/`: a pasta é gerada.

## Publicação

- **Site:** a cada push na branch `main`, o GitHub Actions monta o Hipermodelo, roda o teste e publica no GitHub Pages. Para ativar, vá em **Settings › Pages › Build and deployment › Source** e escolha **GitHub Actions**.
- **Versões para baixar:** atualize o arquivo `VERSION`, vá em **Releases › Draft a new release**, crie a tag (por exemplo `v1.0.0`) e publique. O Actions anexa automaticamente o `hipermodelo.html` (uso offline) e o `.pbit` de exemplo.

## Créditos e licença

- Código sob a licença [MIT](LICENSE).
- Padrão visual baseado no [Design System gov.br](https://www.gov.br/ds/) (licença MIT). Veja [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- **O Hipermodelo é uma ferramenta independente**, sem vínculo oficial com o Governo Federal nem com a Microsoft. Power BI é marca registrada da Microsoft Corporation.
