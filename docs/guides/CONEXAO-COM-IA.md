# Conexão com IA

[Apresentação do Tick](../../README.md) · [Acesso e instalação](ACESSO-E-INSTALACAO.md)

Este guia mostra como conectar um assistente de IA à sua conta do Tick para consultar, criar, editar e excluir informações por conversa.

A conexão usa MCP, um protocolo aceito por Claude, Codex e outros aplicativos. Ela exige uma conta convidada: os dados do modo local ficam no navegador e não podem ser acessados.

## Endereço do servidor

```text
https://www.tickapp.com.br/api/mcp
```

No Tick, o botão **Apps conectados**, no cabeçalho, mostra e copia esse endereço. Use exatamente a versão com `www`.

## Claude

O plano Pro é suficiente e não exige chave de API.

1. No Claude, abra as configurações de conectores e adicione um conector personalizado.
2. Informe o endereço do servidor e conecte.
3. Na página do Tick, entre na sua conta, confira o app e o destino e escolha **Permitir acesso**.

No Claude Code:

```sh
claude mcp add --transport http tick https://www.tickapp.com.br/api/mcp
```

Depois, execute `/mcp` e autentique o servidor `tick`.

## Codex

Adicione a `~/.codex/config.toml`:

```toml
[mcp_servers.tick]
url = "https://www.tickapp.com.br/api/mcp"
default_tools_approval_mode = "writes"
```

Autorize o acesso:

```sh
codex mcp login tick
```

O Codex pode usar sua conta do ChatGPT ou uma chave de API da OpenAI. Essa escolha paga e autentica o modelo; o acesso ao Tick sempre passa pelo login acima. Com `writes`, o Codex pede aprovação antes de alterar dados.

## O que a IA pode fazer

| Informação  | Consultar                                  | Alterar                                                        |
| ----------- | ------------------------------------------ | -------------------------------------------------------------- |
| Tarefas     | Por período de até 62 dias ou por texto    | Criar com subtarefas, editar, concluir, mover de dia e excluir |
| Metas       | Grupos, metas e etapas                     | Criar, editar, concluir, reabrir e excluir                     |
| Recorrentes | Regras, atividades de cada dia e respostas | Criar, editar, pausar, registrar resultado e excluir           |
| Categorias  | Todas                                      | Criar, renomear, mudar a cor e excluir                         |
| Áreas       | Todas                                      | Criar, renomear, ocultar e reexibir                            |

Não é possível pela IA ajustar uma única ocorrência de uma rotina flexível, reordenar itens ou mudar preferências.

Exemplos de pedidos:

- “O que tenho para hoje no Tick?”
- “Crie uma tarefa amanhã às 9h para revisar o contrato, com três subtarefas.”
- “Transforme este plano em uma meta com etapas e datas.”
- “Registre 20 minutos de leitura hoje.”

## Cuidados

- O app conectado tem acesso à conta inteira, não só a uma área. Permita somente apps que você reconhece e conexões que você iniciou.
- Excluir remove o item do Tick. O registro fica marcado como excluído no banco, mas o aplicativo não tem uma tela para restaurá-lo.
- Se uma criação falhar sem resposta, peça para a IA consultar os dados antes de repetir, para evitar duplicatas.
- As mudanças aparecem em uma tela já aberta quando o Tick volta ao foco ou reconecta, se a última atualização tiver mais de um minuto. Use **Sincronizar agora** para atualizar na hora.
- Se você editar o mesmo item em um dispositivo antes de ele sincronizar, a sua edição pode prevalecer sobre a da IA.

## Desconectar

Abra **Apps conectados**, escolha **Desconectar** e confirme. O que a IA já criou ou alterou permanece no Tick.
