# Controle de Saúde

Site estático (GitHub Pages) + Supabase (projeto `saude`). Responder e escrever em português do Brasil, sem jargão.

## Diretrizes
- Simplicidade: `index.html` (página e estilo), `app.js` (lógica), `carga.js` (pasta do computador), `salus.js` (conferência) e `copia.js` (cópia de segurança), sem framework nem montagem.
- Tema escuro sempre, no computador e no celular. Sem rolagem horizontal a 375 px.
- Tela inicial: ícones grandes, escolhidos e ordenados por cada usuário (`ATALHOS` em `app.js`, `perfis.atalhos` no banco).
- A segurança fica no banco (RLS). A chave publicável pode ficar no código; `service_role`, `sb_secret_`, senhas e dados pessoais, nunca.
- Tudo o que vem do banco passa por `esc()` antes de ir para a tela, inclusive horários e listas. A página tem uma política de segurança (`Content-Security-Policy` em `index.html`): biblioteca ou endereço novo precisa entrar nela.
- Criança (`pessoas.crianca`): sem e-mail próprio; os registros ficam no login de quem a cadastrou. Com a ficha compartilhada, o cônjuge vê agenda, remédios, medições e exames (`SEGUE`) e lança os três primeiros e as doses (`CUIDA`); o banco repete a regra (`privado.cuido`, gatilhos em `banco/007_crianca.sql`). Documentos e ressarcimento são só do login dela.
- Ficha com parentesco Cônjuge: "Compartilhar com" (`soEuDe`) passa de uma vez para `casal` as despesas, receitas, anexos e exames dela que estão só para quem lançou. O gatilho `carimbar` só aceita a troca feita pelo dono logado.
- Desfazer o vínculo do casal volta tudo para "só eu" (gatilho `casal_mudou`).
- Mudança no banco: novo arquivo numerado em `banco/`, incluído em `testes/base.mjs`, testado e só então aplicado.
- Registro incompleto pode ser salvo; o que falta aparece como pendência, calculada no banco (`privado.pendencias_*`).
- Anexos vários: tipo `Anexo` em `receitas` (`banco/008_anexos.sql`), só para guardar; não cobra dados de receita nem vale como receita de despesa. Fica na aba própria Anexos, fora do Ressarcimento: são documentos de qualquer assunto, separados pelo tipo escolhido (`receitas.grupo`, `banco/009_tipo_anexo.sql`) ou, sem escolha, pela descrição (`GRUPOS_ANEXO`).
- Fotos e PDFs: bucket privado `documentos`, só o dono abre. Foto é reduzida no aparelho antes de enviar.
- Cópia de segurança: sai de `ENT` e de `D`; tabela nova precisa entrar em `PLANILHAS` (`copia.js`). O lembrete aparece 7 dias depois da última cópia (`perfis.copia_em`).
- CPF: tabela própria `cpfs` (`banco/011_cpf.sql`), que só o dono lê, porque a ficha pode ser compartilhada. A leitura marca `cpf_ok` só quando acha o CPF da pessoa da despesa (`conferirCpf`); com o CPF de outra ficha, avisa e oferece trocar. "Conferir CPF" (`conferirCpfs`) relê, no aparelho, os documentos já lançados; começa sozinha (`conferirSozinho`) ao abrir o Ressarcimento ou salvar CPF ou despesa, uma vez por nota (`localStorage` `saude-cpf-lidas`, sem o CPF).
- Prompt do Vera Health: sem nomes; o texto é só copiado pelo usuário, nunca enviado pelo site.
- Na tela, a outra pessoa do casal é "cônjuge" (não "par").
- Carga inicial: lê a pasta com as subpastas; cada pasta escolhida ou arrastada soma na lista. A lista ainda não lançada fica no navegador (IndexedDB `saude-carga`, por usuário) e é apagada ao lançar, limpar ou sair. PDF digitalizado e foto são lidos pela imagem (tesseract.js, até 3 páginas; resultado numérico de imagem não entra sozinho). Exame de sangue é `d.sangue` na lista e vai para o título, sem campo no banco. Cópia do mesmo laudo (mesma data e mesmos números) vira "Não lançar" (`acharCopias`). "Colar texto" em cada documento recebe a transcrição feita por fora (`lerColado`); o site não chama IA nenhuma. "Copiar prompt" leva o endereço do arquivo (o começo é informado pelo usuário e fica em `localStorage` `saude-pastas`); `.md` de mesmo nome entra por "Carregar .md" ou junto com a pasta, e aí o documento nem é lido (`lerPeloMd`), a não ser que o `.md` não sirva. "Desprezar" tira da lista e dá um comando do PowerShell (`comandoMover`) que move o arquivo, e o `.md` dele, para a subpasta `Lixeira` da pasta onde está; os repetidos vão junto, desde que o original continue no lugar. A leitura pula `Lixeira` (e o prefixo antigo `DESPREZADO - `), sem nada no banco. "Renomear" (um ou todos do filtro) monta "data - tipo - pessoa - descrição" com o que foi conferido na lista ou, nos já lançados, com o que está no banco (`nomeDoDoc`, `nomeDoSite`), mostra para conferir e dá um comando do PowerShell (`comandoRenomear`), que leva o `.md` junto e anota o nome antigo em `Lixeira\nomes anteriores.txt`; ao adicionar a pasta de novo, a lista acompanha o nome (`trocouNome`). "Desfazer nomes" lê essa anotação ao adicionar a pasta (`nomesAnteriores`, `CG.nomes`), e o comando (`comandoDesfazer`) volta ao nome anterior e risca a linha. Ao mudar a leitura, aumentar `LEITURA`. A leitura (pdf.js e tesseract.js, com assinatura conferida) é feita no aparelho; nada é enviado antes de "Lançar". O arquivo guardado leva o código do conteúdo no nome, para não lançar em dobro.
- Pesquisa: campo acima das abas; lê os campos de `ENT` (`BUSCA` em `app.js`), os resultados dos exames e a lista da carga. Roda no aparelho, sobre o que já foi carregado. Tabela nova precisa entrar em `BUSCA`.
- Conferência com o Salus: não há exportação documentada; a leitura procura valor, data e situação em qualquer ordem. Nada muda sem confirmação. Na lista real (dezembro/2026) as colunas são Id, Tipo, Valor, Mês da despesa, Situação e Data última situação: cada pedido começa no Id, a data do fim é da situação, e a despesa lançada usa o mês (dia 1º).

## Regras do Salus/TJRS (conferidas em dezembro/2026)
- Fontes: Atos 046/2021-P, 068/2024-P, 042/2025-P, 008/2026-P e 126/2026-P.
- Medicamento: nota com CPF, só com itens da receita, emitida até 30 dias depois dela; uso contínuo, até 12 meses.
- Consulta e psicoterapia: despesas a partir de 01/10/2026, com nota fiscal ou Receita Saúde (sem exigir receita).
- Um pedido por nota, com a receita dela; o mês da despesa é o mês da nota.
- Prazo: 31 de janeiro do ano seguinte à despesa. Limite mensal individual.
- Vacina e procedimento ambulatorial não são citados nas normas lidas: o site avisa para confirmar com o SASS.
