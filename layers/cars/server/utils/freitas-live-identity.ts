// A sala da Freitas não publica ID global: leilão + número do lote identificam o bem.
// A URL canônica é idêntica à gravada pelo scraper (`sources/freitas.ts`), o que permite
// reaproveitar FIPE, pátio e foto do veículo já raspado.
export const FREITAS_LOT_DETAILS_URL = 'https://www.freitasleiloeiro.com.br/Leiloes/LoteDetalhes'

export function normalizeFreitasLotNumber(value: unknown): string | null {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
  return /^\d{1,6}$/.test(text) && Number(text) > 0 ? String(Number(text)) : null
}

export function normalizeFreitasAuctionId(value: unknown): string | null {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
  return /^\d{1,10}$/.test(text) && Number(text) > 0 ? String(Number(text)) : null
}

export function freitasLotUrl(auctionId: unknown, lot: unknown): string | null {
  const auction = normalizeFreitasAuctionId(auctionId), number = normalizeFreitasLotNumber(lot)
  return auction && number ? `${FREITAS_LOT_DETAILS_URL}?leilaoId=${auction}&loteNumero=${number}` : null
}
