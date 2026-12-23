# Extensão Freitas ao vivo

Versões: bot-anuncios **0.54.0**, extensão **0.29.0**. Picareta sem alteração.

## Páginas e frames

`https://www.freitasleiloeiro.com.br/Leiloes/Painel?leilaoId=:id` só embute o iframe `https://painel4.freitasleiloeiro.com.br/Leiloes/Pregao/:id`, que tem outra origem. O content script roda nos dois (`all_frames`): o painel aparece no topo, e o iframe responde pela ponte existente (`LIVE_AUCTION_PREVIEW_REQUEST`). O topo contribui só com o ID do leilão. Também funciona com o pregão aberto direto no `painel4`. Player, galeria e outras rotas não carregam o assistente. O manifesto limita os matches a `/Leiloes/Painel*` e `/Leiloes/Pregao/*`, nas duas grafias de caixa.

## Leitura do lote

| Campo | Fonte no Painel 4.0 |
| --- | --- |
| Lote | `#spnLoteNumero` (zeros à esquerda removidos: `011` → `11`, igual ao scraper) |
| Título, marca, modelo, ano | `#spnDescricaoLote`, mesmo parser do scraper (`I/` removido; `12/13` → `2012/2013`) |
| Status | `#spnStatusLote` |
| Lance | `#spnLoteMaiorLanceValor`; nunca o botão de próximo lance (`#spnValorIncremento`) |
| Taxas | `#spnPorcComissao`, `#spnLoteDespAdm`, `#spnLoteLogistica` → `publishedFees` |
| Opcionais / monta | `#spnOpcionaisLote`; monta só por termo explícito no título/observações |
| Foto | galeria `#ifrSlideFotos` (mesma origem), aceita só `/LEILOES/:leilao/FOTOS/:lote/` |

Os marcadores do HTML inicial (`[Descrição do Lote]`, `[0.00]`, `[Status]`) são tratados como ausentes, e a captura só é liberada com leilão, lote e título reconhecido. `#spnUserLance` (por exemplo, `CAMPOS GERAIS/MG`) é a cidade do licitante: não vira pátio nem é coletado.

Status que fecham o lote (mesmo critério do scraper): `VENDIDO`/`ARREMATADO` → vendido; `CONDICIONAL`, `VENDA CONDICIONAL`, `VENDIDO CONDICIONAL` → condicional; `NÃO VENDIDO`, `NÃO ARREMATADO`, `SEM LICITANTE`, `SEM LANCES` → não vendido. `DOU-LHE UMA/DUAS`, repasse, retirado etc. seguem abertos. Condicional → Vendido no mesmo leilão/lote atualiza o registro local.

O painel troca título e status/lance em GETs separados. A Freitas usa janela de estabilização de **3 s** (Copart: 900 ms) depois de cada troca de lote, para não gravar o resultado do lote anterior no número novo. Polling ativo de 2,5 s; os IDs do quadro do lote também disparam o observer.

## Identidade, análise e ingestão

O DOM não traz ID global. Extensão, `live-assistant` e `ingest` usam a URL canônica do scraper: `https://www.freitasleiloeiro.com.br/Leiloes/LoteDetalhes?leilaoId=:id&loteNumero=:lote` (`layers/cars/server/utils/freitas-live-identity.ts`). O backend sempre a reconstrói a partir de leilão + lote, ignorando qualquer `vehicleUrl` enviado. Isso permite casar o veículo raspado (FIPE, pátio, foto) e a média de mercado. A chave local é `freitas:auction:N:lot:M`.

O painel não informa o pátio. Quando a análise encontra o veículo raspado, a extensão memoriza o `yard` por leilão/lote/título e o usa no filtro de UF. Sem veículo raspado, o lote fica `Sem estado` (com `Bloquear lote quando não detectar estado` ligado) e pode ser salvo manualmente. O backend continua aplicando os filtros de UF e de monta. Não existe filtro de categoria, porque o painel não publica categoria.

## Taxas e margem

`PublishedAuctionFees` ganhou `logistics` opcional. Para a Freitas, total = lance + comissão (% publicada) + despesas operacionais + logística. Sem as três condições publicadas, as taxas ficam indisponíveis, sem presumir DSAL ou taxa fixa. A Pestana não muda (logística 0). Exemplo do print: lance R$ 18.500 + 5% (R$ 925) + R$ 2.350 + R$ 500 = **R$ 22.275**. O tooltip de Valor total detalha as três parcelas.

## Fora do escopo

- Auditoria por log (`/live-audit`) e eventos `LIVE_AUCTION_LOG_EVENTS`: a Freitas não tem chat, e o Picareta ainda aceita só Copart/VIP/Sodré/Pestana nesse contrato.
- Histórico público do Picareta (`/historico-leiloes-publico`) e `/live-history` do Bot: as listas de fontes ao vivo não incluem `freitas`. As capturas entram em `scraped_vehicles` pela sincronização normal e alimentam a média de mercado.
- Envio de lances ou interação com o pregão: nenhuma.

## Validação

- `node --test tests/*extension*.test.mjs tests/live-auction-financial-race.test.mjs tests/favorite-lot-result.test.mjs`
- `pnpm exec tsx --test tests/freitas-live-fees.test.ts tests/pestana-fees.test.ts tests/pampasul-fees.test.ts tests/live-assistant-lot-identity.test.ts tests/freitas-scraper.test.ts tests/pestana-live-identity.test.ts tests/live-vehicle-history-ingest.test.ts`

A fixture `tests/fixtures/freitas-painel-live.html` é um recorte sanitizado do HTML real (lote 228, Corolla vendido por R$ 18.500, com uma foto residual do lote 231). Os testes cobrem URLs/manifesto, parser, marcadores, status, ano de dois dígitos, taxas, pátio memorizado, estabilização de 3 s e a rota real de ingestão (URL canônica, link forjado, UF, status aberto). O teste autenticado no pregão real continua pendente depois de publicar o Bot e atualizar a extensão.
