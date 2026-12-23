import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
if (!globalThis.File) globalThis.File = class File {}
const { load } = require('cheerio')
const script = readFileSync(new URL('../.extension/copart-live-collector/content.js', import.meta.url), 'utf8')
const manifest = JSON.parse(readFileSync(new URL('../.extension/copart-live-collector/manifest.json', import.meta.url), 'utf8'))
const fixture = readFileSync(new URL('./fixtures/freitas-painel-live.html', import.meta.url), 'utf8')
const pregao = 'https://painel4.freitasleiloeiro.com.br/Leiloes/Pregao/8238'
const painel = 'https://www.freitasleiloeiro.com.br/Leiloes/Painel?leilaoId=8238'
const lotUrl = 'https://www.freitasleiloeiro.com.br/Leiloes/LoteDetalhes?leilaoId=8238&loteNumero=228'

function reader(html = fixture, url = pregao) {
  const $ = load(html), window = {}, storage = new Map()
  const context = vm.createContext({ window, URL, location: new URL(url), document: {}, console, Intl, Date,
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
  })
  vm.runInContext(script.replace('  if (window.top !== window) {', `
    window.test = { state, buildPreviewEvent, isFreitasHref, isSupportedPage, getActiveAdapter, getAdapterForEvent,
      getHardSaveBlockReason, getSoftSaveBlockReason, getBidSimulationValues, stabilizeCopartLiveEvent,
      rememberFreitasYard, applyFreitasKnownYard, getDecisionKey, buildReactiveFeeEstimate,
      setElements(reader) { getElements = reader; },
    };
    return;
    if (window.top !== window) {`), context)
  const element = node => ({ textContent: $(node).text(), getAttribute: key => $(node).attr(key), tagName: node.tagName?.toUpperCase() })
  window.test.setElements(selectors => [...new Set(selectors.flatMap(selector => $(selector).toArray()))].map(element))
  window.test.state.settings = { autoSaveStates: ['SP'], allowTrucks: false, allowMotorcycles: false, ignoredCategories: [], allowedCategories: [], requireDetectedState: true, ignoreLargeDamage: true }
  return { ...window.test, $ }
}

test('reconhece o painel público e o pregão do Painel 4.0, sem player ou hosts falsos', () => {
  const c = reader()
  assert.equal(c.isSupportedPage(), true)
  assert.equal(c.getActiveAdapter().id, 'freitas')
  assert.equal(c.getAdapterForEvent({ source: 'freitas' }).id, 'freitas')
  for (const url of [pregao, `${pregao}/`, 'https://painel4.freitasleiloeiro.com.br/leiloes/pregao/8238', painel, 'https://freitasleiloeiro.com.br/leiloes/painel?leilaoId=8238']) {
    assert.equal(c.isFreitasHref(url), true, url)
  }
  for (const url of [
    'http://painel4.freitasleiloeiro.com.br/Leiloes/Pregao/8238',
    'https://painel4.freitasleiloeiro.com.br/player/principal/player-veiculos-all.html',
    'https://painel4.freitasleiloeiro.com.br/Leiloes/Pregao/8238/fotos',
    'https://painel4.freitasleiloeiro.com.br.evil.test/Leiloes/Pregao/8238',
    'https://user@painel4.freitasleiloeiro.com.br/Leiloes/Pregao/8238',
    'https://www.freitasleiloeiro.com.br/Leiloes/Painel',
    lotUrl,
  ]) assert.equal(c.isFreitasHref(url), false, url)
})

test('manifesto injeta no painel e no iframe do pregão, nunca no domínio inteiro', () => {
  const matches = manifest.content_scripts[0].matches.filter(value => value.includes('freitas'))
  assert.deepEqual(matches, [
    'https://*.freitasleiloeiro.com.br/Leiloes/Painel*',
    'https://*.freitasleiloeiro.com.br/leiloes/painel*',
    'https://*.freitasleiloeiro.com.br/Leiloes/Pregao/*',
    'https://*.freitasleiloeiro.com.br/leiloes/pregao/*',
  ])
  assert.equal(manifest.content_scripts[0].all_frames, true, 'o iframe painel4 precisa da ponte de frames')
})

test('HTML real: lote 228 Corolla vendido por 18.500, sem usar próximo lance, licitante ou foto de outro lote', () => {
  const c = reader(), event = c.buildPreviewEvent()
  assert.equal(event.source, 'freitas')
  assert.equal(event.auctionId, '8238')
  assert.equal(event.lot, '228')
  assert.equal(event.code, null)
  assert.equal(event.vehicleUrl, lotUrl, 'mesma URL canônica gravada pelo scraper')
  assert.equal(event.brand, 'TOYOTA')
  assert.equal(event.model, 'COROLLA XEI18VVT')
  assert.equal(event.yearModel, '2005/2005')
  assert.equal(event.fuel, 'GASOLINA')
  assert.equal(event.bid, 18500)
  assert.equal(event.bidRaw, 'R$ 18.500,00')
  assert.equal(event.saleStatus, 'sold')
  assert.equal(event.message, 'VENDIDO')
  assert.equal(event.yard, null, 'CAMPOS GERAIS/MG é a cidade do licitante, não o pátio')
  assert.equal(event.damage, null, 'texto genérico "classificação de monta" não é monta do lote')
  assert.equal(event.condition, 'AR COND DIR HIDR')
  assert.equal(event.imageUrl, 'https://cdn3.freitasleiloeiro.com.br/LEILOES/8238/FOTOS/228/LT228_01.JPG')
  assert.deepEqual(JSON.parse(JSON.stringify(event.publishedFees)), { commissionRate: 0.05, operationalExpenses: 2350, logistics: 500 })
  assert.equal(event.captureReady, true)
  assert.equal(c.getHardSaveBlockReason(event), null)
  assert.equal(c.getDecisionKey(event), 'freitas:auction:8238:lot:228')
})

test('título importado com ano de dois dígitos e status em pregão não fecha o lote', () => {
  const c = reader()
  c.$('#spnLoteNumero').text('011')
  c.$('#spnDescricaoLote').html('<font dir="auto"><font dir="auto">I/FORD FOCUS 2L FC FLEX, 12/13, PLACA: F__-___1, GASOLINA/ÁLCOOL, PRATA</font></font>')
  c.$('#spnStatusLote').html('<font dir="auto"><font dir="auto">DOU-LHE DUAS</font></font>')
  const event = c.buildPreviewEvent()
  assert.equal(event.lot, '11')
  assert.equal(event.brand, 'FORD')
  assert.equal(event.model, 'FOCUS 2L FC FLEX')
  assert.equal(event.yearModel, '2012/2013')
  assert.equal(event.saleStatus, 'open')
  assert.equal(event.imageUrl, null, 'galeria ainda é do lote anterior')
  assert.match(event.vehicleUrl, /loteNumero=11$/)
  assert.equal(c.getHardSaveBlockReason(event), 'Aguardando resultado')
})

test('somente status explícitos confirmam resultado; repasse e retirado continuam abertos', () => {
  const c = reader()
  const cases = { 'NÃO VENDIDO': 'not_sold', 'SEM LANCES': 'not_sold', CONDICIONAL: 'conditional', 'VENDIDO CONDICIONAL': 'conditional', ARREMATADO: 'sold', REPASSE: 'open', RETIRADO: 'open', 'DOU-LHE UMA': 'open', '[Status]': 'open' }
  for (const [text, expected] of Object.entries(cases)) {
    c.$('#spnStatusLote').text(text)
    assert.equal(c.buildPreviewEvent().saleStatus, expected, text)
  }
})

test('HTML inicial com marcadores não libera captura, lance ou taxas', () => {
  const c = reader()
  c.$('#spnLoteNumero').text('001')
  c.$('#spnDescricaoLote').text('[Descrição do Lote]')
  c.$('#spnStatusLote').text('[Status]')
  for (const id of ['#spnLoteMaiorLanceValor', '#spnLoteDespAdm', '#spnLoteLogistica']) c.$(id).text('[0.00]')
  const event = c.buildPreviewEvent()
  assert.equal(event.description, null)
  assert.equal(event.bid, null)
  assert.equal(event.publishedFees, null)
  assert.equal(event.saleStatus, 'open')
  assert.equal(event.captureReady, false)
})

test('página pública do painel informa apenas o leilão; o lote chega pelo iframe', () => {
  const event = reader('<html><body><iframe src="https://painel4.freitasleiloeiro.com.br/Leiloes/Pregao/8238"></iframe></body></html>', painel).buildPreviewEvent()
  assert.equal(event.source, 'freitas')
  assert.equal(event.auctionId, '8238')
  assert.equal(event.lot, null)
  assert.equal(event.captureReady, false)
})

test('taxas publicadas: 5% + despesas 2.350 + logística 500 acompanham o lance simulado', () => {
  const c = reader(), event = c.buildPreviewEvent()
  const base = { source: 'freitas', ...event.publishedFees }
  const result = c.getBidSimulationValues(18500, null, 30000, base, null)
  assert.equal(result.feeEstimate.commission, 925)
  assert.equal(result.feeEstimate.logistics, 500)
  assert.equal(result.total, 22275)
  assert.equal(result.margin, 7725)
  assert.equal(c.getBidSimulationValues(18500, 20000, 30000, base, null).total, 23850)
  assert.equal(c.buildReactiveFeeEstimate({ source: 'pestana', commissionRate: 0.05, operationalExpenses: 2350, logistics: 500 }, 18500).total, 21775, 'Pestana segue sem logística')
})

test('pátio do veículo raspado libera o filtro de UF somente para o mesmo leilão/lote/título', () => {
  const c = reader(), event = c.buildPreviewEvent()
  assert.equal(c.getSoftSaveBlockReason(event), 'Sem estado')
  c.rememberFreitasYard(event, 'Pátio Freitas - Rua Exemplo, 100 - Cotia/SP')
  const withYard = c.applyFreitasKnownYard(event)
  assert.equal(withYard.yard, 'Pátio Freitas - Rua Exemplo, 100 - Cotia/SP')
  assert.equal(c.getSoftSaveBlockReason(withYard), null)
  const otherTitle = c.applyFreitasKnownYard({ ...event, description: 'HONDA/CIVIC LXR, 14/14' })
  assert.equal(otherTitle.yard, null, 'título diferente no mesmo número não herda o pátio')
  c.rememberFreitasYard(event, 'Pátio - Contagem/MG')
  assert.equal(c.getSoftSaveBlockReason(c.applyFreitasKnownYard(event)), 'Estado ignorado: MG (configure em ⚙️ Config)')
})

test('troca de lote aguarda 3 s antes de aceitar status e lance do novo número', () => {
  const c = reader(), event = c.buildPreviewEvent()
  const first = c.stabilizeCopartLiveEvent(event)
  assert.equal(first.captureReady, false)
  assert.equal(first.saleStatus, 'open')
  assert.equal(first.bid, null)
  c.state.copartLiveIdentityChangedAt = Date.now() - 1500
  assert.equal(c.stabilizeCopartLiveEvent(event).captureReady, false, 'janela da Copart (900 ms) não basta para a Freitas')
  c.state.copartLiveIdentityChangedAt = Date.now() - 3100
  const stable = c.stabilizeCopartLiveEvent(event)
  assert.equal(stable.captureReady, true)
  assert.equal(stable.saleStatus, 'sold')
  assert.equal(stable.bid, 18500)
})

test('ingestão real grava a URL canônica do scraper, ignora link forjado e aplica UF do pátio', async () => {
  const ts = require('typescript'), modules = new Map()
  function compile(path, suffix = '') {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8') + suffix
    const context = vm.createContext({ exports: {}, URL, Date, TextEncoder, crypto: globalThis.crypto, AbortSignal,
      fetch: async () => { throw new Error('Freitas não consulta rede na ingestão') },
      require: id => { assert.ok(modules.has(id), `dependência inesperada ${id}`); return modules.get(id) },
      defineEventHandler: handler => handler,
    })
    vm.runInContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context)
    return context.exports
  }
  modules.set('./pestana-url', compile('../shared/utils/pestana-url.ts'))
  modules.set('#shared/utils/hash', compile('../shared/utils/hash.ts'))
  modules.set('#shared/utils/damage', compile('../shared/utils/damage.ts'))
  modules.set('./damage', modules.get('#shared/utils/damage'))
  modules.set('node:crypto', require('node:crypto'))
  modules.set('#shared/utils/live-vehicle-history', compile('../shared/utils/live-vehicle-history.ts'))
  modules.set('#shared/utils/vehicle-retention', compile('../shared/utils/vehicle-retention.ts'))
  modules.set('../../utils/sodre-live-identity', compile('../layers/cars/server/utils/sodre-live-identity.ts'))
  modules.set('../../utils/pestana-live-identity', { resolvePestanaLiveIdentity: async () => { throw new Error('não é Pestana') } })
  modules.set('../../utils/freitas-live-identity', compile('../layers/cars/server/utils/freitas-live-identity.ts'))
  for (const id of ['../../utils/live-auction-extension-auth', '../../utils/schemas/vehicle', '../../utils/live-vehicle-sync-outbox', '../../utils/favorite-lot-result', '../../utils/live-auction-capture']) modules.set(id, {})
  modules.set('#shared/utils/copart-auction-room', { copartAuctionRoomUrl: value => value })
  const { normalizeVehicle } = compile('../layers/cars/server/api/vehicles/ingest.post.ts', '\nexport { normalizeVehicle }\n')
  const event = { ...reader().buildPreviewEvent(), yard: 'Pátio Freitas - Cotia/SP', allowedStates: ['SP'] }
  const result = await normalizeVehicle(event)
  assert.equal(result.ok, true)
  assert.equal(result.vehicle.source, 'freitas')
  assert.equal(result.vehicle.url, lotUrl)
  assert.equal(result.vehicle.auctionId, '8238')
  assert.equal(result.vehicle.lot, '228')
  assert.equal(result.vehicle.saleStatus, 'sold')
  assert.equal(result.vehicle.soldPrice, 18500)
  assert.equal(result.vehicle.year, 2005)
  assert.equal(result.vehicle.state, 'SP')
  assert.equal(result.vehicle.externalId, modules.get('#shared/utils/live-vehicle-history').liveOccurrenceExternalId(result.vehicle))
  const forged = await normalizeVehicle({ ...event, vehicleUrl: 'https://evil.test/lote', lot: '011' })
  assert.match(forged.vehicle.url, /leilaoId=8238&loteNumero=11$/)
  assert.equal((await normalizeVehicle({ ...event, lot: null })).reason, 'url_ausente')
  assert.equal((await normalizeVehicle({ ...event, allowedStates: ['SC'] })).ok, false, 'filtro de UF continua no backend')
  assert.equal((await normalizeVehicle({ ...event, saleStatus: 'open', message: 'DOU-LHE DUAS' })).reason, 'status_nao_finalizado')
})
