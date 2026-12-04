# Publicar o Uouestudos com Google Sheets

O site cria e usa uma planilha do Google por meio do Apps Script. A planilha é criada automaticamente na conta Google que publica o Web App.

## Preparar os arquivos

Na pasta do projeto, execute no PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build_apps_script.ps1
```

`ExecutionPolicy Bypass` vale apenas para esse processo e não altera a configuração permanente do PowerShell.

O comando gera `google-apps-script\Index.html` a partir do JavaScript, CSS e imagens de fundo atuais, incorporando os recursos em um único arquivo para o Apps Script.

## Criar o projeto do Apps Script

1. Acesse [script.google.com](https://script.google.com) e crie um projeto independente.
2. No arquivo `Code.gs`, substitua o conteúdo pelo arquivo `google-apps-script\Code.gs` deste projeto.
3. Crie um arquivo HTML chamado `Index` e cole nele o conteúdo gerado em `google-apps-script\Index.html`.
4. Execute `initializeDatabase` no editor do Apps Script e autorize o acesso solicitado ao Google Sheets. A execução cria a planilha e suas abas; o link fica disponível nos registros de execução.
5. Publique em **Implantar > Nova implantação > App da Web**. Selecione **Executar como: eu** e escolha quem poderá acessar. A opção de acesso público permite que qualquer pessoa abra o site e se cadastre.
6. Abra o URL do Web App publicado. No primeiro acesso, o script cria na sua conta a planilha **Uouestudos - Banco de Dados**, com abas para usuários, escolas, publicações, stories, denúncias e avisos.

Para atualizar a interface depois de alterar `app.js` ou `styles.css`, execute novamente o gerador e copie o novo `Index.html` para o Apps Script. Ao alterar `Code.gs`, copie também esse arquivo. Depois crie uma nova versão da implantação.

## Observações

- Abrir `index.html` diretamente continua usando o armazenamento local do navegador. A conexão com a planilha funciona pela URL do Web App publicado.
- O cadastro e a edição de salas usam os rótulos **Nome do Curso** e **Número de Sala**. Os registros existentes são preservados sem migração.
- A criação de salas é restrita a contas administrativas e a contas que já administram uma sala. O Apps Script também verifica a permissão no servidor; no modo local, ela é aplicada pela interface do navegador.
- A planilha guarda os registros em linhas e divide registros grandes em partes para acomodar anexos. O limite de upload continua sendo 500 KB.
- Avisos são exibidos na seção Ajuda; apenas administradores de escolas podem publicar ou remover avisos.
- O ranking das escolas separa nota geral e disciplinas em Humanas, Natureza, Linguagens, Matemática e Base técnica. Administradores editam disciplinas e notas (a Base técnica começa com um componente genérico); só o pódio exibe notas e medalhas. Cada estudante pode ocultar nome e colocação a partir do quarto lugar no próprio perfil.
- O Painel ADM não oferece mais moderação do feed. Em **Editar sala**, administradores podem adicionar contas de alunos já cadastradas, retirar alunos e marcar cada avaliação como ausente, faltou à prova ou sem nota. Também podem localizar um aluno pela busca global e adicioná-lo a uma sala que administram. Esses estados são privados aos administradores; enquanto qualquer avaliação estiver pendente, o aluno fica fora do ranking até a situação ser removida ou uma nota ser lançada. Ao retirar um aluno, as notas e situações dele naquela sala também são removidas.
- Em **Painel ADM → Gerenciar membros**, administradores da sala podem editar nome, usuário, e-mail, biografia e preferência de exibição no ranking, ou retirar um membro daquela sala. A retirada apaga notas e situações somente naquela sala, sem excluir a conta. Apenas JOHN pode rebaixar contas administrativas globalmente; a promoção continua pelo cadastro administrativo e exige senha com UOU. No Apps Script, essas alterações são validadas no servidor.
- Em **Painel ADM → Acessos**, administradores podem gerar links de convite de uso único para alunos sem conta. O link expira em 24 horas e cria um pedido pendente até aprovação; convites não utilizados podem ser revogados. A entrada por código de convite não está disponível. No modo local, os convites são armazenados apenas neste navegador e não oferecem segurança para uso público.
- A aba Administrador do login abre com a palavra-chave UOUNET e permite criar contas administrativas separadas; a senha dessas contas deve conter UOU. O primeiro cadastro administrativo com o nome exibido JOHN recebe o papel permanente de administrador chefe global, que pode administrar todas as salas e avisos. O nome desse perfil fica fixado em JOHN. Os demais administradores precisam ser atribuídos a cada sala na seção **Acessos**. No Apps Script, o papel e as permissões são verificados no servidor; no modo local, o fluxo é apenas uma barreira de interface.
- Para usar a mesma conta de administrador-chefe em outros navegadores ou computadores, publique o app pelo Apps Script e abra o mesmo URL do Web App em cada navegador. A conta e os dados ficam na planilha compartilhada; entre em cada navegador com o usuário/e-mail e a senha da conta. A sessão não é compartilhada entre navegadores, então cada um exige seu próprio login.
- A sessão autenticada é guardada apenas no navegador em que o login foi feito e expira após até seis horas no Apps Script; depois, entre novamente. Não copie tokens de sessão nem compartilhe uma sessão entre navegadores.
- Abrir `index.html` diretamente usa armazenamento local isolado daquele navegador. Contas criadas nesse modo não ficam disponíveis nos outros navegadores nem são migradas automaticamente para a planilha.
- Esta integração é uma base de demonstração, não um sistema de produção. Revise as permissões e as validações do servidor antes de usar informações pessoais ou dados reais.
- Dados já existentes no armazenamento local não são migrados automaticamente para a planilha