# Importação de tarefas por JSON

[Apresentação do Tick](../../README.md) · [Meu dia](TAREFAS-DO-DIA.md)

Este guia descreve como inserir tarefas pelo calendário, o formato de entrada e as validações apresentadas pelo aplicativo.

Permite adicionar tarefas a vários dias colando um JSON pronto, em vez de
digitar tarefa por tarefa.

Em **Meu dia**, no computador, abra **Calendário** e use **Importar JSON** na barra de ações. No celular, abra **Opções do calendário** e escolha **Importar JSON**. Cole o JSON no campo e confirme em **Importar**. O app valida, cria as categorias que faltarem e grava as tarefas nos dias informados.

O formato JSON é independente do idioma: datas usam `AAAA-MM-DD` e horários usam 24 horas. Em inglês, a interface pode mostrar mês/dia e AM/PM sem mudar esse contrato de importação.

## Formato recomendado

```json
{
  "version": 1,
  "days": [
    {
      "date": "2026-07-26",
      "items": [
        { "text": "Revisar PRs" },
        {
          "text": "Academia",
          "time": "07:30",
          "priority": true,
          "category": { "name": "Saúde", "color": "#16a34a" },
          "children": [{ "text": "Levar garrafa" }]
        }
      ]
    },
    {
      "date": "2026-07-27",
      "items": [{ "text": "Planejar a semana", "time": "9:00" }]
    }
  ]
}
```

`version` é opcional e não participa da validação nem altera o processamento.
Um array puro de dias também é aceito:

```json
[{ "date": "2026-07-26", "items": [{ "text": "Revisar PRs" }] }]
```

## Campos

| Campo                | Obrigatório | Regra                                                                                              |
| -------------------- | ----------- | -------------------------------------------------------------------------------------------------- |
| `days[].date`        | sim         | data real em `AAAA-MM-DD`. `2026-02-31` é rejeitada                                                |
| `area`               | não         | nome da área de destino. Aceito na raiz, em `days[]` e na tarefa principal; vale a mais específica |
| `days[].items[]`     | sim         | lista de tarefas. Dia com lista vazia é ignorado                                                   |
| `items[].text`       | **sim**     | texto da tarefa. Não pode ser vazio nem só espaços                                                 |
| `items[].time`       | não         | horário em `HH:mm` de 24 horas. `9:00` vira `09:00`. `""` e `null` valem como sem horário          |
| `items[].priority`   | não         | `true` ou `false`. Padrão `false`                                                                  |
| `items[].category`   | não         | objeto com `name` **e** `color`, os dois obrigatórios juntos                                       |
| `items[].children[]` | não         | subtarefas, com as mesmas regras. Aninhamento livre                                                |

O texto é o único campo obrigatório da tarefa. Tarefas importadas sempre entram
desmarcadas e expandidas.

## Categorias

A categoria é informada pelo nome e pela cor:

```json
"category": { "name": "Saúde", "color": "#16a34a" }
```

- `name` e `color` são obrigatórios sempre que houver `category`.
- `color` deve ser hexadecimal de seis dígitos, como `#16a34a`. `#1a3`, `green`
  e `rgb(22,163,74)` são rejeitados.
- O nome é comparado sem diferenciar maiúsculas, minúsculas ou espaços nas
  bordas: `saúde`, `Saúde` e `  SAÚDE  ` são a mesma categoria.
- Se a categoria **não existir**, ela é criada nas categorias de tarefas com
  a cor informada.
- Se a categoria **já existir**, ela é reaproveitada e a cor do JSON é
  **ignorada** — a importação nunca troca a cor de uma categoria existente. Para
  mudar a cor, use o gerenciador de categorias em `/calendar`.

## Áreas

```json
{
  "area": "Trabalho",
  "days": [
    {
      "date": "2026-07-26",
      "items": [
        { "text": "Revisar PRs" },
        { "text": "Academia", "area": "Pessoal" }
      ]
    }
  ]
}
```

- O nome é comparado sem diferenciar maiúsculas e precisa ser de uma área
  ativada. As áreas iniciais são reconhecidas em português e em inglês.
- Sem `area`, ou com um nome não encontrado, a tarefa vai para o destino
  escolhido na importação. A importação não cria áreas.
- Subtarefas seguem a área da tarefa principal e não aceitam `area`.

## Regras da importação

- A importação **anexa**: as tarefas entram no fim da lista do dia e nada do que
  já existe é apagado ou substituído.
- A validação é total e acontece antes de qualquer escrita. Se houver um erro,
  nada é gravado e o modal lista os problemas com o caminho de cada um, como
  `days[0].items[2].time`. São exibidos até 10 erros por vez.
- O mesmo dia pode aparecer mais de uma vez em `days`; as listas são somadas.
- Limites por importação: 366 dias e 2000 tarefas.
- Importar o mesmo JSON duas vezes duplica as tarefas, mas não duplica as
  categorias.

## Modo local e modo com conta

- **Sem conta**: os dados ficam apenas neste navegador e dispositivo, sem cópia remota.
- **Com conta**: as tarefas e categorias são salvas localmente e sincronizadas conforme o caminho habilitado para a conta. O [contrato técnico](../development/SINCRONIZACAO.md) descreve as diferenças de persistência e recuperação.

Como os dois modos usam escopos separados, uma importação feita sem conta não
aparece na conta autenticada, e vice-versa.

## Erros comuns

| Mensagem                                                                         | Causa                                          |
| -------------------------------------------------------------------------------- | ---------------------------------------------- |
| `JSON inválido: ...`                                                             | o texto colado não é um JSON válido            |
| `O JSON deve ser um objeto com a lista "days".`                                  | falta a chave `days` na raiz                   |
| `days[0].date: data inválida. Use AAAA-MM-DD.`                                   | data ausente, em `DD-MM-AAAA` ou inexistente   |
| `days[0].items[1].text: "text" é obrigatório e não pode ser vazio.`              | tarefa sem texto                               |
| `days[0].items[0].time: horário inválido...`                                     | horário fora de `HH:mm` ou fora de 00:00–23:59 |
| `days[0].items[0].category: "category" deve ser um objeto com "name" e "color".` | categoria sem nome ou sem cor                  |
| `days[0].items[0].category.color: cor inválida...`                               | cor fora do formato `#rrggbb`                  |
| `O JSON não tem nenhuma tarefa para importar.`                                   | `days` vazio ou todos os dias sem tarefas      |
