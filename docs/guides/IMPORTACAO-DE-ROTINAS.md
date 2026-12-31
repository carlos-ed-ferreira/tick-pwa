# Importação de rotinas

[Apresentação do Tick](../../README.md) · [Atividades recorrentes](RECORRENTES.md) · [Importação de tarefas](IMPORTACAO-DE-TAREFAS.md)

## Quando usar

Um plano de rotina se repete toda semana e pode ser editado depois. Use este formato para criar rotinas flexíveis em **Recorrentes → Atividades → Importar plano**. Para tarefas com data, use a [importação de tarefas](IMPORTACAO-DE-TAREFAS.md).

## Importar

1. Cole o JSON no campo. **Usar exemplo** preenche um plano válido.
2. Confira a prévia: atividades, frequência, horário, alternativas e área de destino. Se houver erros, eles aparecem com o caminho do campo e nada é gravado.
3. Escolha a área de destino das rotinas que não indicam uma área.
4. Decida se quer pular as atividades que já existem e confirme.

## Formato

```json
{
  "type": "tick.routine-plan",
  "version": 1,
  "area": "Pessoal",
  "routines": [
    {
      "name": "Treino",
      "category": { "name": "Saúde", "color": "#34D399" },
      "countLabel": "treinos",
      "timesPerWeek": 3,
      "preferredDays": ["tue", "thu", "sat"],
      "when": { "period": "evening" },
      "alternativeOrder": "rotate",
      "alternatives": [
        { "name": "Corrida", "quantity": 30, "unit": "min" },
        {
          "name": "Treino em casa",
          "components": [{ "name": "Flexões", "quantity": 20, "unit": "rep" }]
        }
      ]
    }
  ]
}
```

| Campo               | Obrigatório | Descrição                                                                                  |
| ------------------- | ----------- | ------------------------------------------------------------------------------------------ |
| `type` e `version`  | sim         | sempre `tick.routine-plan` e `1`                                                           |
| `area`              | não         | nome da área, na raiz ou na rotina; vale a da rotina                                       |
| `name`              | sim         | nome da rotina                                                                             |
| `category`          | não         | objeto com `name` e `color`; a categoria é criada se não existir                           |
| `group`             | não         | nome que agrupa rotinas, como Alimentação                                                  |
| `countLabel`        | não         | o que contar na semana, como treinos                                                       |
| `timesPerWeek`      | sim         | número de 1 a 7                                                                            |
| `preferredDays`     | não         | lista com `sun`, `mon`, `tue`, `wed`, `thu`, `fri` ou `sat`                                |
| `when`              | não         | `{ "time": "07:00" }`, `{ "period": "evening" }` ou `{ "start": "12:00", "end": "13:30" }` |
| `alternativeOrder`  | não         | `first` sugere sempre a primeira; `rotate` alterna                                         |
| `alternatives`      | não         | opções com `name`, `quantity` e `unit`, e `components`                                     |
| `quantity` e `unit` | não         | medida, sempre informada em par                                                            |
| `components`        | não         | itens da rotina ou da opção, em até 3 níveis                                               |

Os períodos são `morning`, `afternoon` e `evening`. O limite é de 50 rotinas, 20 opções por rotina e 50 componentes por opção.
