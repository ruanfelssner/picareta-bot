# Schema — Tipos e Contratos de Dados

## VehicleRecord — Schema Canônico

Toda fonte de scraping converte seu resultado para este tipo antes de persistir.
Definido em `layers/core/types/vehicle.ts`.

```typescript
type VehicleSource =
  | "facebook-marketplace"
  | "vs-veiculos"
  | "sodre"
  | "copart"
  | "favareto"
  | "claudio-kuss"
  | "lucinei"
  | "vardana"
  | "megaleiloes"
  | "superbid"
  | "leiloesjudiciais"
  | "vipleiloes"
  | "mgl"
  | "ph-batidos"

type VehicleStatus = "scraped" | "sent" | "favorite"
type VehicleAuctionStatus = "unknown" | "upcoming" | "future" | "finished"
type VehicleSaleStatus = "unknown" | "sold" | "conditional" | "not_sold"
type ConditionalStatus = "pending" | "approved" | "refused"

interface VehicleRecord {
  _id?: string
  source: VehicleSource
  externalId: string         // sha1(source + url) — garante idempotência

  // Veículo
  brand: string
  model: string
  year: number | null
  color: string | null
  km: string | null
  fuel: string | null

  // Anúncio
  title: string
  description: string
  version: string | null
  category: string | null
  price: number | null
  priceRaw: string | null
  url: string
  imageUrls: string[]

  // Leilão (null para marketplace)
  auctionDate: Date | null
  auctionId: string | null        // número oficial informado pelo leiloeiro
  auctionSessionKey: string | null // origem + identificador estável da sessão
  lot: string | null
  chassisRaw: string | null
  chassisNormalized: string | null // VIN/chassi em maiúsculas, somente A-Z e 0-9
  damage: string | null
  yard: string | null
  consignor: string | null     // comitente capturado na sala ao vivo, quando disponível
  auctionStatus: VehicleAuctionStatus
  auctionStatusRaw: string | null
  auctionStatusCheckedAt: Date | null
  saleStatus: VehicleSaleStatus
  saleStatusRaw: string | null
  saleStatusCheckedAt: Date | null
  conditionalStatus: ConditionalStatus | null
  conditionalStatusRaw: string | null
  conditionalOriginalAuctionDate: Date | null
  conditionalStatusCheckedAt: Date | null
  soldPrice: number | null
  soldPriceRaw: string | null

  // FIPE
  fipe: number | null
  fipeCode: string | null
  fipeReferenceMonth: string | null
  fipeFuel: string | null
  fipeCheckedAt: Date | null
  fipeBrandMatched: string | null
  fipeModelMatched: string | null

  // Localização
  location: string | null
  city: string | null
  state: string | null

  // Metadados
  scrapedAt: Date
  expiresAt: Date            // TTL — 5 anos ou auctionDate + 72h quando sem price

  // Status
  status: VehicleStatus
  sentAt: Date | null
  sentTo: string | null      // número WhatsApp destino
  captureUserIds: string[]   // usuários do Picareta que contribuíram com a captura
  lastCapturedBy: { userId: string; phone: string; name: string; deviceId: string; capturedAt: Date } | null
}
```

### Regras de preenchimento

- Campos desconhecidos: `null` — nunca string vazia ou `undefined`
- A consulta de referência FIPE do assistente ao vivo usa o índice composto
  `{ year, brand, model, fipe, fipeCheckedAt }`; o valor encontrado é retornado com sua proveniência, mas
  não altera o `VehicleRecord` do lote sem uma ação manual.
- `expiresAt` fica cinco anos após `scrapedAt` para registros com valor/resultados históricos.
- Se `auctionDate != null && price == null`, `expiresAt = auctionDate + 72h`
- Se `auctionDate + 72h <= now && price == null`, o veículo não deve ser persistido
- `auctionStatus` representa o ciclo do leilão e não substitui `status` de envio
- `saleStatus` representa o resultado conhecido da venda; `sold`, `conditional` e `not_sold` devem aparecer em "Passados"
- `conditionalStatus` detalha apenas condicionais Copart: `pending` enquanto o banco não respondeu, `approved` quando a venda é finalizada ou permanece sem nova data após três dias, `refused` quando a data avança e o lote volta a aceitar lances e `removed` quando o endpoint estrutural confirma que o lote ficou indisponível
- A fila automática considera a condicional apta após dois dias completos da data de referência; a confirmação automática da aprovação continua exigindo três dias
- Cada execução de consulta possui um documento em `copart_conditional_runs` com total, processados, contadores por resultado, status, logs e erro geral
- `conditionalOriginalAuctionDate` preserva a data do leilão que gerou a condicional, mesmo quando uma recusa atualiza `auctionDate` para o novo leilão
- Cada reconsulta gera um documento em `copart_conditional_attempts`, mantendo `jobId`, `runId`, origem da execução, timestamps, resultado, duração e eventual erro sem alterar o histórico do lote além do resultado consolidado; `jobId` torna a conclusão idempotente para que reenvios da extensão não dupliquem auditoria nem progresso
- A fila de navegador usa `copart_conditional_jobs` com `jobId`, `runId`, lote, worker, tentativas, timestamps e resultado; o documento não contém cookies, tokens ou dados de sessão da Copart
- Em Copart, `Venda Futura` em lote novo segue como `auctionStatus = "future"`; se o lote já tinha leilão anterior conhecido, o runner grava `saleStatus = "not_sold"` e `auctionStatus = "finished"`
- Registros legados sem `auctionStatus` são normalizados na resposta da API como `finished` quando `auctionDate` já passou; em Copart, o raw inferido é `Venda Finalizada`
- `auctionStatus = "finished"` não deve aparecer em "Próximos"
- `auctionStatus = "finished"` sem `saleStatus = "sold"` não deve ser enviado por WhatsApp
- `saleStatus = "sold"` pode ser enviado por WhatsApp como resultado vendido, com `soldPrice` e `% FIPE` quando disponíveis
- Grande monta, sucata, perda total e irrecuperável são persistidos; as listas de compra os ocultam por padrão e só exibem quando o filtro de grande monta é selecionado
- `externalId = sha1(source + url)` — upsert por este campo
- Índice TTL no MongoDB: `{ expiresAt: 1 }` com `expireAfterSeconds: 0`

---

## FavoriteRecord

Criado ao enviar um veículo para o WhatsApp. Sem TTL — permanente.
Collection: `favorites`.

```typescript
interface FavoriteRecord {
  _id?: string
  vehicleId: string          // referência ao VehicleRecord._id
  source: VehicleSource
  brand: string
  model: string
  year: number | null
  url: string
  imageUrls: string[]

  // Valores na época do envio
  priceAtSend: number | null
  fipeAtSend: number | null
  fipePercent: number | null // Math.round((priceAtSend / fipeAtSend) * 100)
  sentAt: Date
  sentTo: string             // número WhatsApp

  // Rastreamento pós-venda (preenchido manualmente)
  soldPrice: number | null
  soldAt: Date | null
  soldFipe: number | null
  soldFipePercent: number | null
  notes: string | null
  historyCheckedAt: Date | null
}
```

---

## AuctionFilters

Configuração de filtros geográficos e regras de inclusão/exclusão.
Collection: `auction_filters`.

```typescript
interface AuctionFilters {
  states: string[]           // ex: ["PR", "SC", "SP", "RS"]
  cities: string[]           // filtro adicional de cidades
  comboRules: AuctionComboRule[]
  updatedAt: Date
}

interface AuctionComboRule {
  enabled: boolean
  mode: "include" | "exclude"
  brand?: string
  model?: string
  text?: string
  minYear?: number
}
```

---

## CopartLiveAuctionEvent

Eventos capturados na tela de leilão ao vivo da Copart.
Collection: `copart_live_auction_events`.

```typescript
type CopartLiveEventType = "snapshot" | "bid" | "closed" | "sale" | "status"
type CopartLiveSaleStatus = "open" | "sold" | "conditional" | null

interface CopartLiveAuctionEvent {
  eventKey: string              // idempotência por leilão/lote/tipo/valor/mensagem
  source: "copart-live"
  auctionId: string | null
  lot: string | null            // número sequencial do leilão ao vivo
  code: string | null           // código Copart do lote
  description: string | null
  version: string | null
  yearModel: string | null
  brand: string | null
  model: string | null
  fipe: number | null
  fipeRaw: string | null
  damage: string | null         // tipo de monta
  yard: string | null
  bid: number | null
  bidRaw: string | null
  saleStatus: CopartLiveSaleStatus
  eventType: CopartLiveEventType
  fipePercent: number | null    // Math.round((bid / fipe) * 100)
  imageUrl: string | null
  vehicleUrl: string | null
  message: string | null        // linha "Sistema:" ou status visível
  observedAt: Date
  updatedAt: Date
  createdAt: Date
}
```

---

## LiveAuctionAuditEventOutbox

Envelope append-only das mensagens observadas pelo assistente ao vivo. A extensão cria o evento
primeiro no IndexedDB e o bot conserva uma cópia durável antes de tentar encaminhá-lo ao Picareta.
Collection: `live_auction_event_outbox`.

```typescript
interface LiveAuctionAuditEventOutbox {
  eventId: string                 // idempotência ponta a ponta
  sessionKey: string              // ex.: copart:55555
  source: VehicleSource
  auctionId: string | null
  sequence: number
  observedAt: string
  kind: "session_started" | "lot_announced" | "lot_opened" | "bid_received"
    | "lot_sold" | "lot_conditional" | "lot_not_sold" | "session_finished"
    | "message_unclassified"
  rawText: string                 // mensagem original, sem perder eventos não reconhecidos
  normalizedText: string
  lot: string | null
  code: string | null
  amount: number | null
  chassisRaw: string | null
  chassisNormalized: string | null
  deliveryStatus: "pending" | "delivered"
  attempts: number
  nextAttemptAt: Date
  expiresAt: Date                 // TTL de oito dias, cobrindo a consulta operacional de sete
}
```

---

## Collections MongoDB

| Collection | Tipo | TTL | Propósito |
|---|---|---|---|
| `scraped_vehicles` | VehicleRecord | 5 anos | Veículos coletados pelo scraping e histórico de leilões |
| `favorites` | FavoriteRecord | Nenhum | Veículos enviados ao WhatsApp |
| `auction_filters` | AuctionFilters | Nenhum | Configuração de filtros |
| `fipe_cache` | FipeCacheEntry | 30 dias | Cache de consultas FIPE |
| `marketplace_commands` | MarketplaceCommand | Nenhum | Fila de comandos do worker WhatsApp |
| `marketplace_worker_heartbeats` | WorkerHeartbeat | Nenhum | Saúde do worker |
| `copart_live_auction_events` | CopartLiveAuctionEvent | Nenhum | Lances e resultado vendido/condicional da Copart ao vivo |
| `live_auction_event_outbox` | LiveAuctionAuditEventOutbox | 8 dias | Cópia durável e retentável do log bruto antes do Picareta |
| `live_auction_capture_observations` | Observação identificada | 5 anos | Previews que liberaram análise, com usuário e dispositivo responsáveis |
| `copart_conditional_attempts` | CopartConditionalAttempt | Nenhum | Auditoria assíncrona das tentativas automáticas e manuais de reconsulta de condicionais |
| `auctions` | AuctionRecord | Nenhum | Configuração e estado dos leilões públicos |
| `auction_bids` | BidRecord | Nenhum | Lances e decisões de aprovação |
| `whatsapp_communities` | WhatsAppCommunityRecord | Nenhum | Comunidade principal e grupo de avisos da Z-API |
| `whatsapp_events` | WhatsAppEventRecord | Nenhum | Outbox de avisos de publicação, lance aceito e finalização |

### Leilões públicos

Os contratos TypeScript ficam em `shared/types/auction.ts` e os schemas Mongoose em
`layers/auctions/server/utils/schemas/auction.ts`. O valor monetário é armazenado em reais
inteiros. `currentBid = null` significa que ainda não houve lance aceito; nesse caso, o próximo
lance é `startingBid`, caso contrário é `currentBid + increment`.

O campo `amount` de um lance é calculado pelo servidor. A URL pública usa `publicSlug` aleatório e
os nomes retornados para visitantes são mascarados. `whatsapp_events` funciona como outbox: o
evento é criado antes da tentativa de envio e pode ficar `failed` sem alterar o resultado do leilão.

## Metadados da agenda de leilões (0.34.0)

`VehicleRecord` e o payload cloud aceitam `auctionUrl` (link de catálogo/sala capturado), `auctionTimeKnown` (horário confirmado) e `auctionEndsAt` (fim quando informado), opcionais e nulos para dados ausentes. `auctionId` acompanha Copart e Sodré também nas coletas cloud. O runner atualiza somente os metadados presentes, preservando dados conhecidos quando uma recoleta não os expõe.

O Picareta consolida esses registros em `marketplace.auction_schedules`, sem armazenar senhas ou cookies. A VIP pode fornecer somente link de lote; não fabricar URL de sala. Datas Sodré sem timezone representam Brasília (-03:00); datas com timezone explícito preservam o instante original. Datas civis sem hora usam `auctionTimeKnown: false`.

## Fonte Pestana

`VehicleSource` e `AuctionVehicle.source` incluem `pestana`. Os dados são normalizados no scraper compartilhado para `RawScrapedVehicle`, e o adapter existente do runner produz `VehicleRecord`. Identidade: URL canônica `/lote/:leilao/:lote`, independente do slug do título. `auctionId` é o ID oficial, `lot` é o número de exibição. `auctionDate` sem offset recebe `-03:00`; `auctionTimeKnown` fica falso sem horário e `auctionEndsAt` permanece nulo quando não publicado. `AuctionVehicle` permite status e preço de arremate para preservar esses dados no envio cloud.

## Vardana e Pampa Sul (0.37.0)

`VehicleSource` e `AuctionVehicle.source` incluem `pampasul`. Vardana mantém URL canônica com `lei`, `_id` e `cov`; `auctionId` é `lei` e o ano é o modelo (segundo ano do par). Pampa Sul usa a URL pública `/lote/:slug/:id`, valida `box_id` contra o ID da URL e guarda o evento extraído de `/lotes/:slug/:id` em `auctionId`/`auctionUrl`.

Pampa Sul conserva `auctionEndsAt` publicado e usa esse calendário como data do evento; `auctionTimeKnown=false` porque não é um início confirmado de sala ao vivo. Preços atuais/iniciais são distintos do próximo lance mínimo; `soldPrice` só usa lance atual positivo com situação arrematado. Monta e localização vêm do lote, sem inferência de ausência de sinistro/endereço institucional.

O cache FIPE do enriquecimento Vardana usa `fipe_cache` com `key`, `data`, `checkedAt` e `expiresAt`; entradas expiradas não são usadas. Referência explícita/mês, provider e identidade do veículo compõem a chave. A FIPE resolvida conserva código, mês, combustível, marca/modelo encontrados e data da consulta.
