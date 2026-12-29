# tron-permissions: права аккаунта TRON без ручной сборки hex

[English](README.md) | Русский

Библиотека пригодится, если вы видели одно из этих сообщений:

- `Validate signature error: ... is signed by T... but it is not contained of permission`
- `operations: "7fff1fc0033ec30f000000..."`, и непонятно, что здесь разрешено
- `7 isn't a validate ContractType`, `active permission is missed`, `Permission denied`

Или если вы боитесь, что один неверный вызов `updateAccountPermissions` закроет доступ к аккаунту.

Она переводит названия типов контрактов в битовую карту `operations` длиной 32 байта и обратно, показывает, что изменит обновление прав, предупреждает об известных ошибках и объясняет, почему сеть не принимает подпись.

Одно из применений — ключ, который может только делегировать энергию кошелькам, отправляющим USDT. В декабре 2026 года перевод тратит 64 285 энергии, если у получателя есть USDT, и 130 285, если нет. Без энергии кошелёк сжигает 6,4285 или 13,0285 TRX и до 0,345 TRX за bandwidth (трафик сети). Каждое обновление прав стоит 100 TRX. Эту цену отдаёт любой узел: `getUpdateAccountPermissionFee` в `wallet/getchainparameters`.

Библиотека работает без сети и без зависимостей. Приватный ключ ей не нужен, транзакции она не создаёт, не подписывает и не отправляет.

```sh
npm install tron-permissions
```

Нужен Node.js 20 или новее. Есть ES-модули, CommonJS и типы.

## Пример: добавить ключ, который может только делегировать энергию

Обновление заменяет **все** права аккаунта. Поэтому возьмите те, что есть сейчас, измените нужное и проверьте результат до подписи.

```js
import { decodeOperations, diffPermissions, encodeOperations, lintPermissions } from 'tron-permissions'

const address = 'TPjjvMwjPoDC32V2dGDYTkLH4E5LAtBZ6C' // открытый тестовый аккаунт
const energyKey = 'TB7mhtkvfhsRBRhe5FuRa4tFXSEyGDe4eA' // ключ, который может только делегировать

const response = await fetch('https://tron-rpc.publicnode.com/wallet/getaccount', {
  method: 'POST',
  body: JSON.stringify({ address, visible: true }),
})
const account = await response.json()

// Обновление заменяет всё, поэтому начинаем с прав, которые есть сейчас.
const update = {
  owner: { type: 0, ...account.owner_permission },
  actives: [
    ...account.active_permission.map((active) => ({ ...active, type: 2 })),
    {
      type: 2,
      permission_name: 'energy',
      threshold: 1,
      operations: encodeOperations(['DelegateResourceContract', 'UnDelegateResourceContract']),
      keys: [{ address: energyKey, weight: 1 }],
    },
  ],
}

console.log(update.actives.at(-1).operations)
console.log(decodeOperations(update.actives.at(-1).operations))
console.log(diffPermissions(account, update).map(({ permissionId, change }) => `${permissionId} ${change}`))
console.log(lintPermissions(update, { before: account, myAddresses: [address] }))

// То же обновление, но владельцем становится чужой ключ:
update.owner.keys = [{ address: energyKey, weight: 1 }]
console.log(lintPermissions(update, { before: account, myAddresses: [address] }))
```

Результат:

```text
0000000000000006000000000000000000000000000000000000000000000000
{
  names: [ 'DelegateResourceContract', 'UnDelegateResourceContract' ],
  unknownBits: []
}
[ '3 permission_added' ]
[]
[
  {
    level: 'error',
    code: 'you_lose_owner',
    message: 'Your addresses are not in the new owner permission. Only its keys can undo this update.',
    permissionId: 0
  },
  {
    level: 'warning',
    code: 'broad_rights',
    message: 'Active permission 2 "active" lets keys that are not the owner call any contract, so they can move all tokens and TRX. A permission cannot be limited to one contract or amount.',
    permissionId: 2
  }
]
```

Библиотека пишет по-английски. Первое обновление известных ошибок не содержит. Во втором она нашла две проблемы: ваших адресов больше нет среди владельцев, и отменить это смогут только новые ключи; а ключи из права `active` могут вызвать любой контракт, то есть вывести все токены и TRX.

Транзакцию с TronWeb создают так: `tronWeb.transactionBuilder.updateAccountPermissions(address, update.owner, null, update.actives)`. Подписываете и отправляете её вы сами. `null` стоит на месте права `witness`. Аккаунт супер-представителя должен передать там своё право.

**Перед отправкой:**

1. Сделайте то же обновление в [тестовой сети Nile](https://nileex.io) и подпишите там транзакцию каждым новым ключом.
2. Узнайте цену в сети: `getUpdateAccountPermissionFee` в `wallet/getchainparameters`. 24 декабря 2026 года она составляла 100 TRX.
3. Пустой результат проверки означает, что **известных ошибок не нашлось**. Он не доказывает, что обновление безопасно.

## Пример: почему сеть не принимает подпись

```js
import { diagnoseSigner } from 'tron-permissions'

// Ключ 0 открытой тестовой фразы "test test ... junk". Владельца этого аккаунта кто-то сменил.
const address = 'TWer2Ygk5TEheHp3TPuYeqxmB6SsGZmaL6'

const response = await fetch('https://tron-rpc.publicnode.com/wallet/getaccount', {
  method: 'POST',
  body: JSON.stringify({ address, visible: true }),
})

console.log(
  diagnoseSigner({
    account: await response.json(),
    signerAddresses: [address], // с TronWeb: [tronWeb.trx.ecRecover(signedTransaction)].flat()
    contractType: 'TransferContract', // signedTransaction.raw_data.contract[0].type
    permissionId: 0, // signedTransaction.raw_data.contract[0].Permission_id
  }),
)
```

```text
{
  ok: false,
  reason: 'signer_not_in_permission',
  usablePermissionIds: [],
  hint: 'A signer is not a key of permission 0. TWer2Ygk5TEheHp3TPuYeqxmB6SsGZmaL6 is in no owner or active permission of this account. It is the address of the account itself: its permissions were changed, and its own key cannot sign for it any more.'
}
```

Здесь права аккаунта изменили, и его собственный ключ больше ничего не может подписать.

Частые причины:

| `reason` | Что случилось | Что поможет |
| --- | --- | --- |
| `signer_not_in_permission`, в `usablePermissionIds` есть номера | Ключ относится к другому праву. Если номер права не указан, сеть проверяет права владельца | Создайте транзакцию с этим `permissionId` и подпишите. Номер входит в подписанные байты |
| `signer_not_in_permission`, номеров нет | Ключ не тот, или подписаны не те байты, которые вы отправили. Тогда сеть получает из подписи случайный незнакомый адрес | Прочитайте `hint` |
| `operation_not_allowed` | Активное право не разрешает этот тип контракта. Сеть пишет `Permission denied` | Возьмите право владельца или измените битовую карту |
| `weight_too_low` | Нужны подписи других ключей | Соберите подписи на одной транзакции и отправьте её один раз |
| `wrong_permission_id` | Права с таким номером нет. У старых аккаунтов и контрактов права могут быть не записаны, тогда работает только номер 0 | Возьмите номер из `usablePermissionIds` |
| `signed_twice` | Один ключ подписал дважды | Уберите одну подпись |

Битовая карта может быть и просто старой. У [аккаунта 2020 года](https://tronscan.org/#/address/TKHuVq1oKVruCGLvqVexFs6dawKv6fQgFs) в активном праве по умолчанию нет операций Stake 2.0 (проверено 24 декабря 2026 года), поэтому делегировать энергию с правом 2 он не может. С правом владельца может.

## Функции

| Функция | Результат |
| --- | --- |
| `encodeOperations(names, unknownBits?)` | 64 шестнадцатеричных знака. Неизвестное название вызывает ошибку |
| `decodeOperations(hex)` | `{ names, unknownBits }`. Биты без названия не теряются. Чтобы сохранить их, передайте их обратно в `encodeOperations` |
| `describePermissions(account)` | Список с полями `id`, `type`, `name`, `threshold`, `keys`, а для активных прав ещё `operations` и `unknownBits` |
| `diffPermissions(before, after)` | Список изменений по номеру права. Если удалить одно активное право, номера следующих уменьшатся |
| `lintPermissions(after, { before?, myAddresses? })` | Список `{ level, code, message, permissionId }` |
| `diagnoseSigner({ account, signerAddresses, contractType, permissionId? })` | `{ ok, reason, usablePermissionIds, hint? }` |
| `CONTRACT_TYPES` | Все названия типов контрактов с номерами |

`account`, `before` и `after` — это JSON из `wallet/getaccount` или значение `AccountPermissionUpdateContract`: `transaction.raw_data.contract[0].parameter.value` либо объект с полями `owner`, `witness` и `actives`. Адреса принимаются в base58, в hex с `41...` и в виде `0x...`.

### Что находит lintPermissions

| Код | Уровень | Значение |
| --- | --- | --- |
| `you_lose_owner` | ошибка | Ни одного вашего адреса нет среди новых владельцев. Если адреса есть, но нужны и чужие подписи, это предупреждение |
| `threshold_unreachable` | ошибка | Сумма весов всех ключей меньше порога |
| `permission_removed` | ошибка или предупреждение | В обновлении нет владельца, `witness` или всех активных прав, и сеть его отклонит. Предупреждение: пропал номер активного права, который есть сейчас |
| `can_change_permissions` | ошибка или предупреждение | Активное право разрешает `AccountPermissionUpdateContract`, то есть его ключи могут забрать аккаунт. Предупреждение, если это могут только ключи владельца или если новые владельцы могут действовать без вас |
| `broad_rights` | предупреждение | Ключам, которые не принадлежат владельцу, разрешён `TriggerSmartContract`. Он нужен для отправки USDT, но открывает любой контракт, все токены и, через сумму вызова, все TRX |
| `duplicate_key` | ошибка | Адрес указан в одном праве дважды |
| `too_many_keys` | ошибка | Больше 5 ключей |
| `unknown_operation` | ошибка или предупреждение | Бит без известного типа контракта. Предупреждение — для трёх известных типов, которые основная сеть не принимает |
| `invalid_update` | ошибка | Нарушено другое правило сети: нет ключей, вес или порог меньше 1, название длиннее 32 знаков, больше 8 активных прав, неверное право `witness` |

Для `you_lose_owner` нужны `myAddresses`. Если передать только `before`, проверяются нынешние ключи владельца. Без обоих параметров проверить нечего, и функция промолчит, поэтому всегда передавайте оба.

Если данные нельзя прочитать, например адрес повреждён или битовая карта не равна 32 байтам, функция вызовет ошибку.

## Как мы это проверили

- Типы контрактов получены из [`Tron.proto`](https://github.com/tronprotocol/java-tron/blob/d0c6f76fc811345e82d0567b61f4528156345ab5/protocol/src/main/protos/core/Tron.proto) в java-tron 4.8.3. Еженедельная проверка сообщит, если в java-tron появится новый тип.
- Каждый бит карты сверен с функцией [`checkPermissionOperations`](https://github.com/tronprotocol/java-tron/blob/d0c6f76fc811345e82d0567b61f4528156345ab5/chainbase/src/main/java/org/tron/common/utils/WalletUtil.java) из java-tron, а каждый тип — с [gotron-sdk](https://github.com/fbsobreira/gotron-sdk) 0.27.1. Если вы пишете на Go, берите gotron-sdk, он хорошо с этим справляется. Обе проверки повторяет `oracle/run.sh`.
- Правила `lintPermissions` взяты из [`AccountPermissionUpdateActuator`](https://github.com/tronprotocol/java-tron/blob/d0c6f76fc811345e82d0567b61f4528156345ab5/actuator/src/main/java/org/tron/core/actuator/AccountPermissionUpdateActuator.java), порядок проверок в `diagnoseSigner` — из [`TransactionCapsule`](https://github.com/tronprotocol/java-tron/blob/d0c6f76fc811345e82d0567b61f4528156345ab5/chainbase/src/main/java/org/tron/core/capsule/TransactionCapsule.java).
- 24 декабря 2026 года мы проверили на узле основной сети биты от 0 до 69 по одному. Узел принял 38 из 41 известного типа. Он отклонил 51, 52 и 53 (`ShieldedTransferContract`, `MarketSellAssetContract`, `MarketCancelOrderContract`) и все биты без названия.
- В тесты вошли примеры из [документации TRON о мультиподписи](https://developers.tron.network/docs/multi-signature), записанные аккаунты основной сети и случаи из [java-tron 6468](https://github.com/tronprotocol/java-tron/issues/6468), [java-tron 4944](https://github.com/tronprotocol/java-tron/issues/4944), [tronweb 525](https://github.com/tronprotocol/tronweb/issues/525) и [tronpy 70](https://github.com/bitcart/tronpy/issues/70).

`npm test` работает без сети. `npm run test:live` читает GitHub и публичный узел.

## Ограничения

- Библиотека знает только тот JSON, который вы ей дали. Если аккаунт с тех пор изменился, прочитайте его заново. В TronWeb для этого есть `tronWeb.trx.getUnconfirmedAccount(address)`: `getAccount` читает последний окончательный блок, а он отстаёт примерно на минуту.
- Она не знает, у кого находится ключ. Любой адрес из `myAddresses` считается вашим.
- Контрольная сумма адреса base58 не проверяется, потому что криптографии внутри нет. Это умеет TronWeb: `TronWeb.isAddress(address)`.
- Кто подписал транзакцию, библиотека не вычисляет. Используйте `tronWeb.trx.ecRecover(signedTransaction)`.
- `diagnoseSigner` объясняет только ошибки прав, а не нехватку энергии, bandwidth, баланса или истёкший срок.
- Веса и пороги больше 9007199254740991 вызывают ошибку: числа JavaScript не хранят их точно.
- Потерянное право владельца вернуть нельзя. Библиотека читает и предупреждает, решение остаётся за вами.

## Кто это сделал

[Tronergy](https://tronergy.io/ru/), сервис аренды энергии TRON. Это не официальный проект TRON. Библиотеке не нужны ни мы, ни арендованная энергия, и она никому ничего не отправляет.

Ключ, которому разрешены только `DelegateResourceContract` и `UnDelegateResourceContract`, полезен при любом источнике энергии, в том числе со своими TRX в стейкинге. Аренда помогает, если вы отправляете много переводов, а TRX в стейкинге нет. Если своего стейкинга хватает, она не нужна. На обновление прав она не влияет: эта комиссия всегда берётся в TRX. Как арендовать энергию перед выплатой, описано [в документации](https://docs.tronergy.io/ru/docs/guides/payouts).

Лицензия MIT.
