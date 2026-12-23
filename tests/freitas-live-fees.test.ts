import assert from 'node:assert/strict'
import test from 'node:test'
import { estimateVehicleFees, formatVehicleFeeEstimateTitle, normalizePublishedAuctionFees } from '../shared/utils/auction-fees'
import { freitasLotUrl, normalizeFreitasLotNumber } from '../layers/cars/server/utils/freitas-live-identity'

const vehicle = { source: 'freitas', price: 18500, soldPrice: null, brand: 'TOYOTA', model: 'COROLLA XEI18VVT',
  title: 'TOYOTA/COROLLA XEI18VVT, 05/05', description: '', damage: null, fipe: 30000 } as const
const terms = { commissionRate: 0.05, operationalExpenses: 2350, logistics: 500 }

test('Freitas soma comissão, despesas operacionais e logística publicadas no painel', () => {
  const result = estimateVehicleFees(vehicle, null, terms)!
  assert.equal(result.commission, 925)
  assert.equal(result.operationalExpenses, 2350)
  assert.equal(result.logistics, 500)
  assert.equal(result.feesTotal, 3775)
  assert.equal(result.total, 22275)
  assert.equal(result.dsal + result.fixedFees, 0)
  assert.match(formatVehicleFeeEstimateTitle(result)!, /Comissão 5%.*Despesas operacionais.*Logística: R\$ 500/)
})

test('Freitas sem condições publicadas não presume DSAL nem taxas fixas', () => {
  assert.equal(estimateVehicleFees(vehicle, null, null), null)
  assert.equal(estimateVehicleFees(vehicle, null, { commissionRate: 0.05 }), null)
  assert.equal(normalizePublishedAuctionFees({ ...terms, logistics: -1 }), null)
  assert.equal(estimateVehicleFees(vehicle, null, { commissionRate: 0.05, operationalExpenses: 2350 })!.total, 21775)
})

test('Pestana continua sem logística mesmo se o campo for enviado', () => {
  const pestana = { ...vehicle, source: 'pestana', price: 15300 } as const
  assert.deepEqual(normalizePublishedAuctionFees({ commissionRate: 0.05, operationalExpenses: 2350 }), { commissionRate: 0.05, operationalExpenses: 2350 })
  const result = estimateVehicleFees(pestana, null, terms)!
  assert.equal(result.logistics, 0)
  assert.equal(result.total, 18415)
})

test('URL canônica da Freitas é a mesma do scraper e rejeita identidades inválidas', () => {
  assert.equal(freitasLotUrl('8238', '228'), 'https://www.freitasleiloeiro.com.br/Leiloes/LoteDetalhes?leilaoId=8238&loteNumero=228')
  assert.equal(freitasLotUrl('8238', '011'), 'https://www.freitasleiloeiro.com.br/Leiloes/LoteDetalhes?leilaoId=8238&loteNumero=11')
  assert.equal(normalizeFreitasLotNumber('000'), null)
  for (const [auction, lot] of [[null, '1'], ['8238', null], ['abc', '1'], ['8238', '1;x'], ['0', '1']]) {
    assert.equal(freitasLotUrl(auction, lot), null, `${auction}/${lot}`)
  }
})
