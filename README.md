# Aparu’s — atendimento, agenda e painel

Versão 0.3.2, em JavaScript com Node.js. Integra a agenda de atendimento com acesso individual da equipe, relatórios e uma simulação de conversa. O WhatsApp continua desconectado.

Ao publicar mudanças na interface, atualize a versão dos endereços do CSS e dos módulos JavaScript junto com a versão do pacote. O teste de carregamento confere esses endereços para evitar a reutilização de arquivos antigos pelo navegador.

Novos serviços ocupam um horário da grade. O cliente vê o início e o preço. Marcar Plano mensal no cadastro indica preço por mês e restringe pedidos e remarcações a segunda, terça e quarta. A equipe verifica o plano manualmente. Não há cobrança, controle de saldo ou renovação automática.

## Testar no seu computador sem hospedagem

Use Node.js 22 ou 24. Na pasta do projeto, execute npm.cmd ci e depois npm.cmd start no PowerShell. No macOS ou Linux, use npm no lugar de npm.cmd. Abra http://localhost:3000 e use apenas dados fictícios. A demonstração tem catálogo de exemplo próprio. Os preços e pedidos cadastrados no site ficam no MySQL da hospedagem. O WhatsApp ainda não está integrado.

## O que funciona

- Atendimento: serviço → Miguel, Eduardo ou qualquer disponível → identificação → dia e horário livre → revisão → pedido pendente.
- Agenda da equipe por dia, barbeiro e status, com nome do cliente, serviço, horário inicial/final e observação.
- Cliente consulta horários e solicita pedidos sem login. Dados dos demais clientes não aparecem na área pública. O cliente acompanha o próprio pedido enquanto mantém a página aberta.
- Administrador entra com `ADMIN_USER` e `ADMIN_PASSWORD`. Em Cadastros, cria contas para barbeiros. Cada barbeiro vê e gerencia apenas os próprios pedidos.
- Relatórios por período com quantidades por status, por profissional e soma estimada dos valores dos atendimentos concluídos. A soma não comprova pagamento.
- Visualização em grade: coluna por barbeiro e blocos posicionados pelo horário e duração, inspirada na referência enviada pelo usuário. Pendentes em amarelo, confirmados em verde e concluídos em tom neutro. Toque no bloco para abrir detalhes e ações. Atendimentos muito curtos e próximos são agrupados para manter controles legíveis. Cancelados aparecem abaixo da grade, sem ocupar um intervalo.
- Confirmação manual, cancelamento, conclusão após o término e remarcação.
- Pendentes, confirmados e concluídos bloqueiam o intervalo inteiro de atendimento para o profissional. Cancelados liberam o horário. Intervalos adjacentes são permitidos.
- Remarcação volta a pendente. O sistema verifica a nova disponibilidade antes de alterar o registro.
- Reenvio da mesma solicitação não cria uma segunda reserva. Edições antigas não sobrescrevem alterações mais recentes.
- Cadastros de barbeiros e serviços, duração, preço opcional e situação ativo/inativo. Dados históricos dos pedidos são preservados quando o catálogo muda.
- Funcionamento: segunda a sábado, domingo fechado. Abertura/fechamento iniciais de 09:00–18:00 vêm da bio; são editáveis.
- Pedidos e remarcações começam somente em hora cheia, das 09:00 às 18:00 por padrão. A duração de cada serviço continua independente desse intervalo; o último início disponível depende de o serviço terminar até as 18:00.
- Horários calculados com o fuso America/Sao_Paulo, independentemente do fuso do servidor.

Miguel e Eduardo foram informados pelo usuário. As durações de 30, 20, 50 e 60 minutos são EXEMPLOS, não a tabela real. Os valores ficam em branco. Ajustar com o dono antes de usar a agenda real.

## Publicar a demonstração na Hostinger

No painel do site existente, vá em **Implantações → Reimplantar → Arquivos de origem → Enviar novos arquivos**. Monte um ZIP com package.json na raiz, o código e o arquivo de dependências travadas. Exclua .git, node_modules e credenciais.

Configurações:

| Campo | Valor |
| --- | --- |
| Configuração predefinida | Outro |
| Node.js | 24.x |
| Diretório raiz | ./ |
| Gerenciador | npm |
| Comando de construção | npm run build |
| Diretório de saída | vazio |
| Arquivo de entrada | server.js |
| Variáveis de ambiente | nenhuma para demonstração |

O arquivo de entrada inicia também quando carregado por um gerenciador de hospedagem, preservando a correção da versão 0.1.1.

Rotas:

- `/`: atendimento demonstrativo.
- `/whatsapp`: conversa simulada que registra pedidos de teste na mesma agenda da demonstração. Não envia nem recebe mensagens pelo WhatsApp. Disponível apenas no modo `demo`.
- `/equipe`: agenda e ações da equipe.
- `/configuracoes`: barbeiros, serviços e funcionamento.
- `/relatorios`: resumo por período da equipe autenticada.
- `/health`: verificação técnica de inicialização e versão; não confirma a entrega de mensagens nem testa o banco em cada chamada.

### Dados da demonstração

Sem configuração, `APP_MODE=demo`. Cada navegador recebe um identificador aleatório em cookie HttpOnly. Seus pedidos são isolados de outros visitantes, permitindo compartilhar o link para testes sem expor uma agenda geral.

Os dados de teste ficam na memória do processo, expiram após 24 horas sem uso e podem desaparecer em reinícios, novas implantações ou mudança de processo. Não use informações reais nesse modo. A área da equipe da demonstração gerencia apenas os próprios testes; não representa autenticação por barbeiro.

## Rodar e testar localmente

Requisito: Node.js 24 recomendado, Node.js >=22 suportado.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
npm.cmd start
```

Abra `http://localhost:3000`. O servidor usa `PORT` quando definido pela hospedagem. Os testes HTTP abrem apenas portas temporárias em 127.0.0.1.

Para conferir o funcionamento:

1. Solicite um corte para Miguel em um horário futuro.
2. Abra Agenda da equipe e o mesmo dia: o pedido deve estar pendente.
3. Expanda Detalhes e ações e confirme.
4. Remarque para Eduardo: o registro deve voltar a pendente.
5. Tente pedir outro atendimento sobreposto com o mesmo profissional: o sistema deve recusar.
6. Abra Cadastros para ajustar os serviços. O pedido anterior mantém os dados históricos.

## Agenda compartilhada com MySQL

Para uma instalação independente, use um banco próprio. A demonstração local funciona sem MySQL e sem assinatura da Hostinger. O modo production exige banco e acesso da equipe; não há fallback para demonstração em caso de erro.

No painel da Hostinger, criar uma base MySQL dedicada a este aplicativo. Guardar as credenciais nos campos de variáveis de ambiente da hospedagem, sem enviá-las em chat ou incluir em ZIP.

Variáveis necessárias:

| Variável | Descrição |
| --- | --- |
| APP_MODE | production |
| ADMIN_USER | usuário da equipe |
| ADMIN_PASSWORD | senha exclusiva com pelo menos 16 caracteres |
| DB_HOST | 127.0.0.1 na Hostinger |
| DB_PORT | 3306, se não houver outra indicação |
| DB_USER | usuário completo, incluindo prefixo da conta |
| DB_PASSWORD | senha do usuário do banco |
| DB_NAME | nome completo da base, incluindo prefixo |

As variáveis devem ser aplicadas antes de reiniciar a aplicação. O arquivo `.env.example` é apenas uma referência, não contém credenciais e não ativa o modo de produção.

No primeiro acesso ao banco, o servidor cria `aparus_workspace` se a tabela não existir. O banco deve usar InnoDB. Os cadastros e pedidos ficam em um documento JSON de uma linha, apropriado a este projeto de pequeno porte. Cada alteração ocorre em transação com `SELECT … FOR UPDATE`, serializando a verificação e a gravação da reserva entre processos. Novas implantações preservam essa base, desde que as variáveis apontem para o mesmo banco.

No modo production, o atendimento público fica aberto para pedidos. A agenda, os cadastros e os relatórios exigem login no aplicativo. O administrador entra com as variáveis `ADMIN_USER` e `ADMIN_PASSWORD` e pode criar contas individuais na página Cadastros. As senhas dos barbeiros são armazenadas com scrypt; sessões duram oito horas e usam cookie HttpOnly. Use somente HTTPS. O catálogo de serviços começa vazio nesse modo para evitar publicar durações de exemplo como reais. Miguel e Eduardo já vêm cadastrados. Os testes da demonstração não são migrados para produção.

Uma instalação que já usa `aparus_workspace` mantém os pedidos e cadastros existentes; contas e sessões são adicionadas ao mesmo documento JSON. Faça backup do MySQL antes de implantar. A versão anterior usava login HTTP Basic: depois de atualizar, entre pela tela de login com o mesmo `ADMIN_USER` e `ADMIN_PASSWORD`.

Fazer backups da base e definir retenção dos dados antes de entrar em operação. Há um limite de 5.000 pedidos por agenda nesta versão; não há rotina automática de expurgo.

## Integrações e limites

- Nenhuma mensagem de WhatsApp é recebida ou enviada, inclusive ao confirmar/cancelar.
- Não há consulta ao Google Calendar, lembretes automáticos, pagamentos ou uso de IA.
- Não há bloqueios de férias/feriados, turnos individuais nem intervalos de almoço nesta versão. O funcionamento cadastrado se aplica aos dois profissionais.
- Notificações, pagamentos, recuperação de senha e gestão de férias/intervalos precisam de etapas posteriores.
- Antes de operar: confirmar preços/durações e funcionamento, validar o banco da instalação, configurar acesso e definir a integração oficial com WhatsApp e um canal de suporte.

