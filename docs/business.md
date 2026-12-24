# Regras de Negócio

## Fluxo Principal

Ao final de cada scraping manual/API, se houver insercoes reais, o bot chama o webhook do Picareta uma unica vez. O bot nao envia um evento por veiculo: o Picareta recebe o lote completo, cruza os IDs novos com os filtros de cada usuario e decide quais Push agrupados devem ser entregues. Recoletas que apenas atualizam registros existentes nao geram esse aviso.

```
Scraping → Persistência (TTL 5 anos) → Preview UI → Envio WhatsApp → Favorito → Rastreamento
```

1. Usuário seleciona fontes e inicia scraping no Preview
2. Cada veículo encontrado é convertido para `VehicleRecord` e salvo com `status: "scraped"`
3. Veículos aparecem em tempo real via SSE no Preview
4. Usuário envia 1 veículo por vez para o WhatsApp
5. Ao enviar: `status` muda para `"sent"` e um `FavoriteRecord` é criado
6. Na página de Favoritos, o usuário acompanha e pode registrar o preço de venda

---

## Cálculo de % FIPE

```
fipePercent = Math.round((price / fipe) * 100)
```

- < 70% → muito interessante (destacar em verde)
- 70–85% → interessante
- 85–100% → próximo da tabela
- > 100% → acima da tabela (raramente relevante em leilão)

`fipePercent` é calculado tanto na época do envio (`FavoriteRecord.fipePercent`) quanto na época da venda (`soldFipePercent`), permitindo comparação histórica.

---

## Filtros Geográficos

Estados ativos por padrão: **PR, SC, SP, RS**

Configurações legadas que ainda tenham somente `PR`, sem cidade ou localização manual e sem a versão atual dos padrões geográficos, são ampliadas uma única vez para `PR, SC, SP, RS`. Depois dessa migração, alterações manuais do usuário são preservadas.

A Copart usa a Lista de Vendas como descoberta principal, coletando os links do leilão atual e do próximo leilão por pátio; o Calendário de Leilões permanece como fallback. Todos os alvos compatíveis com as UFs/cidades configuradas e todas as páginas retornadas pela API devem ser percorridos. As categorias incluem automóveis, SUVs e picapes pequenas e grandes.

Na Sodré Santoro, cidade e UF retornadas pela API fazem parte da localização normalizada usada pelo filtro geográfico. Quando a fonte identifica apenas o pátio de Guarulhos, a UF é inferida como `SP`.

Regra de downgrade de relevância por localização (legado marketplace):

- RS → relevância reduzida (distância maior)
- Fora de PR → relevância reduzida mas não descartada

Para leilões, o filtro geográfico é aplicado na exibição. O envio pelo botão manual do WhatsApp não é bloqueado por estado/cidade — a decisão de envio é do usuário.

---

## Regras de Filtro (Combo Rules)

Cada `AuctionComboRule` define um critério de inclusão ou exclusão:

| Campo     | Tipo                       | Descrição                              |
| --------- | -------------------------- | -------------------------------------- |
| `mode`    | `"include"` \| `"exclude"` | Se inclui ou exclui veículos que batam |
| `brand`   | string?                    | Marca do veículo (ex: "Toyota")        |
| `model`   | string?                    | Modelo (ex: "Corolla")                 |
| `text`    | string?                    | Palavra no título/descrição            |
| `minYear` | number?                    | Ano mínimo de fabricação               |
| `enabled` | boolean                    | Se a regra está ativa                  |

**Lógica de aplicação:**

1. Filtros `include` definem o que queremos ver
2. Filtros `exclude` removem da lista mesmo que batam no include
3. Se não há nenhum `include`, tudo passa (exceto os `exclude`)
4. Combinação de campos numa mesma regra usa AND (brand E model E minYear)

---

## Filtros de Período e Monta

- A lista principal abre em `Próximos`.
- `Próximos` inclui somente leilões de hoje e amanhã, desde que `auctionStatus != "finished"` e `saleStatus` não seja resultado final.
- `Todos` mostra apenas leilões ativos de hoje para frente, incluindo `auctionStatus = "future"` e veículos sem `auctionDate`; não inclui `Passados`.
- `Passados` mostra veículos com `auctionStatus = "finished"`, `saleStatus = "sold" | "conditional" | "not_sold"` ou `auctionDate` anterior ao dia atual, exceto quando `auctionStatus = "future"`.
- Registros antigos sem `auctionStatus`, mas com `auctionDate` passada, são exibidos como `auctionStatus = "finished"` na API e não podem ser reenviados por WhatsApp, salvo `saleStatus = "sold"`.
- Para Copart legado nessa condição, a API preenche `auctionStatusRaw = "Venda Finalizada"` para o card mostrar o mesmo termo do site.
- `Venda futura` da Copart vira `auctionStatus = "future"` e continua em `Todos` quando é lote novo ou ainda não há histórico suficiente.
- Se um lote Copart já existia com leilão anterior conhecido e depois volta como `Data da Venda: Venda Futura`, ele é tratado como `saleStatus = "not_sold"` e `auctionStatus = "finished"`.
- `Venda finalizada` da Copart vira `auctionStatus = "finished"` e vai para `Passados`.
- `Condicional` da Copart vira `saleStatus = "conditional"` quando esse texto aparecer nos dados coletados.
- `Vendido`, `Condicional` e `Não vendido` do Claudio Kuss vêm do endpoint `json_lance_historico.php` e viram `saleStatus = "sold" | "conditional" | "not_sold"` com `auctionStatus = "finished"`.
- Quando o Claudio Kuss retorna `Vendido`, o valor final é persistido em `soldPrice`.
- Grande monta, sucata, perda total e irrecuperável são coletados e persistidos (Copart deixou de descartá-los no bot 0.53.0; Sodré e VIP já não filtravam). Quem decide a exibição é o consumidor: em `/oportunidades` do Picareta eles ficam fora do recorte padrão e só aparecem com o filtro `Grande monta`.

---

## Persistência Temporária (Scraped Vehicles)

- TTL padrão: 5 anos via índice MongoDB `{ expiresAt: 1 }`
- Veículo com `auctionDate` e sem valor (`price == null`) expira em `auctionDate + 72h`
- Se o scraping encontrar veículo sem valor cujo leilão já passou há mais de 72h, ele não deve ser persistido
- Upsert por `externalId` — re-scrapar o mesmo veículo atualiza os dados, não duplica
- Se o `externalId` mudar mas o scraper reencontrar o mesmo lote/leilão, o `VehicleRecord` existente é atualizado mesmo quando `status = "sent"` ou `"favorite"`
- Campos imutáveis após insert: `source`, `scrapedAt`, `expiresAt`
- `url` e `externalId` podem ser migrados apenas durante reconciliação de duplicados do mesmo lote
- `status` controla envio/favorito e muda de `scraped` → `sent`
- `auctionStatus` controla o ciclo do leilão: `unknown`, `upcoming`, `future`, `finished`
- `saleStatus` controla o resultado de venda conhecido: `unknown`, `sold`, `conditional`, `not_sold`
- Na Copart, `Venda Futura` após um leilão já conhecido representa `not_sold`; `Venda Futura` sem histórico continua sendo leilão futuro
- Quando um lote Copart some de uma coleta completa, ele é marcado como `auctionStatus = "finished"` em vez de ser removido imediatamente

---

## Favoritos

- Criados automaticamente ao enviar via WhatsApp — nunca criar manualmente
- Não têm TTL — permanecem para sempre
- Um veículo pode gerar apenas 1 favorito (constraint por `vehicleId`)
- `priceAtSend`, `fipeAtSend` e `fipePercent` são histórico do momento do envio e não mudam após scraping
- A tela de Favoritos pode exibir preço/FIPE atuais buscando o `VehicleRecord` por `vehicleId`
- `soldFipePercent` é calculado no PATCH quando `soldPrice` e `soldFipe` forem fornecidos
- Se o envio partir de um `VehicleRecord` já `saleStatus = "sold"`, o favorito nasce com `soldPrice`, `soldFipe` e `soldFipePercent` preenchidos

---

## Copart ao vivo

## Reconsulta de condicionais Copart

- O serviço cloud executa a verificação às 09:00 de segunda e quinta-feira, no fuso `America/Sao_Paulo`.
- Entram na fila somente condicionais Copart com pelo menos dois dias desde `auctionDate` (ou `conditionalOriginalAuctionDate`) e substatus pendente/legado; antes disso não estão aptas para consulta.
- A fila só é criada depois que o administrador solicita `Conectar extensão` no Histórico público e confirma `Conectar este navegador` no painel da extensão dentro da Copart; sem essa confirmação o worker permanece parado e, após a fila ser criada, o Histórico libera explicitamente o worker.
- A página individual do lote é consultada pela extensão Chrome no navegador do usuário, reaproveitando a sessão autenticada e os cookies locais da Copart; o serviço cloud apenas coordena a fila.
- A extensão consulta o endpoint estrutural `/public/data/lotdetails/solr/{lotNumber}` dentro da página Copart; `lotSoldFlag = true`, `lss = Sold` ou situação `Vendido/Expedido` confirmam aprovação somente quando a janela de três dias já foi atingida, reduzindo a dependência do texto renderizado.
- Quando o endpoint retorna sucesso com `lotDetails = null`, ou a página informa que o lote não existe/foi removido, o lote é tratado como removido/indisponível, recebe status próprio na auditoria e deixa de entrar nas próximas filas de reconsulta.
- A extensão valida também o HTML completo para detectar bloqueios Incapsula/Captcha que não aparecem no texto visível; bloqueios são registrados como erro para nova tentativa, não como resultado pendente.
- `Venda Finalizada`, `Leilão Finalizado` ou o bloco `Resultado da condicional: Finalizado/Finalizada`, sem uma nova data de leilão, é registrado como `conditionalStatus = approved` somente após três dias; antes disso permanece pendente.
- Nova data posterior à data condicional, combinada com ação de lance (`Dar Lance Agora`/equivalente), é registrada como `conditionalStatus = refused`; `auctionDate` passa a ser a nova data.
- Quando completam três dias sem alteração da data do leilão, as condicionais sem nova data futura são confirmadas como `conditionalStatus = approved`, mesmo que a Copart ainda não tenha exibido o texto final da venda.
- Se a API estrutural da Copart estiver bloqueada, a extensão ainda tenta a página visual; quando a sessão também estiver bloqueada, a tentativa permanece como erro, mantém a aba aberta para conferência manual e pode ser repetida. Bloqueio nunca é convertido em aprovação automática.
- Ausência de evidência suficiente mantém o lote pendente para a próxima janela. Bloqueio da Copart não altera dados.
- A consulta é limitada a 100 lotes por execução e não cria uma nova oportunidade; atualiza o mesmo registro compartilhado com o Picareta.
- Cada lote consultado gera uma tentativa idempotente por job em `copart_conditional_attempts`, com execução automática/manual, início, fim, duração, resultado e erro quando houver; a duração começa no início da consulta daquele lote e não inclui a fila de outros lotes. O veículo é localizado por ID ou URL e o job só é finalizado depois que resultado, auditoria e progresso forem persistidos.
- O Picareta lista as tentativas paginadas, atualiza execuções em andamento e permite disparar uma nova tentativa geral ou por lote através do endpoint cloud autenticado.
- O administrador pode consultar os jobs ativos e limpar a fila pelo Histórico público; a limpeza remove somente jobs aguardando/processando, encerra execuções abertas e preserva tentativas concluídas. Uma consulta individual substitui jobs ainda aguardando e cria uma execução contendo somente o lote selecionado. Se a extensão já estiver processando um lote, uma nova consulta é recusada até a conclusão ou a limpeza explícita da fila, evitando descartar um resultado em trânsito.
- A ação em lote do Histórico envia os IDs das condicionais aptas do recorte exibido, limitada a 100 lotes por execução; ela não amplia silenciosamente a consulta para condicionais fora dos filtros selecionados.
- Se uma aba antiga devolver resultado depois que seu job foi removido, o backend aceita o retorno como cancelado, sem alterar o lote, sem registrar erro e sem interferir no job ativo mais recente.
- A extensão só pode mostrar `Resultado enviado ao histórico` quando o backend devolver o job persistido; retornos cancelados devem aparecer como cancelados, e confirmações sem o veículo atualizado devem virar erro explícito.
- O botão manual respeita a janela mínima de dois dias; a execução continua assíncrona no serviço cloud e registra progresso, resultados e erros na coleção `copart_conditional_runs`.
- A extensão busca os jobs em `copart_conditional_jobs`, abre cada lote em uma única aba de fundo reutilizada, só libera o próximo depois de salvar o resultado do anterior e envia somente o resultado normalizado; cookies e tokens de sessão nunca são armazenados no MongoDB. Bloqueios Incapsula/Captcha viram erro reprocessável.

- O monitor roda dentro do `pnpm dev`, via backend Express + Playwright.
- A captura lê a tela visível da sala ao vivo da Copart usando o perfil persistente já configurado.
- Perfil usado: `PROFILE_PATH` ou, se ausente, `./data/facebook-profile`.
- Se a Copart abrir deslogada, usar o botão "Abrir/login Copart", entrar pela home pública, aceitar termos após autenticar e manter a janela aberta antes de iniciar a captura.
- A captura reaproveita a janela aberta pelo botão de login para preservar cookies de sessão que podem não sobreviver ao fechamento do Chromium.
- Se a Copart continuar derrubando sessão no Chromium Playwright, configurar `COPART_CHROME_CDP_URL` e abrir o Chrome real logado com remote debugging. Exemplo Windows: `chrome.exe --remote-debugging-port=9222 --user-data-dir=%TEMP%\copart-cdp`.
- A modal de termos da Copart só renderiza os botões quando o usuário não é anônimo; se eles sumirem, o profile Playwright ainda está deslogado.
- Cada mudança relevante é persistida em `copart_live_auction_events`.
- Eventos de sistema como `Novo lance`, `Venda condicional` e `Vendido` geram registros idempotentes.
- O resultado final do lote deve guardar:
  - lote e código Copart
  - imagem/URL do lote
  - descrição, versão, ano/modelo, marca, modelo, tipo de monta e pátio
  - lance final
  - status da venda: `sold` ou `conditional`
  - `% FIPE` no horário da captura
- Captura ao vivo não cria favorito e não dispara WhatsApp automaticamente.

---

## FIPE

A extensão 0.28.4 (Bot 0.47.5) usa correspondência por características e média real em reais a partir de uma venda, inclusive sem FIPE, em um caminho específico do assistente. O analisador legado descrito em Análise de lance máximo permanece nas demais telas. Detalhes e validação: [20-extensao-referencia-fipe.md](20-extensao-referencia-fipe.md).

- Provider: API Parallelum (`https://fipe.parallelum.com.br/api/v2`)
- Cache: 30 dias em `fipe_cache` — buscar por `(brand, model, year)` antes de chamar a API
- Consulta por placa (placafipe.com): disponível apenas no backend — não exposta na UI
- Token de API: `FIPE_API_TOKEN` (env) — aumenta rate limit diário
- O card do veículo pode consultar sugestões por marca/modelo/ano e aplicar uma FIPE escolhida manualmente
- Aplicar uma sugestão atualiza `VehicleRecord.fipe`, código, referência, combustível, match e `fipeCheckedAt`
- A troca manual de FIPE não altera `FavoriteRecord.priceAtSend`, `fipeAtSend` nem `fipePercent`, que são históricos do envio
- Picareta consulta versões/referências pela rota interna `/api/internal/fipe`, protegida pela chave do serviço e com cache de até 30 dias por referência mensal. A gravação acontece no lote canônico; o scraper preserva a FIPE com `fipeSelectedAt` e continua atualizando o lance. Ver `07-consulta-fipe-picareta.md`.

---

## Taxas Estimadas de Compra

O card do veículo e a mensagem de WhatsApp exibem uma estimativa de `Valor + taxas` quando a fonte tem regra cadastrada.

Fontes com taxa fixa:

- `vs-veiculos`
- `ph-batidos`

Regra: `valor final = preço + R$ 800`.

Fontes com cálculo de leilão:

- `sodre`
- `copart`
- `favareto`
- `claudio-kuss`
- `vardana`
- `vipleiloes`

Regra:

```
valor final = lance + comissão do leiloeiro + DSAL estimada + taxas operacionais
```

- Comissão do leiloeiro: `5%` do lance.
- Taxas fixas operacionais: ATPV/documento `R$ 150`, carregamento `R$ 100`, boleto `R$ 10`.
- Logística estimada: moto `R$ 250`, carro passeio `R$ 500`, caminhonete/SUV `R$ 800`, caminhão `R$ 1.500`.
- DSAL estimada por faixa do lance:
  - até `R$ 4.999`: `R$ 600`
  - `R$ 5.000` a `R$ 9.999`: `R$ 900`
  - `R$ 10.000` a `R$ 19.999`: `R$ 1.400`
  - `R$ 20.000` a `R$ 29.999`: `R$ 1.900`
  - `R$ 30.000` a `R$ 49.999`: `R$ 2.900`
  - `R$ 50.000` a `R$ 74.999`: `R$ 3.500`
  - a partir de `R$ 75.000`: `R$ 4.500`

A classificação logística é inferida pelos textos do veículo. Quando não houver sinal claro de moto, SUV/picape/caminhonete ou caminhão, usar `carro_passeio`.

Pampa Sul (`pampasul`, desde 0.37.1) tem regra própria: `taxas = lance × 5% + R$ 800 de pátio`; `valor final = lance + taxas`. Não aplicar DSAL, logística ou operacionais da tabela acima. Usar o lance atual, simulado ou vendido, com arredondamento monetário a centavos; a simulação do portal usa o próximo lance mínimo e não deve substituir o preço considerado. O helper compartilhado aplica essa regra também à comparação com o histórico e às mensagens de resultados de favoritos. Transferência e reparos são custos adicionais tratados pelo Picareta, fora deste total do bot.

## Análise de lance máximo

Na lista de veículos, o indicador `Análise IA` é uma estimativa estatística baseada nos lotes `sold` capturados pela extensão e já registrados no painel. Ele não chama um modelo externo.

Critérios de amostra, nesta ordem:

1. mesmo modelo, leiloeiro e tipo de monta, com pelo menos 3 vendidos;
2. mesmo modelo no leiloeiro ou no mercado, com pelo menos 3 vendidos;
3. leiloeiro + tipo de monta ou leiloeiro, com pelo menos 10 vendidos;
4. tipo de monta no mercado, com pelo menos 10 vendidos;
5. mercado geral, com pelo menos 30 vendidos.

Quando a monta do lote é conhecida (pequena, média, grande ou sem monta), só valem os recortes da mesma monta. Os recortes sem monta ficam para lotes sem monta informada ou com texto não classificado (0.54.2).

A média de venda e a média condicional são calculadas em `% da FIPE` usando `soldPrice ?? price` (ou `price` quando não há `soldPrice`). O total recomendado usa a média de venda: `FIPE atual × média de venda`; quando houver regra de taxas para a fonte, o indicador desconta comissão, DSAL, logística e taxas operacionais para exibir o `lance até`. Sem amostra mínima de vendidos, o indicador não é exibido.

Na extensão de leilão ao vivo, o lote atual é cruzado com `scraped_vehicles` por URL, código,
lote e identidade do veículo. O painel reutiliza a FIPE do registro encontrado e aplica a mesma
análise de lance máximo usada nos cards. Uma FIPE escolhida ou digitada manualmente atualiza o
registro correspondente; sem correspondência, vale para o lote atual e segue no evento de
ingestão final.
Quando a página e o registro exato não possuem FIPE, o assistente procura uma referência em toda a
base `scraped_vehicles`, exigindo marca normalizada, mesmo ano-modelo e modelo compatível. A busca
prioriza o modelo exato e, entre versões similares igualmente próximas, usa o menor valor para não
inflar a margem. Essa FIPE aparece como `Referência não exata`, participa apenas da análise ao vivo
e não é gravada como FIPE própria do lote; o usuário ainda pode digitar uma FIPE manualmente.
No indicador financeiro, a origem dessa referência deve aparecer em um ícone `i` ao lado da FIPE.
O tooltip informa o modelo e o ano usados, explica que a correspondência não é exata e que o valor
não será salvo como FIPE do lote, sem criar uma linha adicional no card.
Na classificação visual do painel ao vivo, o lance atual sem taxas é comparado com o valor médio
histórico de venda, também sem taxas. O card permanece verde enquanto o lance não superar essa
referência; o total estimado com taxas é exibido separadamente e não altera essa cor.
Os valores do lance e da FIPE podem ser substituídos temporariamente no painel para simular, em tempo
real, taxas, margem, percentuais da FIPE e comparação histórica. A simulação é somente visual, não
entra na coleta nem no salvamento, é descartada ao trocar de lote e pode ser restaurada pelo botão de
atualização.
Na troca de identidade do veículo, lance e FIPE entram em quarentena: os valores financeiros, as
simulações e o retorno do assistente anterior são limpos antes de o novo lote ser calculado.
Quando o painel comparar totais, deve aplicar a mesma regra de taxas à venda média histórica. Nunca
comparar o total atual com taxas diretamente ao valor histórico de venda sem taxas.
Nos indicadores principais do painel ao vivo, a margem corresponde à FIPE menos o total com taxas.
O bloco usa três níveis compactos: `Lance atual | Margem | % da FIPE`, os respectivos valores e
`Média | FIPE | Valor total` como referências. A margem deve ser identificada como `c/ taxas` e o
percentual como `total`, pois ambos consideram as taxas. O valor total abaixo do percentual também
inclui as taxas, sem repetir uma linha isolada com a parcela `taxas + valor`. O percentual principal é sempre o total
com taxas sobre a FIPE, não apenas o lance. Mensagens de estado da coleta ficam na barra de ações, ao
lado do controle de ativação.
As três colunas devem compartilhar alturas fixas para título, valor principal e referência, alinhando
horizontalmente as linhas mesmo quando o percentual usar uma fonte maior ou o valor for editável.
Lotes favoritos são identificados somente pela tag `Favorito` e pela borda amarela do card. O painel
não repete um banner explicativo, mas mantém inalterados o salvamento prioritário e o envio do
resultado final pelo WhatsApp quando configurado.
O controle de envio fica como um chip compacto `WhatsApp`, com checkbox, ao lado do status do lote.
Não deve existir um cartão vertical separado nem uma mensagem inferior específica repetindo que o
favorito será salvo e enviado; enquanto aguarda, o estado usa apenas `Aguardando resultado final`.
Ao carregar uma página de leilão autenticada sem preferência anterior, a coleta inicia ativa. O botão
principal deve refletir o estado na mesma inicialização: vermelho com ícone de parar quando estiver
capturando e verde com ícone de play somente quando estiver pausado.
O indicador de lance exibe a venda média histórica como referência secundária. A Análise IA usa uma
única grade compacta: `Média` centralizada na primeira coluna e `Venda`, `Condicional` e `FIPE` nas
três seguintes. Cada indicador apresenta o valor sem taxas e, logo abaixo, seu equivalente `c/ taxas`,
sem repetir uma segunda linha de cabeçalhos. A amostra informa a quantidade de vendidos e a base usada
no cálculo. Os detalhes exibem comitente, pátio, condição e chassi quando disponíveis.
Comitente e pátio permanecem em uma única linha visual, com reticências quando excedem a largura; o
valor completo fica no DOM, no título e pode ser copiado ao clicar.

---

## WhatsApp / Envio

- Envio sempre 1 veículo por vez — sem envio em lote
- Veículo finalizado enviado pelo WhatsApp deve deixar o desfecho claro: `sold`, `conditional` ou `not_sold`
- Resultado final inclui valor de arremate e `% FIPE` quando disponíveis
- Favoritos do Picareta enviam automaticamente os resultados `sold`, `conditional` e `not_sold`, independentemente do checkbox WhatsApp do lote. Não vendido usa a legenda `FAVORITO NÃO VENDIDO` e `Último lance`; sem lance positivo, informa `Sem lance registrado` e omite taxas, total e margem. A trava por resultado/valor e a janela de 30 minutos continuam valendo, sem envio retroativo de capturas antigas (Bot Anúncios 0.40.2).
- Mensagens incluem `Análise IA` com lance máximo, total com taxas, média histórica da FIPE e tamanho da amostra quando houver histórico suficiente
- Mensagens de leilão finalizado usam linhas curtas: desfecho/fonte, veículo, FIPE, condição, arremate, taxas, total, data e link separado
- Mensagens incluem monta e sinais relevantes encontrados nos textos do veículo, como financiamento e enchente/alagamento
- Delay entre mensagens: `ZAPI_DELAY_MESSAGE` segundos (env, default 2)
- Máximo de imagens por mensagem: `ZAPI_MAX_IMAGES` (env, default 5)
- Ao enviar, registrar em `favorites` + atualizar `vehicles.status = "sent"`
- Worker (`src/worker.ts`) processa comandos de busca vindos do WhatsApp — processo separado
- No assistente ao vivo, o envio de cada resultado final é uma preferência da sessão, desativada por
  padrão. Quando ativada, usa uma chave idempotente por sessão, lote, resultado e valor; o mesmo lote
  não pode disparar simultaneamente o envio automático da sessão e o envio de favorito.

## Integridade do leilão ao vivo

- Toda mensagem do chat é fato de auditoria, mesmo quando não puder ser classificada no momento.
- `sold`, `conditional` e `not_sold` são os únicos resultados terminais consolidados.
- `unknown`/“Sem resultado” representa uma exceção pendente, nunca um quarto resultado válido.
- Ao encerrar a sessão, cada lote observado sem evento terminal gera `resultado_final_ausente`; um
  evento terminal posterior resolve a exceção sem apagar seu histórico.
- O log bruto fica disponível por sete dias e pode ser sincronizado ou exportado novamente pela
  extensão; a retenção técnica de oito dias evita expiração na borda da janela.
- `auctionSessionKey` separa os leilões do mesmo dia. O identificador oficial é preferido e data,
  horário e comitente servem como metadados de apresentação e filtro.
- O chassi é opcional, preservado em formato bruto e normalizado, e nunca deve substituir sozinho a
  identidade do lote quando estiver parcial ou mascarado.

---

## O que foi removido intencionalmente

| Funcionalidade                | Motivo                                                 |
| ----------------------------- | ------------------------------------------------------ |
| Salvar por URL                | Substituído pela persistência padronizada via scraping |
| Seleção de envio em lote      | Fluxo é sempre 1 a 1 para manter controle              |
| Consulta FIPE por placa na UI | Disponível apenas internamente via worker              |

## Oportunidades automáticas do Picareta

O Picareta mantém uma fila persistente das oportunidades abaixo da média histórica e chama o envio individual do bot uma vez por minuto, com pausa de cinco minutos após dez aceites. Essa automação inclui coletas diárias e manuais cloud e independe dos filtros pessoais de Push. Não há seleção em lote no Preview.

`POST /api/vehicles/:id/send` aceita `{ automatic: true, caption }` ou apenas `{ caption }`, sempre com a chave `SCRAPER_SERVICE_KEY` em `x-scraper-service-key` quando uma legenda é enviada. A legenda preparada pelo Picareta inclui análise, custos, link público e, quando aplicável, FIPE de referência não exata. O bot usa a foto e o destino Z-API já configurados e respeita `ZAPI_DELAY_MESSAGE`. `automatic: true` também ignora lotes já enviados e recusa lotes finalizados/com resultado — regras exclusivas do fluxo automático. O clique manual "Enviar para WhatsApp" na página de oportunidades do Picareta envia a mesma legenda rica (sem as regras `automatic`); sem `caption`, o bot usa sua própria formatação padrão de `VehicleRecord`.

O favorito só nasce depois de aceite da Z-API. A FIPE original do veículo e `fipeAtSend` do favorito não são substituídos pela referência inferida da legenda. O Picareta conserva o histórico de aceite e suspende reenvios de resultado ambíguo para conferência do grupo.

O aviso sonoro de lote favorito usa Web Audio somente depois de um `pointerdown` ou `keydown`
confiável do usuário. A detecção automática nunca pode criar ou tentar retomar um `AudioContext`;
quando o áudio ainda estiver bloqueado, o aviso fica pendente para a próxima interação sem gerar erro
na página do leiloeiro.

Quando autenticado, o cabeçalho da extensão concentra título, versão, estado, identificação curta do
usuário, telefone, saída e fechamento na mesma faixa. Não deve existir um cartão de sessão separado
consumindo altura do painel; nome e telefone podem truncar visualmente sem perder o valor completo no DOM.

### Identidade do lote no assistente ao vivo

A correspondência com a base exige código oficial integral (com precedência quando informado), URL exata ou combinação de leilão e lote. Marca, modelo, ano e lote isolado não identificam um veículo. Sem correspondência exata, não herdar favorito, modelo, FIPE ou lance de outro registro; referências FIPE continuam no fluxo separado.

### Preservação das observações ao abrir detalhes

Leituras parciais atualizam somente campos preenchidos da observação. A extensão informa `captureContext: vehicle_detail` na análise de uma página individual: seus dados cadastrais podem enriquecer a observação, mas não substituem lance, resultado ou mensagem da sala ao vivo. Snapshots locais substituem somente sessões explicitamente publicadas e serializam gravações de abas concorrentes.

## Agenda no Picareta (0.34.0)

As coletas cloud e em layers passam a conservar o horário Sodré, o link/ID de catálogo Copart e Sodré e o horário de card VIP, alimentando `/leiloes` no Picareta 0.165.0. O intervalo sem fim confirmado não deve afirmar transmissão ao vivo; o Picareta cruza a agenda com eventos recentes de sessão. A futura abertura automática pelo worker Windows, 30 minutos antes, com perfis persistentes e credenciais locais protegidas, está planejada em `picareta/docs/11-interface-agenda-worker-leiloes.md`. O script atual de inicialização não foi modificado nesta entrega.

## Pestana Leilões

O lance efetivo tem precedência sobre o inicial. Somente status `Vendido` confirma `sold`, e `soldPrice` exige `valor > 0`; `Condicional` e `Não vendido` têm status próprios. `Aguardando repasse` não confirma resultado. Monta `Não se aplica` não comprova ausência de sinistro, portanto fica desconhecida. Valores de avaliação e taxas de outros leiloeiros não são usados como FIPE/taxas Pestana. Filtros geográficos e de monta seguem o fluxo existente.

## Coleta Vardana/Pampa Sul e grupo Picareta (0.37.0)

Vardana “Aguardando avaliação” mantém lance nulo. O endpoint de botões é consultado apenas para ler o lance/situação exibidos: não enviar ofertas, sessão de lance ou login. CLI/cloud complementam FIPE ausente com referência do mesmo ano-modelo e cache; a FIPE fornecida pelo leiloeiro tem precedência.

Pampa Sul consulta categoria Veículos, todos os links de paginação e o endpoint público de atualização. Próximo lance mínimo, comissão, taxa de pátio e avaliação não são preço atual/FIPE. Situações 2, 3 e 10 correspondem, respectivamente, a vendido, não vendido e condicional. Não herdar taxas DSAL de outro leiloeiro.

O envio automático iniciado pelo Picareta passa a aceitar abaixo e dentro da faixa média histórica, conforme seu preset, piso e teto existentes. O bot continua responsável pelo destino, espaçamento Z-API e favorito após aceite; esta mudança não envia mensagens de teste ao grupo.


### Assistente ao vivo: média entre fontes (0.47.7)

Na extensão, a referência principal usa todas as vendas reais compatíveis das fontes ativas, sem priorizar o leiloeiro do lote. A seleção prioriza ano e monta dentro da identidade do veículo; condicionais permanecem separados. Uma venda já fornece referência, inclusive sem FIPE. Cada venda tem o mesmo peso. A origem fica como detalhe extra: `sourceBreakdown` contém média e quantidade por fonte do mesmo recorte principal. Com monta conhecida, a média usa somente a mesma monta: primeiro no mesmo ano, depois em outros anos do modelo (indicado no rótulo); sem venda da mesma monta, não há média (0.54.2). Sem monta informada, o rótulo avisa `montas variadas`. Essa regra pertence a `buildLiveVehicleMarketAnalysis`; os critérios legados de outras telas descritos anteriormente não se aplicam ao assistente ao vivo.
