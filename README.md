# Controle de Saúde

Site para organizar a saúde da família: agenda, remédios, medições, exames, fichas e documentos para o ressarcimento do auxílio-saúde do TJRS (Salus). Cada pessoa vê só os próprios dados; um casal pode vincular as contas e escolher, registro por registro, o que compartilhar.

- `index.html` e `app.js`: página e lógica, sem etapa de montagem.
- `carga.js`: carga inicial, que lê e confere os documentos de uma ou mais pastas do computador, com as subpastas.
- `salus.js`: conferência entre a lista de pedidos do Salus e as despesas do site.
- `copia.js`: cópia de segurança (dados e documentos em um arquivo .zip) e o lembrete semanal.
- `banco/`: estrutura e regras de segurança do banco (Supabase), na ordem dos números.
- `testes/`: testes das regras e um servidor local com banco de mentira.

## Colocar no ar

1. GitHub Pages: Settings → Pages → Deploy from a branch → `main`, pasta raiz.
2. Supabase → Authentication → URL Configuration: em **Site URL** e **Redirect URLs**, o endereço do site.
3. Supabase → Authentication → Emails → SMTP Settings: um e-mail de envio próprio. Sem isso, o link de entrada só chega a quem faz parte da equipe do projeto no Supabase.
4. No site, botão **Usuários**: dar acesso às outras pessoas.

Banco novo: rode os arquivos de `banco/` na ordem e inclua o primeiro administrador em `usuarios_autorizados` (e-mail em minúsculas, `admin = true`).

## Testar

```
npm install --no-save @electric-sql/pglite
node testes/regras.mjs     # regras do banco
node testes/crianca.mjs    # criança no login de um dos pais
node testes/funcoes.mjs    # leitura de documentos e cálculos
node testes/fluxos.mjs     # lançar, trocar, excluir e mover, com a conexão ou a pasta falhando
node testes/servidor.mjs
```

Depois abra `http://localhost:8123/?u=ana` e, em outra aba, `?u=beto`.
