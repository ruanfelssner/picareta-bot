import { hasAuctionTime } from '../../shared/utils/auction-schedule.js'
import { collectCopartRoomLinks, copartAuctionRoomUrl, findCopartRoomLink } from '../../shared/utils/copart-auction-room.js'
import { chromium, type BrowserContext, type Page, type Response } from "playwright";
import type { AuctionVehicle } from "../formatters/auction-card.js";
import type { AuctionFilters } from "../integrations/mongo.js";
import { buildPlaywrightLaunchOptions } from "../playwright-launch.js";
import { sanitizeCityList, sanitizeStateList } from "../location-filter.js";

const SALES_LIST_URL = "https://www.copart.com.br/salesListResult/";
const CALENDAR_URL = "https://www.copart.com.br/auctionCalendar/";
const SEARCH_API_URL = "https://www.copart.com.br/public/lots/search";
const FALLBACK_LOCATIONS = ["Curitiba - PR", "Canoas - RS"];
const DEFAULT_PROFILE_PATH = "./data/facebook-profile";
const COPART_PAGE_SIZE = 100;
export const DEFAULT_COPART_CATEGORIES = [
  'categoria:"Automóveis"',
  'categoria:"SUV Grandes"',
  'categoria:"SUV Pequenos"',
  'categoria:"Picapes Grandes"',
  'categoria:"Picapes Pequenas"'
];
const SALE_TARGET_SELECTOR = [
  "a[href*='saleListResult/auctionId/']",
  "a[data-url*='saleListResult/auctionId/']",
  "a[href*='saleListResult/inventory/']",
  "a[data-url*='saleListResult/inventory/']",
  "a[href*='saleListResult/']",
  "a[data-url*='saleListResult/']"
].join(", ");

const LOT_NUMBER_KEYS = ["lotNumberStr", "lotNumber", "lot_number", "lotNum", "lotId", "lot_id", "ln", "numeroLote", "lote"];
const MAKE_KEYS = ["make", "mkn", "marca", "brand", "fabricante", "makeName", "make_name", "makeDesc", "lotMakeDesc"];
const MODEL_KEYS = ["model", "lm", "modelo", "modelName", "model_name", "modelDesc", "lotModelDesc", "modelGroup", "modelDetail"];
const YEAR_KEYS = ["year", "yr", "yn", "ano", "modelYear", "lot_year", "fy"];
const PRICE_KEYS = [
  "currentHighBid", "current_high_bid", "currentBid", "bp", "bid", "highBid", "lance", "lanceAtual", "high_bid",
  "ahb", "actualBid", "current_offer"
];
const FIPE_KEYS = ["fipeValue", "fipe_value", "valorFipe", "fipe", "la", "estimatedRetailValue", "estRetailValue"];
const DAMAGE_KEYS = ["damageDescription", "damage_description", "dd", "damage", "classificacaodano", "avaria", "sinistro", "primaryDamage", "lossType"];
const CONDITION_KEYS = ["condition", "vehicleCondition", "conditionDescription", "condicao", "condição", "primaryCondition", "lossDescription"];
const KM_KEYS = ["odometer", "km", "odometro", "od", "quilometragem", "mileage"];
const COLOR_KEYS = ["color", "cor", "colour", "exteriorColor"];
const YARD_KEYS = ["yardName", "yn", "saleName", "syn", "patioveiculo", "patioleilao"];
const CONSIGNOR_KEYS = ["consignor", "consignorName", "sellerName", "comitente", "comitenteName", "seller"];
const THUMB_KEYS = [
  "thumbnailImage", "thumbnail_image", "thmb", "img", "image", "foto", "imageUrl",
  "thumbnail", "imageThumbnail", "image_url", "thumb", "tims", "heroImageUrl"
];
const DATE_KEYS = ["auction_date_utc", "saleDate", "auction_date", "data", "auctionDate", "sale_date"];

type CopartLot = Record<string, unknown>;
export type CopartSaleTarget = {
  location: string;
  url: string;
  miscFilter: string;
  label: string;
  auctionUrl?: string | null;
};
type CopartApiResult = {
  returnCode?: number;
  returnCodeDesc?: string;
  data?: {
    results?: {
      totalElements?: number;
      content?: Array<Record<string, unknown>>;
    };
  };
};

function normalizeToken(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .toUpperCase();
}

function normalizeDamageText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function isLargeDamageCopart(input: string): boolean {
  const normalized = normalizeDamageText(input);
  if (!normalized) return false;
  return (
    normalized.includes("grande monta") ||
    normalized.includes("sucata") ||
    normalized.includes("perda total") ||
    normalized.includes("irrecuperavel") ||
    normalized.includes("recuperacao impossivel")
  );
}

function uniqueNumbers(values: number[]): number[] {
  return [...new Set(values)];
}

function buildSearchCriteria(miscFilter: string): string {
  const searchFilter: Record<string, string[]> = {
    MISC: [miscFilter]
  };

  if (DEFAULT_COPART_CATEGORIES.length > 0) {
    searchFilter.categoria = DEFAULT_COPART_CATEGORIES;
  }

  const criteria = JSON.stringify({
    query: ["*"],
    filter: searchFilter,
    sort: ["auction_date_utc asc", "brazil_default_sort asc"],
    watchListOnly: false,
    searchName: "",
    freeFormSearch: false
  });

  return criteria;
}

function withSearchCriteria(baseUrl: string, searchCriteria: string): string {
  const url = new URL(baseUrl, "https://www.copart.com.br");
  url.searchParams.set("searchCriteria", searchCriteria);
  if (!url.searchParams.has("liveAuction")) url.searchParams.set("liveAuction", "false");
  if (!url.searchParams.has("from")) url.searchParams.set("from", "");
  return url.toString();
}

function buildSearchUrl(miscFilter: string, location: string): string {
  const yardMatch = miscFilter.match(/^physical_yard_number:(\d{1,5})$/i);
  const auctionMatch = miscFilter.match(/^auction_id:(\d{3,7})$/i);
  const basePath = yardMatch
    ? `https://www.copart.com.br/saleListResult/inventory/${yardMatch[1]}`
    : `https://www.copart.com.br/saleListResult/auctionId/${auctionMatch?.[1] ?? "0"}`;

  const url = new URL(basePath);
  url.searchParams.set("location", location);
  url.searchParams.set("liveAuction", "false");
  url.searchParams.set("from", "");
  return withSearchCriteria(url.toString(), buildSearchCriteria(miscFilter));
}

export function buildCopartSearchPostBody(
  miscFilter: string,
  categoryFilters: string[],
  opts?: { page?: number; size?: number; draw?: number }
): URLSearchParams {
  const page = opts?.page ?? 0;
  const size = opts?.size ?? COPART_PAGE_SIZE;
  const draw = opts?.draw ?? 1;
  const params = new URLSearchParams();
  const columnsCount = 17;

  params.set("draw", String(draw));
  for (let i = 0; i < columnsCount; i += 1) {
    params.set(`columns[${i}][data]`, String(i));
    params.set(`columns[${i}][name]`, "");
    params.set(`columns[${i}][searchable]`, "true");
    params.set(`columns[${i}][orderable]`, i >= 2 && i <= 13 ? "true" : "false");
    params.set(`columns[${i}][search][value]`, "");
    params.set(`columns[${i}][search][regex]`, "false");
  }

  params.set("order[0][column]", "1");
  params.set("order[0][dir]", "asc");
  params.set("start", String(page * size));
  params.set("length", String(size));
  params.set("search[value]", "");
  params.set("search[regex]", "false");
  params.set("sort", "auction_date_utc asc,brazil_default_sort asc");
  params.set("defaultSort", "true");
  params.set("filter[MISC]", miscFilter);
  if (categoryFilters.length > 0) {
    params.set("filter[categoria]", categoryFilters.join(","));
    params.set("includeTagByField[categoria]", "{!tag=categoria}");
  }
  params.set("query", "*");
  params.set("watchListOnly", "false");
  params.set("freeFormSearch", "false");
  params.set("page", String(page));
  params.set("size", String(size));
  return params;
}

function getLocations(filters: AuctionFilters): string[] {
  const states = sanitizeStateList(filters.states ?? []);
  const cities = sanitizeCityList(filters.cities ?? []);
  const fromFilters = (filters.locations ?? [])
    .map((loc) => loc.trim())
    .filter((loc) => loc.length > 0);
  const normalizedDefaults = new Set(FALLBACK_LOCATIONS.map((loc) => normalizeToken(loc)));
  const normalizedFromFilters = fromFilters.map((loc) => normalizeToken(loc)).filter(Boolean);
  const isOnlyLegacyDefaultLocations =
    normalizedFromFilters.length === normalizedDefaults.size &&
    normalizedFromFilters.every((loc) => normalizedDefaults.has(loc));

  if (fromFilters.length > 0) {
    // Compatibilidade: se só existe o legado Curitiba/Canoas e não há UF/cidade explícita,
    // tratamos como "sem filtro" para abrir regiões automaticamente.
    if (isOnlyLegacyDefaultLocations && states.length === 0 && cities.length === 0) {
      return [];
    }
    return [...new Set(fromFilters)];
  }

  const fromGeo = new Set<string>();

  if (states.length > 0 && cities.length > 0) {
    for (const city of cities) {
      for (const state of states) {
        fromGeo.add(`${city} - ${state}`);
      }
    }
  } else if (cities.length > 0) {
    for (const city of cities) {
      fromGeo.add(city);
    }
  } else if (states.length > 0) {
    for (const state of states) {
      fromGeo.add(state);
    }
  }

  if (fromGeo.size > 0) {
    return Array.from(fromGeo);
  }

  // Sem local/UF/cidade definido => abre calendário geral.
  return [];
}

function str(v: unknown): string {
  return typeof v === "string" ? v : v != null ? String(v) : "";
}

function num(v: unknown): number | null {
  if (typeof v === "number" && !isNaN(v)) return v;
  if (typeof v === "string") {
    const cleaned = v
      .replace(/[^\d.,-]/g, "")
      .replace(/\.(?=\d{3}(\D|$))/g, "")
      .replace(",", ".");
    const n = parseFloat(cleaned);
    return isNaN(n) ? null : n;
  }
  return null;
}

function int(v: unknown): number | null {
  const n = num(v);
  if (n === null) return null;
  const rounded = Math.round(n);
  return Number.isFinite(rounded) ? rounded : null;
}

function pick(lot: CopartLot, ...keys: string[]): string {
  for (const k of keys) if (lot[k] != null && lot[k] !== "") return str(lot[k]);
  return "";
}

function pickN(lot: CopartLot, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = num(lot[k]);
    if (v !== null) return v;
  }
  return null;
}

function pickYearFromTitle(title: string): number | null {
  const m = title.match(/\b(19|20)\d{2}\b/);
  return m ? parseInt(m[0], 10) : null;
}

function parseMakeModelFromTitle(title: string): { make: string; model: string } {
  const cleaned = title.trim().replace(/\s+/g, " ");
  const yearMatch = cleaned.match(/\b(19|20)\d{2}\b/);
  const afterYear = yearMatch ? cleaned.slice((yearMatch.index ?? 0) + yearMatch[0].length).trim() : cleaned;
  const parts = afterYear.split(" ").filter(Boolean);
  const make = parts[0] ?? "";
  const model = parts.slice(1).join(" ");
  return { make, model };
}

function parseAuctionDate(raw: unknown): Date | null {
  if (raw == null || raw === "") return null;

  if (typeof raw === "number" && Number.isFinite(raw)) {
    const millis = raw > 1e12 ? raw : raw > 1e10 ? raw : raw * 1000;
    const d = new Date(millis);
    return isNaN(d.getTime()) ? null : d;
  }

  const value = String(raw).trim();
  if (!value) return null;

  if (/^\d+$/.test(value)) {
    const asNum = Number(value);
    if (Number.isFinite(asNum)) {
      const millis = asNum > 1e12 ? asNum : asNum * 1000;
      const d = new Date(millis);
      if (!isNaN(d.getTime())) return d;
    }
  }

  const direct = new Date(value);
  if (!isNaN(direct.getTime())) return direct;

  const br = value.match(/^(\d{2})[./-](\d{2})[./-](\d{2,4})/);
  if (!br) return null;
  const year = br[3].length === 2 ? 2000 + parseInt(br[3], 10) : parseInt(br[3], 10);
  const date = new Date(year, parseInt(br[2], 10) - 1, parseInt(br[1], 10));
  return isNaN(date.getTime()) ? null : date;
}

function absoluteCopartUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("./")) return `https://www.copart.com.br/${trimmed.slice(2)}`;
  if (trimmed.startsWith("/")) return `https://www.copart.com.br${trimmed}`;
  if (/^sales?ListResult\//i.test(trimmed)) return `https://www.copart.com.br/${trimmed}`;
  return "";
}

function normalizeCopartImageUrl(url: string): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    const imageType = parsed.searchParams.get("imageType");
    if (imageType?.toLowerCase() === "thumbnail") {
      parsed.searchParams.delete("imageType");
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

function hasUsableImage(lot: CopartLot): boolean {
  const raw = pick(lot, ...THUMB_KEYS);
  if (!raw) return false;
  return absoluteCopartUrl(raw) !== "";
}

function looksLikeLotRecord(lot: CopartLot): boolean {
  const lotNum = pick(lot, ...LOT_NUMBER_KEYS);
  const make = pick(lot, ...MAKE_KEYS);
  const model = pick(lot, ...MODEL_KEYS);
  const year = pickN(lot, ...YEAR_KEYS);
  const bid = pickN(lot, ...PRICE_KEYS, ...FIPE_KEYS);
  const damage = pick(lot, ...DAMAGE_KEYS);
  const image = pick(lot, ...THUMB_KEYS);

  let score = 0;
  if (lotNum.length >= 5) score += 2;
  if (make && model) score += 2;
  else if (make || model) score += 1;
  if (year !== null) score += 1;
  if (bid !== null) score += 1;
  if (damage) score += 1;
  if (image) score += 1;

  return score >= 4;
}

function collectLotRecords(obj: unknown, collector: CopartLot[], depth = 0): void {
  if (depth > 10 || !obj || typeof obj !== "object") return;

  if (Array.isArray(obj)) {
    for (const item of obj) collectLotRecords(item, collector, depth + 1);
    return;
  }

  const rec = obj as CopartLot;
  if (looksLikeLotRecord(rec)) {
    collector.push(rec);
  }
  for (const value of Object.values(rec)) {
    collectLotRecords(value, collector, depth + 1);
  }
}

function dedupeLotRecords(lots: CopartLot[]): CopartLot[] {
  const keyToIndex = new Map<string, number>();
  const unique: CopartLot[] = [];

  for (const lot of lots) {
    const lotNumber = pick(lot, ...LOT_NUMBER_KEYS).replace(/\D/g, "");
    const make = normalizeToken(pick(lot, ...MAKE_KEYS));
    const model = normalizeToken(pick(lot, ...MODEL_KEYS));
    const year = String(int(pickN(lot, ...YEAR_KEYS)) ?? "");
    const key = `${lotNumber}|${make}|${model}|${year}`;
    if (!lotNumber && !make && !model) continue;

    const existingIndex = keyToIndex.get(key);
    if (existingIndex != null) {
      const current = unique[existingIndex];
      const currentHasImage = hasUsableImage(current);
      const newHasImage = hasUsableImage(lot);

      // Mantém versão com imagem e preenche campos faltantes.
      if (!currentHasImage && newHasImage) {
        unique[existingIndex] = { ...current, ...lot };
      } else if (!currentHasImage && !newHasImage) {
        unique[existingIndex] = { ...lot, ...current };
      }
      continue;
    }

    keyToIndex.set(key, unique.length);
    unique.push(lot);
  }

  return unique;
}

function extractLotsFromPayloads(payloads: unknown[]): CopartLot[] {
  const found: CopartLot[] = [];
  for (const payload of payloads) {
    collectLotRecords(payload, found, 0);
  }
  return dedupeLotRecords(found);
}

async function extractEmbeddedJsonPayloads(page: Page): Promise<unknown[]> {
  const raw = await page.$$eval("script[type='application/json']", (scripts) =>
    scripts.map((s) => s.textContent ?? "").filter(Boolean)
  ).catch(() => []);

  const parsed: unknown[] = [];
  for (const text of raw) {
    try {
      parsed.push(JSON.parse(text));
    } catch {
      // ignore parse failures from non-json scripts
    }
  }
  return parsed;
}

async function detectCopartProtection(page: Page): Promise<string | null> {
  const html = await page.content().catch(() => "");
  const bodyTextRaw = await page.textContent("body").catch(() => "");
  const bodyText = bodyTextRaw ?? "";
  const marker = `${html}\n${bodyText}`.toLowerCase();
  const isIncapsulaHint = marker.includes("_incapsula_resource");
  const isCaptchaHint = marker.includes("captcha");
  const isAccessDeniedHint = marker.includes("access denied")
    || marker.includes("request unsuccessful")
    || marker.includes("forbidden");
  const hasCalendarContentHint = marker.includes("calendário de leilões")
    || marker.includes("lista de vendas")
    || marker.includes("resultados de busca")
    || marker.includes("mostrar")
    || marker.includes("dar lance");
  const saleLinkCount = await page
    .locator(SALE_TARGET_SELECTOR)
    .count()
    .catch(() => 0);
  const hasSaleLinks = saleLinkCount > 0;
  const tinyPage = bodyText.trim().length < 120;

  if (isIncapsulaHint && !hasSaleLinks && !hasCalendarContentHint && tinyPage) return "incapsula";
  if (isCaptchaHint && !hasSaleLinks && !hasCalendarContentHint) return "captcha";
  if (isAccessDeniedHint && !hasSaleLinks && !hasCalendarContentHint) return "access denied";

  return null;
}

async function detectCopartProtectionWithRetry(
  page: Page,
  log: (msg: string) => void,
  contextLabel: string
): Promise<string | null> {
  let reason = await detectCopartProtection(page);
  if (!reason) return null;
  if (reason !== "incapsula") return reason;

  log(`[copart] ${contextLabel}: provável desafio Incapsula, aguardando validação automática...`);
  await page.waitForTimeout(4_000);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(1_500);

  reason = await detectCopartProtection(page);
  return reason;
}

export function parseCopartSaleTarget(
  raw: string,
  anchorText: string,
  locations: string[]
): CopartSaleTarget | null {
  const desired = locations.map((loc) => normalizeToken(loc)).filter(Boolean);
  const abs = absoluteCopartUrl(raw);
  if (!abs) return null;

  let parsed: URL;
  try {
    parsed = new URL(abs);
  } catch {
    return null;
  }

  const inventoryPathMatch = parsed.pathname.match(/inventory\/(\d{1,5})/i);
  const yardQueryMatch = parsed.searchParams.get("yardNum")?.match(/^\d{1,5}$/);
  const auctionPathMatch = parsed.pathname.match(/auctionId\/(\d{3,7})/i);
  const salePathMatch = parsed.pathname.match(/\/saleListResult\/(\d{3,7})(?:\/|$)/i);
  const auctionQueryMatch = parsed.searchParams.get("auctionId")?.match(/^\d{3,7}$/i);

  const queryLocation = (parsed.searchParams.get("location") ?? "")
    .replace(/\+/g, " ")
    .trim();
  const labelLocation = anchorText.replace(/\s+/g, " ").trim();
  const location = queryLocation || labelLocation || locations[0] || FALLBACK_LOCATIONS[0] || "Curitiba - PR";
  const locationNorm = normalizeToken(location);

  if (desired.length > 0 && !desired.some((loc) => locationNorm.includes(loc) || loc.includes(locationNorm))) {
    return null;
  }

  const yardNumber = inventoryPathMatch?.[1] ?? yardQueryMatch?.[0] ?? "";
  const auctionId = auctionPathMatch?.[1] ?? auctionQueryMatch?.[0] ?? salePathMatch?.[1] ?? "";
  let miscFilter = "";
  let label = "";

  if (auctionId) {
    miscFilter = `auction_id:${auctionId}`;
    label = `auction ${auctionId}`;
  } else if (yardNumber) {
    miscFilter = `physical_yard_number:${yardNumber}`;
    label = `inventory ${yardNumber}`;
  } else {
    return null;
  }

  return { location, url: parsed.toString(), miscFilter, label };
}

async function extractSaleTargetsFromPage(
  page: Page,
  locations: string[]
): Promise<CopartSaleTarget[]> {
  const anchors = await page.$$eval(
    SALE_TARGET_SELECTOR,
    (els) => els.map((el) => ({
      href: el.getAttribute("href") ?? "",
      dataUrl: el.getAttribute("data-url") ?? "",
      text: (el.textContent ?? "").trim()
    }))
  ).catch(() => []);

  const targets: CopartSaleTarget[] = [];
  const seen = new Set<string>();
  const roomLinks = await collectCopartRoomLinks(page);

  for (const anchor of anchors) {
    const target = parseCopartSaleTarget(anchor.href || anchor.dataUrl, anchor.text, locations);
    if (!target) continue;

    const key = `${target.miscFilter}|${normalizeToken(target.location)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    target.auctionUrl = findCopartRoomLink(roomLinks, target.url, target.miscFilter.match(/^auction_id:(\d+)$/)?.[1]);
    targets.push(target);
  }

  return targets;
}

async function fetchLotsFromCopartApi(
  page: Page,
  miscFilter: string,
  log: (msg: string) => void
): Promise<CopartLot[]> {
  const callApiPage = async (pageNumber: number, draw: number) => {
    const body = buildCopartSearchPostBody(
      miscFilter,
      DEFAULT_COPART_CATEGORIES,
      { page: pageNumber, size: COPART_PAGE_SIZE, draw }
    );
    return page.evaluate(
      async ({ url, payload }) => {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            Accept: "application/json, text/javascript, */*; q=0.01",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "X-Requested-With": "XMLHttpRequest"
          },
          body: payload
        });
        const text = await res.text();
        let json: CopartApiResult | null = null;
        try {
          json = JSON.parse(text) as CopartApiResult;
        } catch {
          // ignore
        }
        return {
          ok: res.ok,
          status: res.status,
          json,
          preview: text.slice(0, 220)
        };
      },
      { url: SEARCH_API_URL, payload: body.toString() }
    );
  };

  const firstResponse = await callApiPage(0, 1);

  if (!firstResponse.ok || !firstResponse.json) {
    log(`[copart] API /public/lots/search falhou (HTTP ${firstResponse.status}).`);
    if (firstResponse.preview) log(`[copart] API preview: ${firstResponse.preview}`);
    throw new Error(`Copart API /public/lots/search HTTP ${firstResponse.status}`);
  }

  const totalElements = firstResponse.json.data?.results?.totalElements ?? 0;
  const firstContent = firstResponse.json.data?.results?.content ?? [];
  const allContent: Array<Record<string, unknown>> = [...firstContent];
  const pageCount = Math.ceil(totalElements / COPART_PAGE_SIZE);
  if (pageCount > 1) {
    log(
      `[copart] API totalElements=${totalElements}; ` +
      `coletando ${pageCount} páginas de até ${COPART_PAGE_SIZE}.`
    );
  }

  for (let pageNumber = 1; pageNumber < pageCount; pageNumber += 1) {
    const response = await callApiPage(pageNumber, pageNumber + 1);
    if (!response.ok || !response.json) {
      log(`[copart] API página ${pageNumber + 1}/${pageCount} falhou (HTTP ${response.status}).`);
      if (response.preview) log(`[copart] API preview: ${response.preview}`);
      throw new Error(`Copart API página ${pageNumber + 1}/${pageCount} HTTP ${response.status}`);
    }
    allContent.push(...(response.json.data?.results?.content ?? []));
  }

  const mapped: CopartLot[] = allContent.map((item) => ({
    ...item,
    lotNumberStr: item.lotNumberStr ?? item.ln,
    lotNumber: item.lotNumberStr ?? item.ln,
    mkn: item.mkn,
    make: item.mkn,
    lm: item.lm,
    model: item.lm,
    year: item.lcy ?? item.manufactureYear,
    currentHighBid: item.hb ?? item.ahb ?? null,
    actualBid: item.ahb ?? null,
    fipeValue: item.la,
    damageDescription: item.dd ?? item.lossType,
    thumbnailImage: item.tims,
    auction_date_utc: item.ad,
    description: item.ld,
    yardName: item.yn,
    saleName: item.syn,
    drivabilityRating: item.drivabilityRating,
    vehicleType: item.vehicleType,
    damageClassification: item.damageClassification
  }));

  log(`[copart] API /public/lots/search retornou ${mapped.length}/${totalElements} lote(s).`);
  return mapped;
}

async function setCopartPageSizePreference(context: BrowserContext, log: (msg: string) => void): Promise<void> {
  try {
    await context.addCookies([
      {
        name: "g2app.searchResultsPageLength",
        value: String(COPART_PAGE_SIZE),
        domain: ".copart.com.br",
        path: "/",
        secure: true,
        httpOnly: false,
        sameSite: "Lax"
      }
    ]);
    log(`[copart] Preferência de paginação configurada: ${COPART_PAGE_SIZE}/página.`);
  } catch (error) {
    log(`[copart] Aviso: não foi possível configurar paginação (${error instanceof Error ? error.message : String(error)}).`);
  }
}


function pushAuctionId(ids: number[], value: unknown): void {
  const parsed = int(value);
  if (parsed === null || parsed < 1000) return;
  if (!ids.includes(parsed)) ids.push(parsed);
}

// Procura auctionIds dentro de objetos JSON que contenham uma das localidades alvo
function findAuctionIdsForLocations(obj: unknown, locations: string[], depth = 0): number[] {
  if (depth > 8 || !obj || typeof obj !== "object") return [];
  const ids: number[] = [];
  const locationNeedles = locations.map((loc) => normalizeToken(loc)).filter(Boolean);

  if (Array.isArray(obj)) {
    for (const item of obj) ids.push(...findAuctionIdsForLocations(item, locations, depth + 1));
    return ids;
  }

  const rec = obj as Record<string, unknown>;
  const serialized = normalizeToken(JSON.stringify(obj));
  const hasLocation = locationNeedles.length === 0
    ? true
    : locationNeedles.some((needle) => serialized.includes(needle));

  // Se este objeto contém uma das localidades, coleta auction IDs dele
  if (hasLocation) {
    for (const [k, v] of Object.entries(rec)) {
      const key = k.toLowerCase();
      if (key === "auctionid" || key === "auction_id" || key === "id") {
        pushAuctionId(ids, v);
      }
    }
  }

  // Recursão nos filhos
  for (const v of Object.values(rec)) {
    ids.push(...findAuctionIdsForLocations(v, locations, depth + 1));
  }
  return uniqueNumbers(ids);
}

export async function scrapeCopart(
  filters: AuctionFilters,
  options?: { headless?: boolean; log?: (msg: string) => void; profilePath?: string }
): Promise<AuctionVehicle[]> {
  const log = options?.log ?? console.log;
  const locations = getLocations(filters);
  const profilePath = options?.profilePath?.trim()
    || process.env.PROFILE_PATH?.trim()
    || DEFAULT_PROFILE_PATH;

  log("[copart] Iniciando...");
  log(`[copart] Perfil: ${profilePath}`);
  log(`[copart] Localidades alvo: ${locations.join(", ")}`);

  const headless = options?.headless ?? true;
  const context: BrowserContext = await chromium.launchPersistentContext(profilePath, {
    ...buildPlaywrightLaunchOptions(headless),
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    locale: "pt-BR"
  });
  const page = context.pages()[0] ?? await context.newPage();
  const results: AuctionVehicle[] = [];
  const seenVehicleKeys = new Set<string>();
  let largeDamageTotal = 0;
  let blockedTargetCount = 0;

  try {
    // ── Passo 1: lista de vendas (leilão atual + próximo) ─────────────────────
    await setCopartPageSizePreference(context, log);

    const calJson: unknown[] = [];
    const calendarHandler = async (r: Response) => {
      if ((r.headers()["content-type"] ?? "").includes("json")) {
        try { calJson.push(await r.json()); } catch { /* ignore */ }
      }
    };
    let saleTargets: CopartSaleTarget[] = [];
    let lastProtectionReason: string | null = null;

    for (const discovery of [
      { url: SALES_LIST_URL, label: "lista de vendas" },
      { url: CALENDAR_URL, label: "calendário" }
    ]) {
      page.on("response", calendarHandler);
      await page.goto(discovery.url, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
      await page.waitForTimeout(2_000);
      page.off("response", calendarHandler);

      const protectionReason = await detectCopartProtectionWithRetry(page, log, discovery.label);
      if (protectionReason) {
        lastProtectionReason = protectionReason;
        log(`[copart] ${discovery.label}: bloqueio detectado (${protectionReason}), tentando a próxima fonte de descoberta.`);
        continue;
      }

      saleTargets = await extractSaleTargetsFromPage(page, locations);
      if (saleTargets.length > 0) break;
      log(`[copart] ${discovery.label}: nenhum link de leilão encontrado; tentando fallback.`);
    }

    if (saleTargets.length === 0 && lastProtectionReason) {
      log(
        `[copart] Bloqueio detectado (${lastProtectionReason}). ` +
          "Abra a Copart com o perfil configurado e complete login/captcha; depois rode novamente."
      );
      throw new Error(`Copart bloqueada por ${lastProtectionReason} na descoberta de leilões`);
    }

    if (saleTargets.length > 0) {
      log(
        `[copart] Leilões atuais/próximos: ${saleTargets.length} alvo(s): ` +
        saleTargets.map((t) => `${t.label} (${t.location})`).join(" | ")
      );
    }

    const auctionIds: number[] = [];

    // A — links com auctionId no href
    const hrefs: string[] = await page.$$eval(
      "a[href]",
      (els) => els.map((e) => e.getAttribute("href") ?? "")
    ).catch(() => []);

    for (const href of hrefs) {
      for (const match of href.matchAll(/(?:auctionId\/|saleListResult\/)(\d{3,7})/gi)) {
        pushAuctionId(auctionIds, match[1]);
      }
      const q = href.match(/[?&]auctionId=(\d{3,7})/i);
      if (q) pushAuctionId(auctionIds, q[1]);
    }

    // B — dados embutidos no HTML (Next.js / Angular)
    if (auctionIds.length === 0) {
      const embedded: string | null = await page.evaluate(() => {
        const el = document.getElementById("__NEXT_DATA__")
          ?? document.querySelector("script[type='application/json']");
        return el?.textContent ?? null;
      }).catch(() => null);
      if (embedded) {
        try {
          const parsed = JSON.parse(embedded);
          auctionIds.push(...findAuctionIdsForLocations(parsed, locations));
        } catch { /* ignore */ }
      }
    }

    // C — respostas de API do calendário
    if (auctionIds.length === 0) {
      for (const json of calJson) {
        auctionIds.push(...findAuctionIdsForLocations(json, locations));
      }
    }

    // D — fallback: todos os IDs numéricos nas respostas (sem filtro de localidade)
    if (auctionIds.length === 0 && calJson.length > 0) {
      log("[copart] Fallback: coletando todos auction IDs das respostas...");
      const allSerialized = JSON.stringify(calJson);
      const matches = [...allSerialized.matchAll(/"(?:auctionId|auction_id)"\s*:\s*(\d{4,6})/g)];
      for (const m of matches) {
        pushAuctionId(auctionIds, m[1]);
      }
    }

    const uniqueAuctionIds = uniqueNumbers(auctionIds);
    if (saleTargets.length === 0) {
      log(`[copart] calJson recebidos: ${calJson.length} | IDs encontrados: ${uniqueAuctionIds.join(", ") || "nenhum"}`);
      const fallbackLocation = locations[0] ?? FALLBACK_LOCATIONS[0] ?? "Curitiba - PR";
      saleTargets = uniqueAuctionIds.map((auctionId) => ({
        location: fallbackLocation,
        url: buildSearchUrl(`auction_id:${auctionId}`, fallbackLocation),
        miscFilter: `auction_id:${auctionId}`,
        label: `auction ${auctionId}`
      }));
    }

    if (saleTargets.length === 0) {
      log("[copart] Nenhum leilão/target encontrado na lista de vendas ou no calendário.");
      return [];
    }

    // ── Passo 2: lotes de cada leilão ────────────────────────────────────────

    for (const target of saleTargets) {
      const targetLabel = `${target.label} (${target.location})`;
      let largeDamageByTarget = 0;
      const intercepted: unknown[] = [];
      const lotHandler = async (r: Response) => {
        if ((r.headers()["content-type"] ?? "").includes("json")) {
          try { intercepted.push(await r.json()); } catch { /* ignore */ }
        }
      };
      page.on("response", lotHandler);

      const searchUrl = buildSearchUrl(target.miscFilter, target.location);
      const sourceUrl = new URL(target.url);
      const normalizedSearchUrl = new URL(searchUrl);
      for (const param of ["saleDate", "yardNum", "auctioneer", "liveAuction"]) {
        const value = sourceUrl.searchParams.get(param);
        if (value) normalizedSearchUrl.searchParams.set(param, value);
      }
      log(`[copart] Acessando ${targetLabel}...`);
      await page.goto(normalizedSearchUrl.toString(), { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
      await page.waitForTimeout(3_000);
      page.off("response", lotHandler);

      const lotProtectionReason = await detectCopartProtectionWithRetry(page, log, targetLabel);
      if (lotProtectionReason) {
        log(`[copart] ${targetLabel}: bloqueio detectado (${lotProtectionReason}), pulando.`);
        blockedTargetCount += 1;
        continue;
      }

      const apiLots = await fetchLotsFromCopartApi(page, target.miscFilter, log);
      const embeddedPayloads = await extractEmbeddedJsonPayloads(page);
      const inferredLots = extractLotsFromPayloads([...intercepted, ...embeddedPayloads]);
      const lots = dedupeLotRecords([...apiLots, ...inferredLots]);

      log(
        `[copart] intercepted JSONs: ${intercepted.length} | ` +
        `embedded JSONs: ${embeddedPayloads.length} | ` +
        `API lots: ${apiLots.length} | lotes candidatos: ${lots.length}`
      );

      if (lots.length === 0) {
        continue;
      }

      // Loga campos do 1º lote para diagnóstico
      const sample = lots[0];
      log(`[copart] Campos do lote: ${Object.keys(sample).join(", ")}`);
      log(`[copart] Sample: ${JSON.stringify(sample).slice(0, 400)}`);

      for (const lot of lots) {
        const titleRaw = pick(lot, "title", "description", "lotTitle", "vehicleTitle", "lotDescription");
        const titleMakeModel = parseMakeModelFromTitle(titleRaw);

        const makeRaw = (
          pick(lot, ...MAKE_KEYS) ||
          titleMakeModel.make
        ).toUpperCase();

        const matchedBrand = makeRaw || null;

        const modelRaw = pick(lot, ...MODEL_KEYS) || titleMakeModel.model;
        const yearRaw = pickN(lot, ...YEAR_KEYS) ?? pickYearFromTitle(titleRaw);
        const year = yearRaw ? Math.round(yearRaw) : null;
        const rawBid = pickN(lot, ...PRICE_KEYS);
        const currentBid = rawBid !== null && rawBid > 0 ? rawBid : null;
        const fipe = pickN(lot, ...FIPE_KEYS);
        const thumbRaw = pick(lot, ...THUMB_KEYS);
        const lotNumRaw = pick(lot, ...LOT_NUMBER_KEYS);
        const lotNum = lotNumRaw.replace(/[^\dA-Za-z]/g, "");
        const damageRaw = pick(lot, ...DAMAGE_KEYS);
        const conditionRaw = pick(lot, ...CONDITION_KEYS);
        const damageClassificationRaw = pick(lot, "damageClassification", "classificacaodano");
        const kmRaw = pickN(lot, ...KM_KEYS);
        const colorRaw = pick(lot, ...COLOR_KEYS);
        const yardRaw = pick(lot, ...YARD_KEYS);
        const consignorRaw = pick(lot, ...CONSIGNOR_KEYS);
        const dateRaw = DATE_KEYS.map((k) => lot[k]).find((v) => v != null && v !== "") ?? new URL(target.url).searchParams.get("saleDate");
        const auctionDate = parseAuctionDate(dateRaw);

        const matchedModel = modelRaw;
        const damageParts = [damageRaw.trim(), damageClassificationRaw.trim()]
          .filter((part) => part.length > 0)
          .filter((part, idx, arr) =>
            arr.findIndex((candidate) => normalizeToken(candidate) === normalizeToken(part)) === idx
          );
        const damageDisplay = damageParts.join(" - ");
        const largeDamageText = [damageDisplay, damageRaw, damageClassificationRaw, titleRaw]
          .filter(Boolean)
          .join(" | ");
        // Grande monta/sucata também é coletada; o filtro de /oportunidades
        // decide se ela aparece (fora do recorte padrão).
        const isLargeDamage = isLargeDamageCopart(largeDamageText);

        const lotUrl = lotNum ? `https://www.copart.com.br/lot/${lotNum}` : searchUrl;
        const dedupeKey = lotNum || lotUrl;
        if (seenVehicleKeys.has(dedupeKey)) continue;
        seenVehicleKeys.add(dedupeKey);
        if (isLargeDamage) {
          largeDamageByTarget += 1;
          largeDamageTotal += 1;
        }

        const thumbAbsolute = absoluteCopartUrl(thumbRaw);
        const thumb = normalizeCopartImageUrl(thumbAbsolute);
        const imageUrls = thumb
          ? thumb !== thumbAbsolute && thumbAbsolute
            ? [thumb, thumbAbsolute]
            : [thumb]
          : [];
        const km = kmRaw && kmRaw > 0 ? Math.round(kmRaw).toLocaleString("pt-BR") : null;
        const fipeRounded = fipe !== null ? Math.round(fipe) : null;
        const fipeRaw = fipeRounded !== null ? `R$ ${fipeRounded.toLocaleString("pt-BR")}` : null;
        const yard = yardRaw.trim() || null;
        const description = [conditionRaw, damageRaw, colorRaw, titleRaw]
          .filter(Boolean)
          .join(" · ")
          .slice(0, 200);

        results.push({
          source: "copart",
          brand: (matchedBrand ?? "UNKNOWN").trim() || "UNKNOWN",
          model: matchedModel,
          year,
          damage: damageDisplay || null,
          condition: conditionRaw || null,
          price: currentBid !== null ? Math.round(currentBid) : null,
          priceRaw: currentBid !== null ? `R$ ${Math.round(currentBid).toLocaleString("pt-BR")}` : null,
          imageUrls,
          description,
          url: lotUrl,
          auctionDate,
          auctionId: pick(lot, 'auctionId', 'auction_id') || target.miscFilter.match(/auction_id:(\d+)/)?.[1] || null,
          auctionUrl: copartAuctionRoomUrl(pick(lot, 'auctionDashboardUrl', 'liveAuctionUrl', 'auctionUrl', 'auction_url')) ?? target.auctionUrl ?? null,
          auctionTimeKnown: hasAuctionTime(dateRaw),
          lot: lotNum || undefined,
          km,
          color: colorRaw || null,
          yard,
          consignor: consignorRaw || null,
          fipe: fipeRounded,
          fipeRaw
        });
      }

      if (largeDamageByTarget > 0) {
        log(`[copart] ${targetLabel}: ${largeDamageByTarget} lote(s) de grande monta/sucata coletado(s).`);
      }
    }
  } finally {
    await context.close();
  }

  if (largeDamageTotal > 0) {
    log(`[copart] ${largeDamageTotal} lote(s) de grande monta/sucata coletado(s).`);
  }
  if (blockedTargetCount > 0 && results.length === 0) {
    throw new Error(`Copart bloqueada em ${blockedTargetCount} alvo(s) de leilão`);
  }
  log(`[copart] Total: ${results.length} veículo(s).`);
  return results;
}
