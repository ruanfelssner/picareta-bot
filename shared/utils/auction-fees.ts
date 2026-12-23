import type { VehicleRecord, VehicleSource } from '../types/vehicle'

export type FeeVehicleKind = 'moto' | 'carro_passeio' | 'caminhonete_suv' | 'caminhao'

// `logistics` só existe quando o leiloeiro publica a remoção separadamente (Freitas).
export type PublishedAuctionFees = { commissionRate: number; operationalExpenses: number; logistics?: number }

export function normalizePublishedAuctionFees(value: unknown): PublishedAuctionFees | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { commissionRate, operationalExpenses, logistics } = value as Record<string, unknown>
  if (typeof commissionRate !== 'number' || !Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 1
    || typeof operationalExpenses !== 'number' || !Number.isFinite(operationalExpenses) || operationalExpenses < 0) return null
  if (logistics != null && (typeof logistics !== 'number' || !Number.isFinite(logistics) || logistics < 0)) return null
  const terms: PublishedAuctionFees = { commissionRate, operationalExpenses: Math.round(operationalExpenses * 100) / 100 }
  if (typeof logistics === 'number') terms.logistics = Math.round(logistics * 100) / 100
  return terms
}

export interface VehicleFeeEstimate {
  source: VehicleSource
  basePrice: number
  commission: number
  dsal: number
  fixedFees: number
  logistics: number
  yardFee?: number
  commissionRate?: number
  operationalExpenses?: number
  feesTotal: number
  total: number
  vehicleKind: FeeVehicleKind
  mode: 'fixed' | 'auction'
}

type FeeVehicleInput = Pick<
  VehicleRecord,
  'source' | 'price' | 'soldPrice' | 'brand' | 'model' | 'title' | 'description' | 'damage' | 'fipe'
>

const FIXED_FEE_SOURCES = new Set<VehicleSource>([
  'vs-veiculos',
  'ph-batidos',
])

const AUCTION_FEE_SOURCES = new Set<VehicleSource>([
  'sodre',
  'copart',
  'favareto',
  'claudio-kuss',
  'vardana',
  'vipleiloes',
])

const FIXED_FEE_VALUE = 800
const AUCTIONEER_COMMISSION_RATE = 0.05
const FIXED_OPERATIONAL_FEES = {
  atpvDocument: 150,
  yardLoading: 100,
  bankSlip: 10,
}

const LOGISTICS_BY_KIND: Record<FeeVehicleKind, number> = {
  moto: 250,
  carro_passeio: 500,
  caminhonete_suv: 800,
  caminhao: 1500,
}

const DSAL_TABLE = [
  { min: 0, max: 4_999, value: 600 },
  { min: 5_000, max: 9_999, value: 900 },
  { min: 10_000, max: 19_999, value: 1_400 },
  { min: 20_000, max: 29_999, value: 1_900 },
  { min: 30_000, max: 49_999, value: 2_900 },
  { min: 50_000, max: 74_999, value: 3_500 },
  { min: 75_000, max: 999_999, value: 4_500 },
]

export function formatAuctionFeeMoney(value: number | null): string {
  return value != null ? `R$ ${Math.round(value).toLocaleString('pt-BR')}` : '-'
}

export function estimateVehicleFees(vehicle: FeeVehicleInput, priceOverride?: number | null, publishedFees?: unknown): VehicleFeeEstimate | null {
  const usesPublishedFees = vehicle.source === 'pestana' || vehicle.source === 'freitas'
  const basePrice = normalizePositiveMoney(priceOverride ?? vehicle.soldPrice ?? vehicle.price, vehicle.source === 'pampasul' || usesPublishedFees)
  if (basePrice == null) return null

  // Pestana e Freitas publicam as condições do lote na sala; sem elas, não presumir taxas.
  if (usesPublishedFees) {
    const terms = normalizePublishedAuctionFees(publishedFees)
    if (!terms) return null
    const commission = Math.round(basePrice * terms.commissionRate * 100) / 100
    const logistics = vehicle.source === 'freitas' ? terms.logistics ?? 0 : 0
    const feesTotal = Math.round((commission + terms.operationalExpenses + logistics) * 100) / 100
    return {
      source: vehicle.source, basePrice, commission, commissionRate: terms.commissionRate,
      operationalExpenses: terms.operationalExpenses, dsal: 0, fixedFees: 0, logistics,
      feesTotal, total: Math.round((basePrice + feesTotal) * 100) / 100,
      vehicleKind: inferVehicleKind(vehicle), mode: 'auction',
    }
  }

  if (FIXED_FEE_SOURCES.has(vehicle.source)) {
    return buildFixedFeeEstimate(vehicle.source, basePrice)
  }

  if (vehicle.source === 'pampasul') {
    const commission = Math.round(basePrice * AUCTIONEER_COMMISSION_RATE * 100) / 100
    const yardFee = 800
    const feesTotal = Math.round((commission + yardFee) * 100) / 100
    return {
      source: vehicle.source, basePrice, commission, yardFee, dsal: 0, fixedFees: 0, logistics: 0,
      feesTotal, total: Math.round((basePrice + feesTotal) * 100) / 100,
      vehicleKind: inferVehicleKind(vehicle), mode: 'auction',
    }
  }

  if (!AUCTION_FEE_SOURCES.has(vehicle.source)) return null

  return buildAuctionFeeEstimate(vehicle, basePrice)
}

export function formatVehicleFeeEstimateTitle(estimate: VehicleFeeEstimate | null): string | null {
  if (!estimate) return null

  if (estimate.source === 'freitas') {
    return [
      `Comissão ${Math.round((estimate.commissionRate ?? 0) * 10000) / 100}%: ${formatAuctionFeeMoney(estimate.commission)}`,
      `Despesas operacionais: ${formatAuctionFeeMoney(estimate.operationalExpenses ?? null)}`,
      `Logística: ${formatAuctionFeeMoney(estimate.logistics)}`,
      `Taxas totais: ${formatAuctionFeeMoney(estimate.feesTotal)}`,
    ].join(' · ')
  }

  if (estimate.source === 'pestana') {
    return [
      `Comissão ${Math.round((estimate.commissionRate ?? 0) * 10000) / 100}%: ${formatAuctionFeeMoney(estimate.commission)}`,
      `Despesas operacionais: ${formatAuctionFeeMoney(estimate.operationalExpenses ?? null)}`,
      `Taxas totais: ${formatAuctionFeeMoney(estimate.feesTotal)}`,
    ].join(' · ')
  }

  if (estimate.source === 'pampasul') {
    return [
      `Comissão 5%: ${formatAuctionFeeMoney(estimate.commission)}`,
      `Taxa do pátio: ${formatAuctionFeeMoney(estimate.yardFee ?? 800)}`,
      `Taxas totais: ${formatAuctionFeeMoney(estimate.feesTotal)}`,
    ].join(' · ')
  }

  if (estimate.mode === 'fixed') {
    return `Taxa fixa estimada: ${formatAuctionFeeMoney(estimate.feesTotal)}`
  }

  return [
    `Comissão 5%: ${formatAuctionFeeMoney(estimate.commission)}`,
    `DSAL: ${formatAuctionFeeMoney(estimate.dsal)}`,
    `Logística: ${formatAuctionFeeMoney(estimate.logistics)}`,
    `Operacionais fixas: ${formatAuctionFeeMoney(estimate.fixedFees)}`,
    `Taxas totais: ${formatAuctionFeeMoney(estimate.feesTotal)}`,
  ].join(' · ')
}

export function calculateTotalFipePercent(total: number | null, fipe: number | null): number | null {
  if (total == null || fipe == null || fipe <= 0) return null
  return Math.round((total / fipe) * 100)
}

function buildFixedFeeEstimate(source: VehicleSource, basePrice: number): VehicleFeeEstimate {
  return {
    source,
    basePrice,
    commission: 0,
    dsal: 0,
    fixedFees: FIXED_FEE_VALUE,
    logistics: 0,
    feesTotal: FIXED_FEE_VALUE,
    total: basePrice + FIXED_FEE_VALUE,
    vehicleKind: 'carro_passeio',
    mode: 'fixed',
  }
}

function buildAuctionFeeEstimate(vehicle: FeeVehicleInput, basePrice: number): VehicleFeeEstimate {
  const commission = Math.round(basePrice * AUCTIONEER_COMMISSION_RATE)
  const dsal = findDsalFee(basePrice)
  const fixedFees = Object.values(FIXED_OPERATIONAL_FEES).reduce((sum, value) => sum + value, 0)
  const vehicleKind = inferVehicleKind(vehicle)
  const logistics = LOGISTICS_BY_KIND[vehicleKind]
  const feesTotal = commission + dsal + fixedFees + logistics

  return {
    source: vehicle.source,
    basePrice,
    commission,
    dsal,
    fixedFees,
    logistics,
    feesTotal,
    total: basePrice + feesTotal,
    vehicleKind,
    mode: 'auction',
  }
}

function findDsalFee(price: number): number {
  return DSAL_TABLE.find(row => price >= row.min && price <= row.max)?.value ?? DSAL_TABLE[DSAL_TABLE.length - 1]!.value
}

function inferVehicleKind(vehicle: FeeVehicleInput): FeeVehicleKind {
  const text = normalizeForMatch([
    vehicle.brand,
    vehicle.model,
    vehicle.title,
    vehicle.description,
    vehicle.damage,
  ].filter(Boolean).join(' '))

  if (/\b(MOTO|MOTOCICLETA|BIZ|CG|NXR|PCX|FAZER|YBR|XRE|BROS)\b/.test(text)) return 'moto'
  if (/\b(CAMINHAO|CAMINHÃO|ONIBUS|ÔNIBUS|CARRETA|TRATOR|SPRINTER)\b/.test(text)) return 'caminhao'
  if (/\b(SUV|PICAPE|PICAPES|PICKUP|CAMINHONETE|CAMIONETE|HILUX|SW4|S10|RANGER|L200|AMAROK|FRONTIER|TORO|STRADA|SAVEIRO|MONTANA|OROCH|RAM|RENEGADE|COMPASS|CRETA|TRACKER|HR V|T CROSS|NIVUS|KICKS|DUSTER)\b/.test(text)) {
    return 'caminhonete_suv'
  }

  return 'carro_passeio'
}

function normalizePositiveMoney(value: number | null | undefined, preserveCents = false): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  return preserveCents ? Math.round(value * 100) / 100 : Math.round(value)
}

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
