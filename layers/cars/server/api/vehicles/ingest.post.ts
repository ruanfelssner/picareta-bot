import type { VehicleRecord, VehicleSaleStatus, VehicleSource } from '#shared/types/vehicle'
import { buildExternalId } from '#shared/utils/hash'
import { normalizeDamage } from '#shared/utils/damage'
import { assertLiveAuctionExtensionAuthorized } from '../../utils/live-auction-extension-auth'
import { VehicleModel } from '../../utils/schemas/vehicle'
import { areVehicleBrandsCompatible, inferSodreStateFromLocation, normalizeSodreLiveIdentity } from '../../utils/sodre-live-identity'
import { getVehicleRetentionDate } from '#shared/utils/vehicle-retention'
import { enqueueLiveVehicleSync, attemptLiveVehicleSync } from '../../utils/live-vehicle-sync-outbox'
import { buildLiveDamageHistory, conflictingLiveChassis, liveDamageObservedAt, liveOccurrenceExternalId, sameLiveOccurrence } from '#shared/utils/live-vehicle-history'
import { shareFavoriteLotResultIfNeeded, shareLiveLotResultIfRequested } from '../../utils/favorite-lot-result'
import { recordLiveAuctionCapture } from '../../utils/live-auction-capture'
import { copartAuctionRoomUrl } from '#shared/utils/copart-auction-room'
import { resolvePestanaLiveIdentity } from '../../utils/pestana-live-identity'
import { freitasLotUrl, normalizeFreitasAuctionId, normalizeFreitasLotNumber } from '../../utils/freitas-live-identity'

type LiveAuctionSource = Extract<VehicleSource, 'copart' | 'vipleiloes' | 'sodre' | 'pestana' | 'freitas'>

type LiveAuctionExtensionEvent = {
  source: LiveAuctionSource
  auctionId: string | null
  auctionSessionKey: string | null
  auctionUrl: string | null
  shareFinalResult: boolean
  lot: string | null
  code: string | null
  chassisRaw: string | null
  chassisNormalized: string | null
  description: string | null
  version: string | null
  yearModel: string | null
  brand: string | null
  model: string | null
  category: string | null
  fipe: number | null
  fipeRaw: string | null
  damage: string | null
  condition: string | null
  yard: string | null
  consignor: string | null
  bid: number | null
  bidRaw: string | null
  saleStatus: VehicleSaleStatus
  manualDecision: 'auto' | 'save' | 'skip'
  // `favorite`: lote favoritado no Picareta, salvo mesmo fora dos filtros fracos.
  decisionMode?: 'auto' | 'manual' | 'favorite' | null
  allowedStates?: string[] | null
  eventType: string | null
  imageUrl: string | null
  vehicleUrl: string | null
  message: string | null
  observedAt: Date
}

type NormalizedVehicle = Omit<VehicleRecord, '_id'>

type IngestedVehicleSummary = {
  source: LiveAuctionSource
  externalId: string
  url: string
  saleStatus: VehicleSaleStatus
  inserted: boolean
  brand: string
  model: string
  category: string | null
  year: number | null
  damage: string | null
  yard: string | null
  consignor: string | null
  imageUrl: string | null
  manualDecision: 'auto' | 'save' | 'skip'
}

type SkippedVehicleSummary = {
  index: number
  reason: string
}

const MAX_BATCH_SIZE = 25
const FINAL_SALE_STATUSES: VehicleSaleStatus[] = ['sold', 'conditional', 'not_sold']
const PESTANA_PICKUP_CATEGORIES = new Set(['CAMIONETE', 'CAMIONETES', 'CAMINHONETE', 'CAMINHONETES', 'CAMIONETA', 'CAMIONETAS'])
const SUPPORTED_EXTENSION_SOURCES = new Set<LiveAuctionSource>(['copart', 'vipleiloes', 'sodre', 'pestana', 'freitas'])
const BRAZIL_STATE_CODES = new Set([
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT',
  'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
])
const ALLOWED_COPART_CATEGORIES = new Set([
  'AUTOMOVEIS',
  'SUV GRANDES',
  'SUV PEQUENOS',
  'UTILITARIOS PEQUENOS',
  'UTILITARIOS GRANDES',
  'PICAPES GRANDES',
  'PICAPES PEQUENAS',
  'CAMINHAO',
  'CAMINHOES',
  'CAMINHOES LEVES',
  'CAMINHOES PESADOS',
  'CAMINHOES PEQUENOS',
  'CAMINHOES E REBOCADORES',
  'REBOCADOR',
  'REBOCADORES',
  'ONIBUS',
  'MICROONIBUS',
  'ONIBUS E MICROONIBUS',
  'MOTO',
  'MOTOS',
  'MOTOCICLETA',
  'MOTOCICLETAS',
])

export default defineEventHandler(async (event) => {
  useDb()
  const actor = await assertLiveAuctionExtensionAuthorized(event)

  const body = await readBody<unknown>(event)
  const rawItems = getInputArray(body)

  if (rawItems.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Envie um evento ou { events: [...] }.',
    })
  }

  const summaries: IngestedVehicleSummary[] = []
  const skipped: SkippedVehicleSummary[] = []
  let inserted = 0
  let updated = 0
  let picaretaSynced = true
  let picaretaSyncError: string | null = null

  console.info('[live-auction-ingest] recebido', {
    at: new Date().toISOString(),
    received: rawItems.length,
  })

  for (const [index, rawItem] of rawItems.slice(0, MAX_BATCH_SIZE).entries()) {
    // O estado observado pertence à auditoria e não depende de o veículo
    // passar pelos filtros de categoria/estado usados para persistência.
    if (isRecord(rawItem)) {
      await recordLiveAuctionCapture(rawItem, actor).catch((error) => {
        console.error('[live-auction-ingest] falha ao registrar observação', {
          index,
          error: error instanceof Error ? error.message : String(error),
          ...getRawLogContext(rawItem),
        })
      })
    }

    const normalized = await normalizeVehicle(rawItem)

    if (!normalized.ok) {
      skipped.push({ index, reason: normalized.reason })
      console.info('[live-auction-ingest] ignorado', {
        at: new Date().toISOString(),
        index,
        reason: normalized.reason,
        ...getRawLogContext(rawItem),
      })
      continue
    }

    const candidates = await VehicleModel.find({
      source: normalized.vehicle.source,
      url: normalized.vehicle.url,
    }).sort({ createdAt: 1, _id: 1 }).lean()
    const existing = candidates.find(candidate => candidate.externalId === normalized.vehicle.externalId && sameLiveOccurrence(candidate, normalized.vehicle))
      ?? candidates.find(candidate => sameLiveOccurrence(candidate, normalized.vehicle))
      ?? await VehicleModel.findOne({ externalId: normalized.vehicle.externalId }).lean()
    if (existing && (!areVehicleBrandsCompatible(normalized.vehicle.brand, existing.brand) || conflictingLiveChassis(existing, normalized.vehicle))) {
      const reason = 'identidade_conflitante'
      skipped.push({ index, reason })
      console.info('[live-auction-ingest] ignorado', {
        at: new Date().toISOString(),
        index,
        reason,
        existingBrand: existing.brand,
        ...getRawLogContext(rawItem),
      })
      continue
    }

    const vehicleUpdate = buildVehicleUpdate(normalized.vehicle)
    const lastCapturedBy = actor.kind === 'user' && actor.userId && actor.phone && actor.deviceId
      ? {
          userId: actor.userId,
          phone: actor.phone,
          name: actor.name,
          deviceId: actor.deviceId,
          capturedAt: new Date(),
        }
      : null
    const captureUserIds = lastCapturedBy
      ? [...new Set([
          ...(Array.isArray(existing?.captureUserIds) ? existing.captureUserIds : []),
          lastCapturedBy.userId,
        ])]
      : undefined
    if (lastCapturedBy) {
      vehicleUpdate.lastCapturedBy = lastCapturedBy
    }
    preserveExistingImageUrls(existing, vehicleUpdate)
    preserveKnownFinalSale(existing, normalized.item, vehicleUpdate)
    const currentVehicle = { ...normalized.vehicle, ...vehicleUpdate, damage: vehicleUpdate.damage ?? existing?.damage ?? normalized.vehicle.damage }
    vehicleUpdate.damageObservedAt = liveDamageObservedAt(existing, currentVehicle)
    vehicleUpdate.liveObservedAt = normalized.vehicle.scrapedAt
    const damageHistory = buildLiveDamageHistory(existing, { ...currentVehicle, ...vehicleUpdate })
    const syncVehicle = buildSyncVehicle({
      ...currentVehicle, ...vehicleUpdate, damageHistory,
      ...(captureUserIds ? { captureUserIds } : {}),
    }, existing)
    // Persist the complete evidence in the retry queue BEFORE replacing current fields.
    // Failure to enqueue aborts the write; a network failure after enqueue can retry safely.
    const syncIdentity = await enqueueLiveVehicleSync(syncVehicle)
    const vehicleInsert = buildVehicleInsert(normalized.vehicle, vehicleUpdate)

    const saved = await VehicleModel.updateOne(
      existing ? { _id: existing._id, $and: [
        { $or: [{ liveObservedAt: null }, { liveObservedAt: { $lte: normalized.vehicle.scrapedAt } }] },
        { $or: [{ damageObservedAt: null }, { damageObservedAt: { $lte: normalized.vehicle.scrapedAt } }] },
      ] } : { externalId: normalized.vehicle.externalId },
      {
        $set: vehicleUpdate,
        $setOnInsert: vehicleInsert,
        $addToSet: {
          damageHistory: { $each: damageHistory },
          ...(lastCapturedBy ? { captureUserIds: lastCapturedBy.userId } : {}),
        },
      },
      { upsert: !existing },
    )

    try {
      if (!await attemptLiveVehicleSync(syncIdentity)) {
        picaretaSynced = false
        picaretaSyncError ||= 'Sincronização com o Picareta não confirmou o recebimento.'
      }
    } catch (error) {
      picaretaSynced = false
      picaretaSyncError ||= error instanceof Error ? error.message : 'Falha ao sincronizar com o Picareta.'
      console.error('[live-auction-ingest] falha ao sincronizar resultado com Picareta', {
        externalId: normalized.vehicle.externalId,
        error: error instanceof Error ? error.message : String(error),
      })
    }

    if ((saved.matchedCount || saved.upsertedCount) && FINAL_SALE_STATUSES.includes(normalized.vehicle.saleStatus)) {
      const savedId = existing?._id
        ?? (await VehicleModel.findOne({ externalId: normalized.vehicle.externalId }, { _id: 1 }).lean())?._id
      // O envio ao WhatsApp não bloqueia a resposta da extensão; a trava
      // atômica no documento impede mensagens duplicadas.
      if (savedId) {
        if (normalized.item.shareFinalResult && normalized.item.auctionSessionKey) {
          void shareLiveLotResultIfRequested(String(savedId), normalized.item.observedAt, normalized.item.auctionSessionKey)
            .catch(error => console.error('[live-lot-result] erro inesperado', error))
        }
        else {
          void shareFavoriteLotResultIfNeeded(String(savedId), normalized.item.observedAt)
            .catch(error => console.error('[favorite-lot] erro inesperado', error))
        }
      }
    }

    const wasInserted = !existing
    if (wasInserted) inserted += 1
    else updated += 1

    console.info('[live-auction-ingest] salvo', {
      at: new Date().toISOString(),
      action: wasInserted ? 'insert' : 'update',
      source: normalized.vehicle.source,
      externalId: normalized.vehicle.externalId,
      title: normalized.vehicle.title,
      brand: normalized.vehicle.brand,
      model: normalized.vehicle.model,
      category: normalized.item.category,
      manualDecision: normalized.item.manualDecision,
      capturedByUserId: lastCapturedBy?.userId ?? null,
      year: normalized.vehicle.year,
      damage: normalized.vehicle.damage,
      yard: normalized.vehicle.yard,
      consignor: normalized.vehicle.consignor,
      imageUrl: normalized.vehicle.imageUrls[0] ?? null,
      imageCount: normalized.vehicle.imageUrls.length,
      lot: normalized.vehicle.lot,
      url: normalized.vehicle.url,
      saleStatus: normalized.vehicle.saleStatus,
      price: normalized.vehicle.price,
      fipe: normalized.vehicle.fipe,
    })

    summaries.push({
      source: normalized.item.source,
      externalId: normalized.vehicle.externalId,
      url: normalized.vehicle.url,
      saleStatus: normalized.vehicle.saleStatus,
      inserted: wasInserted,
      brand: normalized.vehicle.brand,
      model: normalized.vehicle.model,
      category: normalized.item.category,
      year: normalized.vehicle.year,
      damage: normalized.vehicle.damage,
      yard: normalized.vehicle.yard,
      consignor: normalized.vehicle.consignor,
      imageUrl: normalized.vehicle.imageUrls[0] ?? null,
      manualDecision: normalized.item.manualDecision,
    })
  }

  if (summaries.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Nenhum veiculo valido para salvar.',
      data: { skipped },
    })
  }

  return {
    ok: true,
    received: rawItems.length,
    accepted: summaries.length,
    inserted,
    updated,
    picaretaSynced,
    picaretaSyncError,
    skipped,
    vehicles: summaries,
  }
})

async function normalizeVehicle(value: unknown): Promise<{ ok: true, vehicle: NormalizedVehicle, item: LiveAuctionExtensionEvent } | { ok: false, reason: string }> {
  const item = normalizeInput(value)
  if (!item) return { ok: false, reason: 'payload_invalido' }
  if (!SUPPORTED_EXTENSION_SOURCES.has(item.source)) return { ok: false, reason: 'fonte_nao_suportada' }

  if (item.manualDecision === 'skip') return { ok: false, reason: 'ignorado_manualmente' }

  const isManualSave = item.manualDecision === 'save' && item.decisionMode !== 'auto'
  if (!FINAL_SALE_STATUSES.includes(item.saleStatus) && !isManualSave) {
    return { ok: false, reason: 'status_nao_finalizado' }
  }

  const brand = item.brand
  if (!brand) return { ok: false, reason: 'marca_ausente' }

  const model = item.model
  if (!model) return { ok: false, reason: 'modelo_ausente' }

  const categoryBlockReason = getCategoryBlockReason(item)
  if (!isManualSave && categoryBlockReason) return { ok: false, reason: categoryBlockReason }

  const location = parseLocation(item.yard, item.source === 'sodre' ? item.description : null)
  const stateBlockReason = getStateBlockReason(location.state, item.allowedStates)
  if (!isManualSave && stateBlockReason) return { ok: false, reason: stateBlockReason }

  if (item.source === 'pestana') {
    try { Object.assign(item, await resolvePestanaLiveIdentity(item)) }
    catch { return { ok: false, reason: 'identidade_pestana_indisponivel' } }
  }

  const url = buildVehicleUrl(item)
  if (!url) return { ok: false, reason: 'url_ausente' }

  const title = buildTitle(item, brand, model)
  if (!title) return { ok: false, reason: 'titulo_ausente' }

  const description = buildDescription(item, title)

  const now = new Date()
  const fipe = positiveNumber(item.fipe)
  const bid = positiveNumber(item.bid)
  const damage = getNormalizedDamage(item)
  const storedLocation = getStoredLocation(item, location)
  const externalId = liveOccurrenceExternalId({ source: item.source, url, lot: item.lot, auctionDate: item.observedAt, auctionId: item.auctionId })
    ?? await buildExternalId(item.source, url)
  const isFinished = item.saleStatus !== 'unknown'

  return {
    ok: true,
    item,
    vehicle: {
      source: item.source,
      externalId,
      brand,
      model,
      year: parseYear(item.yearModel),
      color: null,
      km: null,
      fuel: null,
      title,
      description,
      version: item.version,
      category: item.category,
      price: bid,
      priceRaw: item.bidRaw,
      url,
      imageUrls: item.imageUrl ? [item.imageUrl] : [],
      auctionId: item.auctionId,
      auctionSessionKey: item.auctionSessionKey,
      auctionUrl: item.auctionUrl,
      auctionDate: item.observedAt,
      auctionTimeKnown: false,
      lot: item.lot,
      chassisRaw: item.chassisRaw,
      chassisNormalized: item.chassisNormalized,
      damage,
      condition: item.condition,
      yard: storedLocation.yard,
      consignor: item.consignor,
      auctionStatus: isFinished ? 'finished' : 'unknown',
      auctionStatusRaw: item.message,
      auctionStatusCheckedAt: isFinished ? now : null,
      saleStatus: item.saleStatus,
      saleStatusRaw: item.message ?? item.eventType,
      saleStatusCheckedAt: isFinished ? now : null,
      soldPrice: item.saleStatus === 'sold' ? bid : null,
      soldPriceRaw: item.saleStatus === 'sold' ? item.bidRaw : null,
      fipe,
      fipeCode: null,
      fipeReferenceMonth: null,
      fipeFuel: null,
      fipeCheckedAt: fipe != null ? now : null,
      fipeBrandMatched: null,
      fipeModelMatched: null,
      location: storedLocation.location,
      city: storedLocation.city,
      state: storedLocation.state,
      scrapedAt: item.observedAt,
      expiresAt: getVehicleRetentionDate(item.observedAt),
      status: 'scraped',
      sentAt: null,
      sentTo: null,
      collectedVia: 'extension',
    },
  }
}

function normalizeInput(value: unknown): LiveAuctionExtensionEvent | null {
  if (!isRecord(value)) return null

  const source = normalizeSource(value['source'])
  const imageUrl = normalizeUrl(value['imageUrl'], source)
  const rawIdentity = {
    auctionId: normalizeText(value['auctionId']),
    code: normalizeLotCode(value['code']),
    imageUrl,
    vehicleUrl: normalizeUrl(value['vehicleUrl'], source),
  }
  const identity = source === 'sodre' ? normalizeSodreLiveIdentity(rawIdentity)
    : source === 'freitas' ? normalizeFreitasIdentity(rawIdentity, value['lot'])
      : rawIdentity
  const fipe = toNumber(value['fipe']) ?? toNumber(value['fipeRaw'])
  const saleStatus = normalizeSaleStatus(value['saleStatus'], value['message'])
  const finalSale = extractFinalSalePrice(value['message'])
  const bid = finalSale?.value ?? toNumber(value['bid']) ?? toNumber(value['bidRaw'])
  const bidRaw = finalSale?.raw ?? normalizeText(value['bidRaw'])

  return {
    source,
    auctionId: identity.auctionId,
    auctionSessionKey: normalizeText(value['auctionSessionKey'])
      ?? (identity.auctionId ? `${source}:${identity.auctionId}` : null),
    auctionUrl: source === 'copart' ? copartAuctionRoomUrl(value['auctionUrl']) : normalizeUrl(value['auctionUrl'], source),
    shareFinalResult: value['shareFinalResult'] === true,
    lot: source === 'freitas' ? normalizeFreitasLotNumber(value['lot']) : normalizeText(value['lot']),
    code: identity.code,
    chassisRaw: normalizeText(value['chassisRaw'] ?? value['chassis']),
    chassisNormalized: normalizeChassis(value['chassisNormalized'] ?? value['chassisRaw'] ?? value['chassis']),
    description: normalizeText(value['description']),
    version: normalizeText(value['version']),
    yearModel: normalizeText(value['yearModel']),
    brand: normalizeText(value['brand']),
    model: normalizeText(value['model']),
    category: normalizeText(value['category']) ?? (source === 'vipleiloes' ? 'Automóveis' : null),
    fipe,
    fipeRaw: normalizeText(value['fipeRaw']),
    damage: normalizeText(value['damage']) ?? (source === 'vipleiloes' ? 'Sem monta' : null),
    condition: normalizeText(value['condition']),
    yard: normalizeText(value['yard']),
    consignor: normalizeText(value['consignor']),
    bid,
    bidRaw,
    saleStatus,
    manualDecision: normalizeManualDecision(value['manualDecision']),
    decisionMode: value['decisionMode'] === 'auto' || value['decisionMode'] === 'manual' || value['decisionMode'] === 'favorite'
      ? value['decisionMode']
      : null,
    allowedStates: normalizeAllowedStates(value['allowedStates']),
    eventType: normalizeText(value['eventType']),
    imageUrl,
    vehicleUrl: identity.vehicleUrl,
    message: normalizeText(value['message']),
    observedAt: toDate(value['observedAt']) ?? new Date(),
  }
}

// O link vindo da página nunca substitui a identidade leilão + lote: a URL canônica
// é a mesma do scraper, e um link divergente não pode gravar outro veículo.
function normalizeFreitasIdentity<T extends { auctionId: string | null; code: string | null; vehicleUrl: string | null }>(identity: T, lot: unknown): T {
  const auctionId = normalizeFreitasAuctionId(identity.auctionId)
  return { ...identity, auctionId, code: null, vehicleUrl: freitasLotUrl(auctionId, lot) }
}

function buildVehicleUpdate(vehicle: NormalizedVehicle): Partial<NormalizedVehicle> {
  const update: Partial<NormalizedVehicle> = {
    brand: vehicle.brand,
    model: vehicle.model,
    year: vehicle.year,
    color: vehicle.color,
    km: vehicle.km,
    fuel: vehicle.fuel,
    title: vehicle.title,
    description: vehicle.description,
    version: vehicle.version,
    category: vehicle.category,
    price: vehicle.price,
    priceRaw: vehicle.priceRaw,
    url: vehicle.url,
    imageUrls: vehicle.imageUrls,
    auctionId: vehicle.auctionId,
    auctionSessionKey: vehicle.auctionSessionKey,
    auctionDate: vehicle.auctionDate,
    lot: vehicle.lot,
    chassisRaw: vehicle.chassisRaw,
    chassisNormalized: vehicle.chassisNormalized,
    damage: vehicle.damage,
    condition: vehicle.condition,
    yard: vehicle.yard,
    auctionStatus: vehicle.auctionStatus,
    auctionStatusRaw: vehicle.auctionStatusRaw,
    auctionStatusCheckedAt: vehicle.auctionStatusCheckedAt,
    saleStatus: vehicle.saleStatus,
    saleStatusRaw: vehicle.saleStatusRaw,
    saleStatusCheckedAt: vehicle.saleStatusCheckedAt,
    soldPrice: vehicle.soldPrice,
    soldPriceRaw: vehicle.soldPriceRaw,
    location: vehicle.location,
    city: vehicle.city,
    state: vehicle.state,
    collectedVia: vehicle.collectedVia,
  }

  if (vehicle.consignor != null) {
    update.consignor = vehicle.consignor
  }
  if (vehicle.auctionUrl != null) update.auctionUrl = vehicle.auctionUrl
  if (vehicle.auctionTimeKnown != null) update.auctionTimeKnown = vehicle.auctionTimeKnown

  if (vehicle.fipe != null) {
    update.fipe = vehicle.fipe
    update.fipeCheckedAt = vehicle.fipeCheckedAt
    update.fipeCode = vehicle.fipeCode
    update.fipeReferenceMonth = vehicle.fipeReferenceMonth
    update.fipeFuel = vehicle.fipeFuel
    update.fipeBrandMatched = vehicle.fipeBrandMatched
    update.fipeModelMatched = vehicle.fipeModelMatched
  }

  const presentUpdate = keepPresentVehicleFields(update)
  if (vehicle.saleStatus !== 'sold') {
    // Um lote que já teve um preço final gravado pode voltar como condicional
    // ou não vendido. O preço final antigo não pode continuar prevalecendo
    // sobre o lance atual na exibição do Picareta.
    presentUpdate.soldPrice = null
    presentUpdate.soldPriceRaw = null
  }
  return presentUpdate
}

function buildSyncVehicle(
  vehicle: NormalizedVehicle,
  existing: { imageUrls?: unknown; auctionUrl?: string | null } | null,
): NormalizedVehicle {
  const syncVehicle = { ...vehicle, auctionUrl: vehicle.auctionUrl ?? (vehicle.source === 'copart'
    ? copartAuctionRoomUrl(existing?.auctionUrl) : normalizeUrl(existing?.auctionUrl, vehicle.source as LiveAuctionSource)) }
  if (vehicle.imageUrls.length > 0 || !hasExistingImages(existing?.imageUrls)) return syncVehicle
  return {
    ...syncVehicle,
    imageUrls: existing!.imageUrls as string[],
  }
}

function preserveExistingImageUrls(
  existing: { imageUrls?: unknown } | null,
  update: Partial<NormalizedVehicle>,
): void {
  if (Array.isArray(update.imageUrls) && update.imageUrls.length > 0) return
  if (!hasExistingImages(existing?.imageUrls)) return
  update.imageUrls = existing!.imageUrls as string[]
}

function hasExistingImages(value: unknown): value is string[] {
  return Array.isArray(value) && value.some(item => typeof item === 'string' && item.trim().length > 0)
}

function preserveKnownFinalSale(
  existing: {
    price?: number | null
    priceRaw?: string | null
    saleStatus?: VehicleSaleStatus | null
    saleStatusRaw?: string | null
    saleStatusCheckedAt?: Date | null
    soldPrice?: number | null
    soldPriceRaw?: string | null
  } | null,
  incoming: LiveAuctionExtensionEvent,
  update: Partial<NormalizedVehicle>,
) {
  if (!existing || existing.saleStatus !== 'sold' || existing.soldPrice == null) return
  // Na Pestana a confirmação final não inclui o valor no texto; o lance vem do histórico observado.
  if (incoming.source === 'pestana' && incoming.saleStatus === 'sold' && (incoming.bid ?? 0) > 0
    && normalizeForMatch(incoming.message ?? '').replace(/[!.]+$/, '').trim() === 'ESTE LOTE FOI VENDIDO') return
  if (extractFinalSalePrice(incoming.message) != null) return
  if (incoming.saleStatus !== 'sold' && incoming.saleStatus !== 'unknown') return
  const existingResultLot = extractResultLot(existing.saleStatusRaw)
  const incomingLot = normalizeComparableLot(incoming.lot)
  if (existingResultLot && incomingLot && existingResultLot !== incomingLot) return

  update.price = existing.price ?? update.price
  update.priceRaw = existing.priceRaw ?? update.priceRaw
  update.saleStatus = existing.saleStatus
  update.saleStatusRaw = existing.saleStatusRaw ?? update.saleStatusRaw
  update.saleStatusCheckedAt = existing.saleStatusCheckedAt ?? update.saleStatusCheckedAt
  update.soldPrice = existing.soldPrice
  update.soldPriceRaw = existing.soldPriceRaw ?? update.soldPriceRaw
}

function extractResultLot(value: string | null | undefined): string | null {
  const match = value?.match(/\bLote\s+([A-Za-z0-9.-]+)/i)
  return normalizeComparableLot(match?.[1])
}

function normalizeComparableLot(value: string | null | undefined): string | null {
  const normalized = value?.trim().toUpperCase()
  if (!normalized) return null
  return /^\d+$/.test(normalized) ? normalized.replace(/^0+(?=\d)/, '') : normalized
}

function keepPresentVehicleFields(update: Partial<NormalizedVehicle>): Partial<NormalizedVehicle> {
  return Object.fromEntries(
    Object.entries(update).filter(([, value]) => {
      if (value === null || value === undefined) return false
      if (typeof value === 'string' && value.trim() === '') return false
      if (Array.isArray(value) && value.length === 0) return false
      return true
    }),
  ) as Partial<NormalizedVehicle>
}

function buildVehicleInsert(
  vehicle: NormalizedVehicle,
  update: Partial<NormalizedVehicle>,
): Partial<NormalizedVehicle> {
  const insert: Partial<NormalizedVehicle> = {
    source: vehicle.source,
    externalId: vehicle.externalId,
    scrapedAt: vehicle.scrapedAt,
    expiresAt: vehicle.expiresAt,
    status: vehicle.status,
    sentAt: vehicle.sentAt,
    sentTo: vehicle.sentTo,
    consignor: vehicle.consignor,
    fipe: vehicle.fipe,
    fipeCheckedAt: vehicle.fipeCheckedAt,
    fipeCode: vehicle.fipeCode,
    fipeReferenceMonth: vehicle.fipeReferenceMonth,
    fipeFuel: vehicle.fipeFuel,
    fipeBrandMatched: vehicle.fipeBrandMatched,
    fipeModelMatched: vehicle.fipeModelMatched,
  }

  for (const key of Object.keys(update) as Array<keyof NormalizedVehicle>) {
    delete insert[key]
  }

  return insert
}

function getInputArray(body: unknown): unknown[] {
  if (Array.isArray(body)) return body
  if (isRecord(body) && Array.isArray(body['events'])) return body['events']
  if (isRecord(body)) return [body]
  return []
}

function getRawLogContext(value: unknown): Record<string, string | number | null> {
  if (!isRecord(value)) {
    return {
      source: null,
      auctionId: null,
      lot: null,
      code: null,
      brand: null,
      model: null,
      category: null,
      yearModel: null,
      damage: null,
      yard: null,
      consignor: null,
      saleStatus: null,
      manualDecision: null,
      bid: null,
      fipe: null,
    }
  }

  return {
    source: normalizeText(value['source']),
    auctionId: normalizeText(value['auctionId']),
    lot: normalizeText(value['lot']),
    code: normalizeLotCode(value['code']),
    brand: normalizeText(value['brand']),
    model: normalizeText(value['model']),
    category: normalizeText(value['category']),
    yearModel: normalizeText(value['yearModel']),
    damage: normalizeText(value['damage']),
    yard: normalizeText(value['yard']),
    consignor: normalizeText(value['consignor']),
    saleStatus: normalizeText(value['saleStatus']),
    manualDecision: normalizeText(value['manualDecision']),
    bid: toNumber(value['bid']) ?? toNumber(value['bidRaw']),
    fipe: toNumber(value['fipe']) ?? toNumber(value['fipeRaw']),
  }
}

function buildVehicleUrl(item: LiveAuctionExtensionEvent): string | null {
  if (item.vehicleUrl) return item.vehicleUrl
  if (item.source === 'pestana' || item.source === 'freitas') return null

  if (item.source === 'vipleiloes') {
    const slug = item.code && /[a-z]/i.test(item.code) ? item.code : null
    if (slug) return `https://www.vipleiloes.com.br/evento/anuncio/${encodeURIComponent(slug)}`

    const auctionId = item.auctionId?.trim()
    const lot = item.lot?.replace(/\D/g, '')
    if (auctionId && lot) return `https://www.vipleiloes.com.br/eventoonline/${encodeURIComponent(auctionId)}#lote-${lot}`
  }

  if (item.source === 'sodre') {
    const auctionId = item.auctionId?.replace(/\D/g, '')
    const code = item.code?.replace(/\D/g, '')
    if (auctionId && code) return `https://leilao.sodresantoro.com.br/leilao/${auctionId}/lote/${code}/`
  }

  const code = item.code?.replace(/\D/g, '')
  return code ? `https://www.copart.com.br/lot/${code}` : null
}

function buildTitle(item: LiveAuctionExtensionEvent, brand: string, model: string): string | null {
  const title = normalizeText(item.description)
    ?? [parseYear(item.yearModel), brand, model].filter(value => value != null).join(' ')

  return normalizeText(title)
}

function buildDescription(item: LiveAuctionExtensionEvent, fallbackTitle: string): string {
  return [
    item.description,
    item.version,
    item.category ? `Categoria: ${item.category}` : null,
    item.condition ? `Condicao: ${item.condition}` : null,
    item.auctionId && item.lot ? `Leilao/Lote: ${item.auctionId}/${item.lot}` : null,
  ].map(value => normalizeText(value)).filter((text): text is string => text != null).join(' | ') || fallbackTitle
}

function parseYear(value: string | null): number | null {
  if (!value) return null

  const years = value.match(/\b(19\d{2}|20\d{2})\b/g)
  if (!years || years.length === 0) return null

  const year = Number.parseInt(years[years.length - 1]!, 10)
  return Number.isFinite(year) ? year : null
}

function parseLocation(value: string | null, fallbackDescription: string | null = null): { city: string | null, state: string | null } {
  if (!value) {
    const fallbackState = extractBrazilState(fallbackDescription)
    return { city: null, state: fallbackState }
  }

  const cityStateMatch = value.match(/^(.*?)\s*-\s*([A-Z]{2})$/i)
  if (cityStateMatch) {
    return {
      city: normalizeText(cityStateMatch[1]) ?? value,
      state: cityStateMatch[2]?.toUpperCase() ?? null,
    }
  }

  const addressMatch = value.match(/,\s*([^,]+?)\s*,\s*([A-Z]{2})(?:\b|,)/i)
  if (addressMatch) {
    return {
      city: normalizeText(addressMatch[1]) ?? value,
      state: addressMatch[2]?.toUpperCase() ?? null,
    }
  }

  const normalized = normalizeForMatch(value)
  const labeledStateMatch = normalized.match(/^(?:LOCAL DO LOTE|LOCAL|ESTADO|UF)?\s*:?\s*([A-Z]{2})$/)
  if (labeledStateMatch?.[1] && BRAZIL_STATE_CODES.has(labeledStateMatch[1])) {
    return {
      city: null,
      state: labeledStateMatch[1],
    }
  }

  const state = extractBrazilState(value)
  if (state) {
    return {
      city: value,
      state,
    }
  }

  const inferredState = inferSodreStateFromLocation(value)
  if (inferredState) {
    return {
      city: value,
      state: inferredState,
    }
  }

  return {
    city: value,
    state: extractBrazilState(fallbackDescription),
  }
}

function extractBrazilState(value: string | null): string | null {
  if (!value) return null

  const normalized = normalizeForMatch(value)
  const slashStateMatch = normalized.match(/\/\s*([A-Z]{2})(?=$|[\s,.;:)\-])/)
  if (slashStateMatch?.[1] && BRAZIL_STATE_CODES.has(slashStateMatch[1])) return slashStateMatch[1]

  return null
}

function normalizeSaleStatus(status: unknown, message: unknown): VehicleSaleStatus {
  const sourceText = normalizeForMatch([status, message].map(value => typeof value === 'string' ? value : '').join(' '))

  if (sourceText.includes('CONDICIONAL')) return 'conditional'
  if (sourceText.includes('NAO VENDIDO') || sourceText.includes('NAO FOI VENDIDO')) return 'not_sold'
  if (sourceText.includes('VENDIDO') || sourceText.includes('ARREMATADO') || sourceText.includes('LANCE VENCEDOR')) return 'sold'
  if (status === 'conditional') return 'conditional'
  if (status === 'not_sold') return 'not_sold'
  if (status === 'sold') return 'sold'

  return 'unknown'
}

function extractFinalSalePrice(value: unknown): { value: number, raw: string } | null {
  const message = normalizeText(value)
  if (!message) return null

  const match = message.match(/\b(?:venda\s+condicional\s+para\s+o\s+lote\s+[A-Za-z0-9.-]+|lote\s+[A-Za-z0-9.-]+\s+(?:vendido|arrematado))\s+por\s+(R\$\s*[\d.]+(?:,\d{2})?)/i)
  if (!match?.[1]) return null

  const parsed = toNumber(match[1])
  return parsed == null ? null : { value: parsed, raw: match[1] }
}

function normalizeManualDecision(value: unknown): 'auto' | 'save' | 'skip' {
  if (value === 'save' || value === 'skip') return value
  return 'auto'
}

function normalizeSource(value: unknown): LiveAuctionSource {
  const text = normalizeForMatch(typeof value === 'string' ? value : '')

  if (text === 'VIPLEILOES' || text === 'VIP LEILOES' || text === 'VIP-LEILOES') return 'vipleiloes'
  if (text === 'SODRE' || text === 'SODRE SANTORO' || text === 'SODRESANTORO') return 'sodre'
  if (text === 'PESTANA' || text === 'PESTANA LEILOES') return 'pestana'
  if (text === 'FREITAS' || text === 'FREITAS LEILOEIRO' || text === 'FREITAS LEILOES') return 'freitas'
  return 'copart'
}

function getCategoryBlockReason(item: LiveAuctionExtensionEvent): string | null {
  if (item.source !== 'copart' && item.source !== 'pestana') return null
  if (!item.category) return 'categoria_ausente'
  if (item.source === 'pestana' && PESTANA_PICKUP_CATEGORIES.has(normalizeCategory(item.category))) return null
  if (!isAllowedCopartCategory(item.category)) return 'categoria_descartada'

  return null
}

function getStateBlockReason(state: string | null, allowedStates: string[] | null = null): string | null {
  if (!state) return 'estado_ausente'

  const stateCode = normalizeForMatch(state)
  // A extensão é a origem da configuração dos estados permitidos. Clientes
  // antigos que ainda não enviam a lista não devem cair em um limite fixo.
  const configuredStates = allowedStates && allowedStates.length > 0
    ? new Set(allowedStates)
    : BRAZIL_STATE_CODES
  if (!configuredStates.has(stateCode)) return `estado_ignorado_${stateCode.toLowerCase()}`

  return null
}

function normalizeAllowedStates(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  return [...new Set(value
    .filter(item => typeof item === 'string')
    .map(item => normalizeForMatch(item))
    .filter(item => BRAZIL_STATE_CODES.has(item)))]
}

function getStoredLocation(
  item: LiveAuctionExtensionEvent,
  location: { city: string | null, state: string | null },
): { yard: string | null, location: string | null, city: string | null, state: string | null } {
  // VIP e Sodre expoem so um endereco completo no texto ao vivo — guarda so a UF, descarta a rua.
  if (item.source === 'vipleiloes' || item.source === 'sodre') {
    return {
      yard: location.state,
      location: location.state,
      city: null,
      state: location.state,
    }
  }

  return {
    yard: item.yard,
    location: item.yard,
    city: location.city,
    state: location.state,
  }
}

function getNormalizedDamage(item: LiveAuctionExtensionEvent): string | null {
  return normalizeDamage(item.damage ?? (item.source === 'vipleiloes' ? 'Sem monta' : null))
}

function isAllowedCopartCategory(category: string): boolean {
  return ALLOWED_COPART_CATEGORIES.has(normalizeCategory(category))
}

function normalizeCategory(category: string): string {
  return normalizeForMatch(category).replace(/[^A-Z0-9]+/g, ' ').trim()
}

function positiveNumber(value: number | null): number | null {
  return value != null && value >= 0 ? value : null
}

function normalizeUrl(value: unknown, source: LiveAuctionSource = 'copart'): string | null {
  const text = normalizeText(value)
  if (!text) return null

  try {
    const baseUrl = source === 'vipleiloes'
      ? 'https://www.vipleiloes.com.br'
      : source === 'sodre'
        ? 'https://leilao.sodresantoro.com.br'
        : source === 'pestana' ? 'https://www.pestanaleiloes.com.br'
          : source === 'freitas' ? 'https://www.freitasleiloeiro.com.br'
            : 'https://www.copart.com.br'
    const url = new URL(text, baseUrl)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  }
  catch {
    return null
  }
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : null
  if (typeof value !== 'string') return null

  const match = value.match(/(\d{1,3}(?:\.\d{3})*(?:,\d{2})?|\d+(?:,\d{2})?)/)
  if (!match) return null

  const parsed = Number.parseFloat(match[1]!.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(parsed) ? Math.round(parsed) : null
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value
  if (typeof value !== 'string') return null

  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

// Placeholders como `0` ou `000` não identificam lote; aceitá-los juntava
// veículos diferentes na mesma URL/código.
function normalizeLotCode(value: unknown): string | null {
  const text = normalizeText(value)
  return text && !/^0+$/.test(text) ? text : null
}

function normalizeText(value: unknown): string | null {
  if (typeof value !== 'string') return null

  const text = value.replace(/\s+/g, ' ').trim()
  return text || null
}

function normalizeChassis(value: unknown): string | null {
  const normalized = normalizeText(value)?.toUpperCase().replace(/[^A-Z0-9]/g, '') ?? ''
  return normalized || null
}

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}
