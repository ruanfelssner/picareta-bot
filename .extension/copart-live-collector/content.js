(() => {
  if (window.__liveAuctionCollector) return;
  window.__liveAuctionCollector = true;

  const DATABASE_INGEST_ENDPOINT = "https://picareta-bot.felss.dev/api/vehicles/ingest";
  const FINAL_SALE_STATUSES = new Set(["sold", "conditional", "not_sold"]);
  const INVALID_COPART_LOT_CANDIDATES = new Set(["SEU", "SUA", "LANCE", "OFERTA", "ATUAL", "VIVO", "AGORA"]);
  const SETTINGS_STORAGE_KEY = "liveAuctionCollector:settings:v2";
  const CHAT_AUDIT_PARSER_VERSION = 2;
  const DEFAULT_SETTINGS = {
    autoSaveStates: ["PR", "SC", "RS", "SP"],
    allowedCategories: [],
    ignoredCategories: [],
    allowTrucks: true,
    allowMotorcycles: true,
    ignoreLargeDamage: false,
    requireDetectedState: true,
  };
  const EDITABLE_CAPTURE_FIELDS = [
    { key: "description", label: "Descrição", type: "textarea" },
    { key: "version", label: "Versão", type: "text" },
    { key: "yearModel", label: "Fabricação / modelo", type: "text" },
    { key: "brand", label: "Marca", type: "text" },
    { key: "model", label: "Modelo", type: "text" },
    { key: "category", label: "Categoria", type: "text" },
    { key: "fipe", label: "FIPE", type: "number" },
    { key: "damage", label: "Tipo de monta", type: "text" },
    { key: "condition", label: "Condição", type: "text" },
    { key: "yard", label: "Pátio", type: "text" },
    { key: "consignor", label: "Comitente", type: "text" },
    { key: "bid", label: "Lance atual", type: "number" },
    { key: "saleStatus", label: "Resultado", type: "status" },
    { key: "message", label: "Mensagem", type: "textarea" },
    { key: "imageUrl", label: "URL da imagem", type: "url" },
  ];
  const COPART_CATEGORY_OPTIONS = [
    { key: "AUTOMOVEIS", label: "Automóveis" },
    { key: "SUV PEQUENOS", label: "SUV Pequenos" },
    { key: "SUV MEDIOS", label: "SUV Médios" },
    { key: "SUV GRANDES", label: "SUV Grandes" },
    { key: "UTILITARIOS PEQUENOS", label: "Utilitários Pequenos" },
    { key: "UTILITARIOS GRANDES", label: "Utilitários Grandes" },
    { key: "PICAPES PEQUENAS", label: "Picapes Pequenas" },
    { key: "PICAPES GRANDES", label: "Picapes Grandes" },
    { key: "CAMINHOES E REBOCADORES", label: "Caminhões e Rebocadores" },
    { key: "ONIBUS E MICROONIBUS", label: "Ônibus e Microônibus" },
    { key: "MOTOS", label: "Motos" },
  ];
  const TRUCK_CATEGORY_KEYS = new Set(["CAMINHAO", "CAMINHOES", "CAMINHOES LEVES", "CAMINHOES PESADOS", "CAMINHOES PEQUENOS", "CAMINHOES E REBOCADORES", "REBOCADOR", "REBOCADORES", "ONIBUS", "MICROONIBUS", "ONIBUS E MICROONIBUS"]);
  const MOTORCYCLE_CATEGORY_KEYS = new Set(["MOTO", "MOTOS", "MOTOCICLETA", "MOTOCICLETAS"]);
  const BRAZIL_STATE_CODES = new Set(["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"]);
  const SORTED_BRAZIL_STATE_CODES = [...BRAZIL_STATE_CODES].sort();
  const DEFAULT_ACTIVE_INTERVAL_MS = 15000;
  const COPART_LIVE_TRANSITION_SETTLE_MS = 900;
  const PENDING_FINAL_INTERVAL_MS = 5000;
  const VIP_ACTIVE_INTERVAL_MS = 2500;
  const DEFAULT_ACTIVE_DEBOUNCE_MS = 300;
  const COPART_ACTIVE_DEBOUNCE_MS = 120;
  const VIP_ACTIVE_DEBOUNCE_MS = 60;
  const SODRE_SYNC_RETRY_MS = 1500;
  const SODRE_LOCATION_STATE_HINTS = [
    { term: "GUARULHOS", state: "SP" },
  ];
  const COPART_ADAPTER = { id: "copart", source: "copart", label: "Copart" };
  const VIP_ADAPTER = { id: "vipleiloes", source: "vipleiloes", label: "VIP Leiloes" };
  const SODRE_ADAPTER = { id: "sodre", source: "sodre", label: "Sodre Santoro" };
  const PESTANA_ADAPTER = { id: "pestana", source: "pestana", label: "Pestana Leilões" };
  const FREITAS_ADAPTER = { id: "freitas", source: "freitas", label: "Freitas Leiloeiro" };
  const ADAPTERS = [VIP_ADAPTER, SODRE_ADAPTER, PESTANA_ADAPTER, FREITAS_ADAPTER, COPART_ADAPTER];
  // O Painel 4.0 da Freitas troca título e lance em requisições separadas (status a cada 3 s).
  // A janela maior impede gravar o resultado do lote anterior no número recém-aberto.
  const FREITAS_LIVE_TRANSITION_SETTLE_MS = 3000;
  // Mesmo critério do scraper Freitas: repasse, retirado e cancelado não confirmam resultado.
  const FREITAS_SALE_STATUS_BY_TEXT = {
    "VENDIDO": "sold",
    "ARREMATADO": "sold",
    "CONDICIONAL": "conditional",
    "EM CONDICIONAL": "conditional",
    "VENDA CONDICIONAL": "conditional",
    "VENDIDO CONDICIONAL": "conditional",
    "NAO VENDIDO": "not_sold",
    "NAO ARREMATADO": "not_sold",
    "SEM LICITANTE": "not_sold",
    "SEM LANCES": "not_sold",
  };
  const FREITAS_BRAND_ALIASES = {
    VW: "VOLKSWAGEN", GM: "CHEVROLET", CHEV: "CHEVROLET", MMC: "MITSUBISHI", LR: "LAND ROVER",
    CAOACHERY: "CAOA CHERY", "M.BENZ": "MERCEDES-BENZ", "MERCEDES BENZ": "MERCEDES-BENZ",
  };
  const SODRE_SALE_STATUS_BY_CLASS = {
    "vendido": "sold",
    "condicional": "conditional",
    "nao-vendido": "not_sold",
    "repasse": "not_sold",
    "retirado": "not_sold",
    "aguardando": "open",
    "dou-lhe-uma": "open",
    "dou-lhe-duas": "open",
    "pregao": "open",
  };
  const OBSERVER_SELECTORS = [
    ".vehicle-detail-container",
    ".data-container",
    ".bid-container",
    ".main-bid-container",
    "#chatMessageContainer",
    "#evo-detalhesanuncio-tabela",
    "#evo-carrossel-principaisinformacoes",
    "#evo-oferta-valoratual",
    "#evo-oferta-tipo",
    "#evo-oferta-descricao",
    "#evo-oferta-vencedor",
    "#evo-transmissao-anunciosituacao",
    "#evo-transmissao-anunciohistorico",
    "#evo-transmissao-texto-anunciomensagem",
    "[data-bind-carrossel-anunciotitulo]",
    "[data-bind-carrossel-anunciosubtitulo1]",
    "[data-bind-carrossel-anunciosubtitulo2]",
    "#evo-hidden-eventocodigo",
    "#evo-hidden-anunciouriamigavel",
    "#evo-hidden-anuncionumero",
    "#lote_id",
    "#sincronizar",
    ".act-titulo-lote-atual",
    ".act-descricao-lote-atual",
    ".act-mensagem-lote-atual",
    ".act-valor-lance-atual",
    ".act-status-lote-atual",
    "#content-leilao-live",
    "#dvHeaderLote",
    "#spnStatusLote",
    "#spnValorLance",
    "#spnDescricaoLote",
  ];

  if (!isSupportedPage()) return;

  const state = {
    adapter: null,
    pestanaAuditSignature: null,
    pestanaAuditLotKey: null,
    pestanaIdentities: new Map(),
    pestanaFees: new Map(),
    freitasYards: new Map(),
    root: null,
    preview: null,
    status: null,
    summary: null,
    authenticatedContent: null,
    actionBar: null,
    whatsappOptIn: null,
    authPanel: null,
    authForm: null,
    authPhoneInput: null,
    authPasswordInput: null,
    authSubmitButton: null,
    authMessage: null,
    sessionPanel: null,
    sessionUserName: null,
    sessionUserPhone: null,
    authenticated: false,
    authUser: null,
    authBusy: false,
    authenticatedStarted: false,
    activateButton: null,
    settingsButton: null,
    settingsPanel: null,
    refreshButton: null,
    recaptureLoading: false,
    ignoredButton: null,
    auditButton: null,
    auditPanel: null,
    auditList: null,
    auditStatus: null,
    ignoredPanel: null,
    ignoredList: null,
    ignoredVisibleCount: null,
    ignoredSaveAllButton: null,
    ignoredReprocessAllButton: null,
    ignoredBulkStatus: null,
    ignoredDetailsModal: null,
    ignoredDetailsTitle: null,
    ignoredDetailsTable: null,
    ignoredItems: [],
    ignoredLoading: false,
    ignoredError: null,
    ignoredLoaded: false,
    ignoredBulkSaving: false,
    ignoredBulkProgress: null,
    ignoredBulkMessage: null,
    ignoredBulkLogs: [],
    ignoredBulkMode: "save",
    ignoredFilter: "all",
    ignoredValueFilter: "all",
    ignoredSearch: "",
    lastIgnoredSignature: "",
    observedSignatures: new Map(),
    localCaptureFallback: new Map(),
    localCaptureError: null,
    unreadableCaptureKeys: new Set(),
    ignoredSignatures: new Map(),
    settingsStatesContainer: null,
    settingsCategoriesInput: null,
    settingsCategoryTogglesContainer: null,
    settingsRequireStateInput: null,
    settingsIgnoreLargeDamageInput: null,
    settings: null,
    settingsDraft: null,
    markupCache: null,
    textCache: null,
    searchDocumentsCache: null,
    searchRootsCache: null,
    activeTimer: null,
    pendingFinalTimer: null,
    activeDebounceTimer: null,
    activeWatchdogTimer: null,
    activeObservers: [],
    chatAuditObservers: [],
    chatAuditSeen: new Set(),
    chatAuditSequence: 0,
    chatAuditSessionKey: "",
    chatAuditTimer: null,
    chatAuditWatchdogTimer: null,
    chatAuditCapturing: false,
    refreshing: false,
    pendingRefresh: false,
    lastSignature: "",
    assistant: null,
    assistantError: null,
    assistantLoading: false,
    assistantSignature: "",
    assistantFeeSignature: "",
    assistantCache: new Map(),
    assistantRequests: new Map(),
    assistantFailure: null,
    assistantBidContext: null,
    assistantPendingSignature: "",
    assistantTimer: null,
    assistantRequestId: 0,
    feeEstimateContext: null,
    feeEstimateSignature: "",
    feeEstimateRequestId: 0,
    currentVehicleKey: "",
    fipeOverrides: new Map(),
    favoriteLots: new Map(),
    favoriteSoundKeys: new Set(),
    audioContext: null,
    pendingFavoriteSound: false,
    bidSimulationKey: "",
    bidSimulationDraft: null,
    bidSimulationBid: null,
    fipeSimulationKey: "",
    fipeSimulationDraft: null,
    fipeSimulationFipe: null,
    active: false,
    detailPreviewTimer: null,
    resumeActiveAfterAuth: false,
    saveCurrentButton: null,
    saveCurrentLoading: false,
    actionStatus: null,
    saveMessage: null,
    lotChangeNotice: null,
    savedCount: 0,
    lastSavedSignature: "",
    savingSignature: "",
    reconcilingChatLots: new Set(),
    reconciliationLogCache: null,
    localRetryRunning: false,
    nextLocalRetryAt: 0,
    lastSodreSyncAttemptAt: 0,
    copartDetailSettleTimer: null,
    copartDetailSettleAttempts: 0,
    copartDetailSettleKey: "",
    copartLiveIdentityKey: "",
    copartLiveIdentityReads: 0,
    copartLiveIdentityChangedAt: 0,
    conditionalJobRunning: false,
    conditionalJobId: null,
    conditionalOriginalAuctionDate: null,
    conditionalPanel: null,
    conditionalStage: null,
    conditionalDecision: null,
    conditionalReason: null,
    conditionalError: null,
    conditionalConnectionPanel: null,
    conditionalConnectionMessage: null,
    conditionalConnectionButton: null,
    conditionalDisconnectButton: null,
    conditionalConnectionTimer: null,
    conditionalConnectionRequested: false,
    conditionalConnected: false,
    panelPosition: null,
    recaptureChannel: null,
    draggingPanel: false,
    dragPointerId: null,
    dragOffsetX: 0,
    dragOffsetY: 0,
  };

  if (window.top !== window) {
    installFrameBridge();
    return;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  }
  else {
    init();
  }

  if (canSendRuntimeMessage()) {
    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === "PICARETA_EXTENSION_SHOW_PANEL") {
        if (state.root) {
          state.root.hidden = false;
          applyPanelPosition();
          if (!state.authenticated && state.authPhoneInput instanceof HTMLInputElement) {
            state.authPhoneInput.focus({ preventScroll: true });
          }
        }
        return;
      }
      if (message?.type !== "COPART_CONDITIONAL_JOB_START" || !state.authenticated || !isCopartLotPage()) return;
      if (typeof message.originalAuctionDate === "string" && message.originalAuctionDate.trim()) {
        const parsed = new Date(message.originalAuctionDate);
        if (!Number.isNaN(parsed.getTime())) state.conditionalOriginalAuctionDate = parsed;
      }
      startConditionalBrowserJob(message.jobId);
    });
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;

    if (!state.active || isCopartLotPage()) {
      return;
    }

    installActiveObservers();
    void refreshPreview({ forceRender: true });
  });

  function init() {
    if (state.root) return;
    state.adapter = getActiveAdapter();
    state.resumeActiveAfterAuth = readStoredBoolean(getStorageKey("active"), true);
    state.active = false;
    state.panelPosition = readPanelPosition();
    state.settings = readStoredSettings();
    state.ignoredItems = readLocalCaptureItems();
    void publishLocalCaptureSnapshots(state.ignoredItems);
    injectPanel();
    renderPlaceholder();
    renderActiveButton();
    renderRefreshButton();
    renderSaveCurrentButton();
    window.addEventListener("resize", applyPanelPosition);
    // O contexto nunca é criado pelo fluxo automático. Somente uma interação
    // real do usuário pode preparar o aviso sonoro dos lotes favoritos.
    document.addEventListener("pointerdown", unlockAudioFromUserGesture, { capture: true, passive: true });
    document.addEventListener("keydown", unlockAudioFromUserGesture, { capture: true });
    void initializeAuthentication();
  }

  async function initializeAuthentication() {
    if (!canSendRuntimeMessage()) {
      renderAuthentication(false, null, "Não foi possível acessar a sessão da extensão.");
      return;
    }

    setAuthBusy(true, "Verificando sua conta...");
    const response = await sendRuntimeMessage({ type: "PICARETA_EXTENSION_SESSION", validate: true });
    const authenticated = response?.ok === true && response.body?.authenticated === true && isRecord(response.body?.user);
    if (!authenticated) {
      renderAuthentication(false, null, response?.status === 401
        ? "Sua sessão expirou. Entre novamente."
        : getApiErrorMessage(response?.body) ?? "Entre para liberar a análise e o histórico da IA.");
      setAuthBusy(false);
      return;
    }

    renderAuthentication(true, response.body.user, "");
    setAuthBusy(false);
    startAuthenticatedPanel();
  }

  function startAuthenticatedPanel() {
    if (!state.authenticated || state.authenticatedStarted) return;
    state.authenticatedStarted = true;
    installChatAuditObservers();
    scheduleChatAuditCapture();
    if (!state.chatAuditWatchdogTimer) {
      state.chatAuditWatchdogTimer = window.setInterval(() => {
        if (!state.authenticated) return;
        installChatAuditObservers();
        scheduleChatAuditCapture();
      }, 2000);
    }
    state.active = isAdminSession() ? state.resumeActiveAfterAuth : true;
    renderActiveButton();
    installRecaptureChannel();
    void refreshConditionalConnectionState();
    if (!state.conditionalConnectionTimer) {
      state.conditionalConnectionTimer = window.setInterval(() => {
        void refreshConditionalConnectionState();
      }, 2000);
    }

    if (isCopartLotPage() && consumeRecaptureRequest()) {
      state.saveMessage = "Atualização solicitada · aguardando dados da página";
      renderSummary(getCurrentPreviewEvent());
      window.setTimeout(() => {
        void recaptureCurrentLot();
      }, 1800);
    }

    const conditionalJobId = getConditionalJobId();
    if (conditionalJobId && isCopartLotPage()) {
      window.setTimeout(() => {
        startConditionalBrowserJob(conditionalJobId);
      }, 500);
    }

    if (state.active && !isIndividualLotPage()) {
      state.saveMessage = "Restaurado";
      startActiveLoop();
      state.status.textContent = "Ativo";
      renderSummary(getCurrentPreviewEvent());
    }
    else if (isIndividualLotPage()) {
      state.active = false;
      renderActiveButton();
      state.status.textContent = "Pronto para conferência";
      startDetailPreviewWatcher();
      // Ler indicadores não salva o lote; a ingestão continua sendo explícita.
      window.setTimeout(() => {
        void refreshPreview({ forceRender: true, skipSave: true });
      }, 900);
    }
    else {
      state.status.textContent = "Carregando análise";
      window.setTimeout(() => {
        void refreshPreview({ forceRender: true, skipSave: true });
      }, 500);
    }
  }

  function injectPanel() {
    const root = document.createElement("div");
    root.className = "clp-root";
    root.innerHTML = `
      <div class="clp-header" data-role="drag-handle" title="Arraste para reposicionar">
        <div class="clp-header-brand">
          <strong>Picareta Smart Assistant <span data-role="extension-version">v${getExtensionVersion()}</span></strong>
          <span data-role="status">Inativo</span>
        </div>
        <div class="clp-header-actions">
          <div class="clp-session-panel" data-role="session-panel" hidden>
            <span><strong data-role="session-user-name"></strong><small data-role="session-user-phone"></small></span>
            <button type="button" data-role="auth-logout" title="Sair da conta">Sair</button>
          </div>
          <button type="button" class="clp-close-button" data-role="hide" title="Fechar" aria-label="Fechar painel">✕</button>
        </div>
      </div>
      <section class="clp-auth-panel" data-role="auth-panel">
        <div class="clp-auth-copy">
          <strong>Entre no Picareta</strong>
          <span>Use seu telefone e senha para liberar a análise e identificar suas capturas.</span>
        </div>
        <form class="clp-auth-form" data-role="auth-form">
          <label>
            <span>Telefone</span>
            <input type="tel" inputmode="tel" autocomplete="tel" data-role="auth-phone" placeholder="(41) 99999-9999" required>
          </label>
          <label>
            <span>Senha</span>
            <input type="password" autocomplete="current-password" data-role="auth-password" required>
          </label>
          <button type="submit" class="clp-auth-submit" data-role="auth-submit">Entrar</button>
        </form>
        <span class="clp-auth-message" data-role="auth-message" aria-live="polite"></span>
        <small>A senha não fica armazenada na extensão.</small>
      </section>
      <div class="clp-protected-content" data-role="authenticated-content" hidden>
      <div class="clp-summary" data-role="summary"></div>
      <div class="clp-conditional-panel" data-role="conditional-panel" hidden>
        <div class="clp-conditional-heading">
          <strong>Consulta da condicional</strong>
          <span data-role="conditional-job"></span>
        </div>
        <div class="clp-conditional-stage" data-role="conditional-stage">Preparando consulta...</div>
        <div class="clp-conditional-decision" data-role="conditional-decision"></div>
        <div class="clp-conditional-reason" data-role="conditional-reason"></div>
        <div class="clp-conditional-error" data-role="conditional-error" hidden></div>
      </div>
      <div class="clp-conditional-connection" data-role="conditional-connection" hidden>
        <strong>Integração com o Histórico</strong>
        <span data-role="conditional-connection-message"></span>
        <button type="button" data-role="conditional-connect">Conectar este navegador</button>
        <button type="button" data-role="conditional-disconnect" hidden>Desconectar</button>
      </div>
      <div class="clp-ignored-panel" data-role="ignored-panel" hidden>
        <div class="clp-section-heading">
          <div>
            <strong>Lotes capturados</strong>
            <span>Todos os lotes identificados no leilão.</span>
          </div>
          <div class="clp-ignored-heading-actions">
            <button type="button" data-role="ignored-save-all" title="Salvar todos os lotes pendentes no banco" aria-label="Salvar todos os lotes pendentes no banco"><span class="clp-icon" aria-hidden="true">💾</span></button>
            <button type="button" data-role="ignored-refresh" title="Atualizar lotes capturados" aria-label="Atualizar lotes capturados"><span class="clp-icon" aria-hidden="true">🔄</span></button>
            <button type="button" data-role="ignored-export" title="Exportar lotes para JSON" aria-label="Exportar lotes para JSON"><span class="clp-icon" aria-hidden="true">⬇️</span></button>
            <button type="button" data-role="ignored-clear" title="Excluir todos os lotes deste leilão" aria-label="Excluir todos os lotes deste leilão"><span class="clp-icon" aria-hidden="true">🗑️</span></button>
            <button type="button" data-role="ignored-close" title="Fechar lotes capturados" aria-label="Fechar lotes capturados"><span class="clp-icon" aria-hidden="true">✕</span></button>
          </div>
        </div>
        <div class="clp-ignored-toolbar">
          <label class="clp-ignored-search">
            <span>Busca</span>
            <input type="search" data-role="ignored-search" placeholder="Veículo, lote ou código" aria-label="Buscar lotes capturados">
          </label>
          <label class="clp-ignored-filter">
            <span class="clp-ignored-filter-caption">Exibir <b class="clp-ignored-count" data-role="ignored-visible-count" aria-live="polite">0</b></span>
            <select data-role="ignored-filter" aria-label="Filtrar lotes capturados">
              <option value="all">Todos</option>
              <option value="unsaved">Não salvos</option>
              <option value="saved">Salvos</option>
              <option value="manual-saved">Salvos manuais</option>
              <option value="missing-details">Dados faltantes</option>
            </select>
          </label>
          <label class="clp-ignored-filter">
            <span>Valores</span>
            <select data-role="ignored-value-filter" aria-label="Filtrar divergências de valores">
              <option value="all">Todos</option>
              <option value="different">Mensagem ≠ lance</option>
            </select>
          </label>
        </div>
        <div class="clp-ignored-toolbar-actions">
          <span class="clp-ignored-toolbar-hint">A atualização usa somente os lotes exibidos.</span>
          <button type="button" class="clp-ignored-reprocess-all" data-role="ignored-reprocess-all" title="Reprocessar e atualizar os lotes exibidos" aria-label="Reprocessar e atualizar os lotes exibidos"><span class="clp-icon" aria-hidden="true">🔁</span> Atualizar exibidos</button>
        </div>
        <div class="clp-ignored-bulk-status" data-role="ignored-bulk-status" hidden></div>
        <div class="clp-ignored-list" data-role="ignored-list"></div>
      </div>
      <div class="clp-audit-panel" data-role="audit-panel" hidden>
        <div class="clp-section-heading">
          <div><strong>Log do leilão</strong><span>Mensagens “Sistema:” preservadas por sete dias.</span></div>
          <div class="clp-ignored-heading-actions">
            <button type="button" data-role="audit-sync" title="Sincronizar mensagens pendentes" aria-label="Sincronizar mensagens pendentes"><span class="clp-icon" aria-hidden="true">🔄</span></button>
            <button type="button" data-role="audit-export" title="Exportar mensagens em JSON" aria-label="Exportar mensagens em JSON"><span class="clp-icon" aria-hidden="true">⬇️</span></button>
            <button type="button" data-role="audit-close" title="Fechar log" aria-label="Fechar log"><span class="clp-icon" aria-hidden="true">✕</span></button>
          </div>
        </div>
        <div class="clp-audit-status" data-role="audit-status" aria-live="polite"></div>
        <div class="clp-audit-list" data-role="audit-list"></div>
      </div>
      <div class="clp-settings" data-role="settings-panel" hidden>
        <div class="clp-settings-group">
          <div class="clp-settings-label">Estados para salvar automatico</div>
          <div class="clp-settings-states" data-role="settings-states"></div>
        </div>
        <label class="clp-settings-check">
          <input type="checkbox" data-role="settings-require-state">
          <span>Bloquear lote quando nao detectar estado</span>
        </label>
        <label class="clp-settings-check">
          <input type="checkbox" data-role="settings-allow-trucks">
          <span>Habilitar caminhões na coleta automática</span>
        </label>
        <label class="clp-settings-check">
          <input type="checkbox" data-role="settings-allow-motorcycles">
          <span>Habilitar motos na coleta automática</span>
        </label>
        <label class="clp-settings-check">
          <input type="checkbox" data-role="settings-ignore-large-damage">
          <span>Ignorar grande monta e sucata</span>
        </label>
        <div class="clp-settings-group">
          <div class="clp-settings-label">Ignorar categorias da Copart</div>
          <div class="clp-settings-category-toggles" data-role="settings-category-toggles"></div>
        </div>
        <div class="clp-settings-group">
          <div class="clp-settings-label">Categorias Copart permitidas (opcional)</div>
          <textarea class="clp-settings-textarea" data-role="settings-categories" rows="2" placeholder="Deixe vazio para aceitar todas as categorias"></textarea>
        </div>
        <div class="clp-settings-actions">
          <button type="button" data-role="settings-reset" title="Restaurar configuração padrão" aria-label="Restaurar configuração padrão"><span class="clp-icon" aria-hidden="true">↺</span></button>
          <button type="button" class="clp-primary" data-role="settings-save" title="Salvar configuração" aria-label="Salvar configuração"><span class="clp-icon" aria-hidden="true">✓</span></button>
        </div>
      </div>
      <div class="clp-actions" data-role="action-bar">
        <button type="button" class="clp-primary" data-role="toggle-active" title="Ativar coleta" aria-label="Ativar coleta"><span class="clp-icon" aria-hidden="true">▶</span></button>
        <span class="clp-action-status" data-role="action-status" aria-live="polite" hidden></span>
        <button type="button" data-role="refresh" title="Atualizar lote" aria-label="Atualizar lote"><span class="clp-icon" aria-hidden="true">🔄</span></button>
        <button type="button" data-role="save-current" title="Salvar lote atual" aria-label="Salvar lote atual"><span class="clp-icon" aria-hidden="true">💾</span></button>
        <button type="button" data-role="toggle-settings" title="Abrir configuração" aria-label="Abrir configuração"><span class="clp-icon" aria-hidden="true">⚙️</span></button>
        <button type="button" data-role="toggle-audit" title="Abrir log do leilão" aria-label="Abrir log do leilão"><span class="clp-icon" aria-hidden="true">🧾</span></button>
        <button type="button" data-role="toggle-ignored" title="Abrir lotes capturados" aria-label="Abrir lotes capturados"><span class="clp-icon" aria-hidden="true">🗂️</span></button>
      </div>
      <pre class="clp-preview" data-role="preview" hidden>{}</pre>
      </div>
    `;

    document.documentElement.appendChild(root);

    const detailsModal = document.createElement("div");
    detailsModal.className = "clp-details-modal";
    detailsModal.hidden = true;
    detailsModal.setAttribute("data-role", "ignored-details-modal");
    detailsModal.innerHTML = `
      <section class="clp-details-dialog" role="dialog" aria-modal="true" aria-labelledby="clp-details-title">
        <div class="clp-details-header">
          <div>
            <strong id="clp-details-title" data-role="ignored-details-title">Dados do lote</strong>
            <span>Todos os campos armazenados no JSON da captura.</span>
          </div>
          <button type="button" data-role="ignored-details-close" title="Fechar dados do lote" aria-label="Fechar dados do lote">✕</button>
        </div>
        <div class="clp-details-table-wrap" data-role="ignored-details-table"></div>
        <div class="clp-details-footer">
          <button type="button" class="clp-details-save" data-role="ignored-save-edits" title="Salvar os campos editados" aria-label="Salvar os campos editados" data-id="">💾 Salvar alterações</button>
          <button type="button" class="clp-details-recapture" data-role="ignored-sync" title="Sincronizar o JSON local com o Bot e o Picareta" aria-label="Sincronizar o lote" data-id="">🔄 Sync</button>
          <button type="button" data-role="ignored-details-close">Fechar</button>
        </div>
      </section>
    `;
    document.documentElement.appendChild(detailsModal);

    state.root = root;
    state.preview = root.querySelector('[data-role="preview"]');
    state.status = root.querySelector('[data-role="status"]');
    state.summary = root.querySelector('[data-role="summary"]');
    state.authenticatedContent = root.querySelector('[data-role="authenticated-content"]');
    state.actionBar = root.querySelector('[data-role="action-bar"]');
    state.whatsappOptIn = root.querySelector('[data-role="whatsapp-optin"]');
    state.authPanel = root.querySelector('[data-role="auth-panel"]');
    state.authForm = root.querySelector('[data-role="auth-form"]');
    state.authPhoneInput = root.querySelector('[data-role="auth-phone"]');
    state.authPasswordInput = root.querySelector('[data-role="auth-password"]');
    state.authSubmitButton = root.querySelector('[data-role="auth-submit"]');
    state.authMessage = root.querySelector('[data-role="auth-message"]');
    state.sessionPanel = root.querySelector('[data-role="session-panel"]');
    state.sessionUserName = root.querySelector('[data-role="session-user-name"]');
    state.sessionUserPhone = root.querySelector('[data-role="session-user-phone"]');
    state.conditionalPanel = root.querySelector('[data-role="conditional-panel"]');
    state.conditionalStage = root.querySelector('[data-role="conditional-stage"]');
    state.conditionalDecision = root.querySelector('[data-role="conditional-decision"]');
    state.conditionalReason = root.querySelector('[data-role="conditional-reason"]');
    state.conditionalError = root.querySelector('[data-role="conditional-error"]');
    state.conditionalConnectionPanel = root.querySelector('[data-role="conditional-connection"]');
    state.conditionalConnectionMessage = root.querySelector('[data-role="conditional-connection-message"]');
    state.conditionalConnectionButton = root.querySelector('[data-role="conditional-connect"]');
    state.conditionalDisconnectButton = root.querySelector('[data-role="conditional-disconnect"]');
    state.activateButton = root.querySelector('[data-role="toggle-active"]');
    state.actionStatus = root.querySelector('[data-role="action-status"]');
    state.refreshButton = root.querySelector('[data-role="refresh"]');
    state.saveCurrentButton = root.querySelector('[data-role="save-current"]');
    state.settingsButton = root.querySelector('[data-role="toggle-settings"]');
    state.settingsPanel = root.querySelector('[data-role="settings-panel"]');
    state.settingsStatesContainer = root.querySelector('[data-role="settings-states"]');
    state.settingsCategoriesInput = root.querySelector('[data-role="settings-categories"]');
    state.settingsCategoryTogglesContainer = root.querySelector('[data-role="settings-category-toggles"]');
    state.settingsRequireStateInput = root.querySelector('[data-role="settings-require-state"]');
    state.settingsAllowTrucksInput = root.querySelector('[data-role="settings-allow-trucks"]');
    state.settingsAllowMotorcyclesInput = root.querySelector('[data-role="settings-allow-motorcycles"]');
    state.settingsIgnoreLargeDamageInput = root.querySelector('[data-role="settings-ignore-large-damage"]');
    state.ignoredButton = root.querySelector('[data-role="toggle-ignored"]');
    state.auditButton = root.querySelector('[data-role="toggle-audit"]');
    state.auditPanel = root.querySelector('[data-role="audit-panel"]');
    state.auditList = root.querySelector('[data-role="audit-list"]');
    state.auditStatus = root.querySelector('[data-role="audit-status"]');
    state.ignoredPanel = root.querySelector('[data-role="ignored-panel"]');
    state.ignoredList = root.querySelector('[data-role="ignored-list"]');
    state.ignoredVisibleCount = root.querySelector('[data-role="ignored-visible-count"]');
    state.ignoredSaveAllButton = root.querySelector('[data-role="ignored-save-all"]');
    state.ignoredReprocessAllButton = root.querySelector('[data-role="ignored-reprocess-all"]');
    state.ignoredBulkStatus = root.querySelector('[data-role="ignored-bulk-status"]');
    state.ignoredDetailsModal = detailsModal;
    state.ignoredDetailsTitle = detailsModal.querySelector('[data-role="ignored-details-title"]');
    state.ignoredDetailsTable = detailsModal.querySelector('[data-role="ignored-details-table"]');

    root.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const roleTarget = target.closest("[data-role]");
      const role = roleTarget?.getAttribute("data-role");
      if (role === "auth-logout") {
        void logoutFromPanel();
        return;
      }
      if (!state.authenticated && role !== "hide") return;
      if (role === "refresh") {
        resetFinancialSimulation();
        if (isIndividualLotPage()) void refreshLotForReview();
        else void refreshPreview({ forceRender: true });
      }
      if (role === "toggle-active") toggleActive();
      if (role === "save-current" || role === "save-fipe") void saveCurrentLot();
      if (role === "toggle-settings") toggleSettingsPanel();
      if (role === "toggle-ignored") void toggleIgnoredPanel();
      if (role === "toggle-audit") void toggleAuditPanel();
      if (role === "audit-sync") void syncAuditLog();
      if (role === "audit-export") void exportAuditLog();
      if (role === "audit-close") closeAuditPanel();
      if (role === "ignored-save-all") void saveAllIgnoredLots();
      if (role === "ignored-reprocess-all") void reprocessAllCapturedLots();
      if (role === "ignored-refresh") void refreshIgnoredLots();
      if (role === "ignored-export") void exportIgnoredLots();
      if (role === "ignored-clear") clearIgnoredLots();
      if (role === "ignored-close") closeIgnoredPanel();
      if (role === "ignored-sync") void syncIgnoredLot(roleTarget);
      if (role === "ignored-details") showIgnoredDetails(roleTarget);
      if (role === "lot-change-review") reviewCurrentLotChanges();
      if (role === "ignored-delete") deleteIgnoredLot(roleTarget);
      if (role === "settings-save") saveSettingsFromForm();
      if (role === "settings-reset") resetSettingsForm();
      if (role === "settings-state-chip") toggleSettingsStateChip(roleTarget);
      if (role === "settings-category-toggle") toggleSettingsCategory(roleTarget);
      if (role === "copy-detail") void copyDetailValue(roleTarget);
      if (role === "hide") hidePanel();
      if (role === "conditional-connect") void connectConditionalBrowser();
      if (role === "conditional-disconnect") void disconnectConditionalBrowser();
      if ((role === "bid-simulator" || role === "fipe-simulator") && roleTarget instanceof HTMLInputElement) {
        const simulationKey = getBidSimulationKey(getCurrentPreviewEvent());
        const currentKey = role === "bid-simulator" ? state.bidSimulationKey : state.fipeSimulationKey;
        if (currentKey !== simulationKey) roleTarget.select();
      }
    });

    state.authForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      void loginFromPanel();
    });

    root.addEventListener("input", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      const role = target.getAttribute("data-role");
      if (role !== "bid-simulator" && role !== "fipe-simulator") return;

      const previewEvent = getCurrentPreviewEvent();
      const simulationKey = getBidSimulationKey(previewEvent);
      if (role === "bid-simulator") {
        state.bidSimulationKey = simulationKey;
        state.bidSimulationDraft = target.value;
        state.bidSimulationBid = parseBidSimulationValue(target.value);
      }
      else {
        state.fipeSimulationKey = simulationKey;
        state.fipeSimulationDraft = target.value;
        state.fipeSimulationFipe = parseFipeSimulationValue(target.value);
      }
      const selectionStart = target.selectionStart;
      const selectionEnd = target.selectionEnd;

      renderSummary(previewEvent);

      const nextInput = state.summary?.querySelector(`[data-role="${role}"]`);
      if (!(nextInput instanceof HTMLInputElement)) return;
      nextInput.focus({ preventScroll: true });
      if (selectionStart != null && selectionEnd != null) {
        nextInput.setSelectionRange(
          Math.min(selectionStart, nextInput.value.length),
          Math.min(selectionEnd, nextInput.value.length),
        );
      }
    });

    root.addEventListener("change", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || target.getAttribute("data-role") !== "whatsapp-optin") return;
      const optInKey = getWhatsappOptInKey(getCurrentPreviewEvent());
      if (!optInKey) {
        target.checked = false;
        return;
      }
      writeStoredBoolean(optInKey, target.checked);
    });

    root.addEventListener("focusin", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      const role = target.getAttribute("data-role");
      if (role !== "bid-simulator" && role !== "fipe-simulator") return;

      const simulationKey = getBidSimulationKey(getCurrentPreviewEvent());
      const currentKey = role === "bid-simulator" ? state.bidSimulationKey : state.fipeSimulationKey;
      if (currentKey !== simulationKey) target.select();
    });

    root.addEventListener("keydown", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      const role = target.getAttribute("data-role");
      if (role !== "bid-simulator" && role !== "fipe-simulator") return;

      if (event.key === "Enter") target.blur();
      if (event.key === "Escape") {
        resetFinancialSimulation();
        renderSummary(getCurrentPreviewEvent());
      }
    });

    root.querySelector('[data-role="ignored-filter"]')?.addEventListener("change", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLSelectElement)) return;
      state.ignoredFilter = target.value === "unsaved"
        || target.value === "saved"
        || target.value === "manual-saved"
        || target.value === "missing-details"
        ? target.value
        : "all";
      renderIgnoredLots();
    });

    root.querySelector('[data-role="ignored-search"]')?.addEventListener("input", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      state.ignoredSearch = target.value;
      renderIgnoredLots();
    });

    root.querySelector('[data-role="ignored-value-filter"]')?.addEventListener("change", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLSelectElement)) return;
      state.ignoredValueFilter = target.value === "different" ? target.value : "all";
      renderIgnoredLots();
    });

    installPanelDragging(root, root.querySelector('[data-role="drag-handle"]'));
    applyPanelPosition();
    detailsModal.addEventListener("click", (event) => {
      const target = event.target;
      if (target === detailsModal) {
        closeIgnoredDetails();
        return;
      }
      if (target instanceof Element && target.closest('[data-role="ignored-details-close"]')) {
        closeIgnoredDetails();
        return;
      }
      const saveEditsButton = target instanceof Element
        ? target.closest('[data-role="ignored-save-edits"]')
        : null;
      if (saveEditsButton instanceof HTMLElement) {
        void saveIgnoredDetailsEdits(saveEditsButton);
        return;
      }
      const syncButton = target instanceof Element
        ? target.closest('[data-role="ignored-sync"]')
        : null;
      if (syncButton instanceof HTMLElement) {
        void syncIgnoredLot(syncButton);
      }
    });
    detailsModal.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeIgnoredDetails();
    });

    root.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || !(event.target instanceof Element)) return;
    });
  }

  async function loginFromPanel() {
    if (state.authBusy || !canSendRuntimeMessage()) return;
    const phone = state.authPhoneInput?.value?.trim() ?? "";
    const password = state.authPasswordInput?.value ?? "";
    if (!phone || !password) {
      renderAuthentication(false, null, "Informe telefone e senha.");
      return;
    }

    setAuthBusy(true, "Entrando no Picareta...");
    const response = await sendRuntimeMessage({ type: "PICARETA_EXTENSION_LOGIN", phone, password });
    if (state.authPasswordInput) state.authPasswordInput.value = "";
    if (!response?.ok || !isRecord(response.body?.user)) {
      renderAuthentication(false, null, getApiErrorMessage(response?.body) ?? "Não foi possível entrar no Picareta.");
      setAuthBusy(false);
      return;
    }

    renderAuthentication(true, response.body.user, "");
    setAuthBusy(false);
    startAuthenticatedPanel();
  }

  async function logoutFromPanel() {
    if (state.authBusy) return;
    setAuthBusy(true, "Saindo...");
    if (canSendRuntimeMessage()) await sendRuntimeMessage({ type: "PICARETA_EXTENSION_LOGOUT" });
    state.active = false;
    state.resumeActiveAfterAuth = false;
    state.authenticatedStarted = false;
    if (state.detailPreviewTimer) window.clearInterval(state.detailPreviewTimer);
    state.detailPreviewTimer = null;
    writeStoredBoolean(getStorageKey("active"), false);
    stopActiveLoop();
    closeIgnoredPanel();
    closeIgnoredDetails();
    if (state.settingsPanel) state.settingsPanel.hidden = true;
    if (state.conditionalConnectionTimer) {
      window.clearInterval(state.conditionalConnectionTimer);
      state.conditionalConnectionTimer = null;
    }
    if (state.chatAuditWatchdogTimer) {
      window.clearInterval(state.chatAuditWatchdogTimer);
      state.chatAuditWatchdogTimer = null;
    }
    state.assistant = null;
    state.assistantError = null;
    state.assistantLoading = false;
    renderAuthentication(false, null, "Conta desconectada. Entre para continuar.");
    setAuthBusy(false);
  }

  function renderAuthentication(authenticated, user, message) {
    if (!authenticated) {
      resetAssistantAnalysis();
      state.assistantCache.clear();
      state.assistantRequests.clear();
      state.feeEstimateContext = null;
      state.feeEstimateSignature = "";
      state.feeEstimateRequestId += 1;
    }
    state.authenticated = authenticated;
    state.authUser = authenticated && isRecord(user) ? user : null;
    if (state.authPanel) state.authPanel.hidden = authenticated;
    if (state.authenticatedContent) state.authenticatedContent.hidden = !authenticated;
    if (state.sessionPanel) state.sessionPanel.hidden = !authenticated;
    if (state.actionBar) state.actionBar.hidden = !authenticated || !isAdminSession();
    if (state.sessionUserName) state.sessionUserName.textContent = authenticated
      ? normalizeText(state.authUser?.name) || "Usuário do Picareta"
      : "";
    if (state.sessionUserPhone) state.sessionUserPhone.textContent = authenticated
      ? formatSessionPhone(state.authUser?.phone)
      : "";
    if (state.authMessage) state.authMessage.textContent = message;
    if (state.status && !authenticated) state.status.textContent = "Login necessário";
  }

  function setAuthBusy(busy, message = null) {
    state.authBusy = busy;
    if (state.authSubmitButton) {
      state.authSubmitButton.disabled = busy;
      state.authSubmitButton.textContent = busy ? "Aguarde..." : "Entrar";
    }
    if (message != null && state.authMessage) state.authMessage.textContent = message;
  }

  function formatSessionPhone(value) {
    const digits = String(value ?? "").replace(/\D/g, "").slice(-11);
    return digits.length === 11
      ? `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`
      : String(value ?? "");
  }

  function isAdminSession() {
    return state.authenticated && state.authUser?.role === "admin";
  }

  function hidePanel() {
    if (state.authenticated && !isAdminSession()) {
      if (state.root) state.root.hidden = true;
      return;
    }
    state.active = false;
    writeStoredBoolean(getStorageKey("active"), false);
    stopActiveLoop();
    closeIgnoredDetails();
    renderActiveButton();
    state.status.textContent = "Inativo";
    if (state.root) state.root.hidden = true;
  }

  async function refreshConditionalConnectionState() {
    if (!canSendRuntimeMessage()) return;
    const response = await sendRuntimeMessage({ type: "COPART_CONDITIONAL_CONNECTION_STATUS" });
    if (!response?.ok || !isRecord(response.body)) return;
    state.conditionalConnectionRequested = response.body.requested === true;
    state.conditionalConnected = response.body.connected === true;
    renderConditionalConnection();
  }

  function renderConditionalConnection() {
    if (!state.conditionalConnectionPanel) return;
    const visible = state.conditionalConnectionRequested || state.conditionalConnected;
    state.conditionalConnectionPanel.hidden = !visible;
    if (!visible) return;
    if (state.conditionalConnected) {
      state.conditionalConnectionPanel.dataset.connected = "true";
      if (state.conditionalConnectionMessage) state.conditionalConnectionMessage.textContent = "Navegador conectado. O Histórico pode iniciar a fila.";
      if (state.conditionalConnectionButton) state.conditionalConnectionButton.hidden = true;
      if (state.conditionalDisconnectButton) state.conditionalDisconnectButton.hidden = false;
      return;
    }
    state.conditionalConnectionPanel.dataset.connected = "false";
    if (state.conditionalConnectionMessage) state.conditionalConnectionMessage.textContent = "O Histórico solicitou conexão. Clique aqui para liberar as consultas neste navegador.";
    if (state.conditionalConnectionButton) state.conditionalConnectionButton.hidden = false;
    if (state.conditionalDisconnectButton) state.conditionalDisconnectButton.hidden = true;
  }

  async function connectConditionalBrowser() {
    if (!canSendRuntimeMessage()) return;
    if (state.conditionalConnectionMessage) state.conditionalConnectionMessage.textContent = "Conectando...";
    const response = await sendRuntimeMessage({ type: "COPART_CONDITIONAL_CONNECT" });
    if (!response?.ok) {
      if (state.conditionalConnectionMessage) state.conditionalConnectionMessage.textContent = getApiErrorMessage(response?.body) ?? "Não foi possível conectar este navegador.";
      return;
    }
    state.conditionalConnected = true;
    state.conditionalConnectionRequested = false;
    renderConditionalConnection();
  }

  async function disconnectConditionalBrowser() {
    if (!canSendRuntimeMessage()) return;
    await sendRuntimeMessage({ type: "COPART_CONDITIONAL_DISCONNECT" });
    state.conditionalConnected = false;
    state.conditionalConnectionRequested = false;
    renderConditionalConnection();
  }

  function getConditionalJobId() {
    try {
      const value = new URL(location.href).searchParams.get("picareta_conditional_job");
      return value && /^[a-z0-9:_-]+$/i.test(value) ? value : null;
    }
    catch {
      return null;
    }
  }

  async function runConditionalBrowserJob(jobId) {
    if (!state.root) init();
    state.conditionalJobId = jobId;
    setConditionalProgress("Abrindo consulta na sessão atual", null, null);
    if (state.status) state.status.textContent = "Consultando condicional";
    let keepTab = false;
    try {
      setConditionalProgress("Consultando dados do lote na Copart", null, null);
      await waitForConditionalPageReady();
      const code = findCopartLotCodeFromUrl();
      const apiResult = await readConditionalApiResult(code);
      await waitForConditionalPageReady();
      setConditionalProgress("Analisando página e resultado", null, null);
      const result = classifyConditionalBrowserPage(apiResult, document.body?.innerText ?? "", state.preview?.ownerDocument?.documentElement?.outerHTML ?? "");
      keepTab = result.status === "blocked";
      const response = await sendRuntimeMessage({
        type: "COPART_CONDITIONAL_JOB_FINISHED",
        jobId,
        keepTab,
        result,
      });
      if (!response?.ok) throw new Error(getApiErrorMessage(response?.body) ?? "O backend não aceitou o resultado da consulta.");
      if (response?.body?.ignored === true) {
        setConditionalProgress("Consulta cancelada", null, "Este job não está mais na fila ativa.");
        return;
      }
      if (response?.body?.persisted !== true) {
        throw new Error("O servidor não confirmou a atualização deste lote no Histórico.");
      }
      setConditionalProgress("Resultado enviado ao histórico", result, null);
    }
    catch (error) {
      const result = {
        status: "blocked",
        statusRaw: "Consulta interrompida no navegador",
        nextAuctionDate: null,
        currentBid: null,
        error: error instanceof Error ? error.message : "Falha ao consultar o lote no navegador.",
        source: "extension",
      };
      setConditionalProgress("Falha na consulta", result, result.error);
      try {
        const response = await sendRuntimeMessage({
          type: "COPART_CONDITIONAL_JOB_FINISHED",
          jobId,
          keepTab: false,
          result,
        });
        if (response?.ok === false) {
          console.warn("[live-auction-collector] falha ao registrar erro do job condicional", JSON.stringify(response.body ?? null));
        }
      }
      catch {
        // O service worker registra a tentativa como erro quando conseguir voltar a responder.
      }
    }
    finally {
      state.conditionalJobRunning = false;
    }
  }

  function startConditionalBrowserJob(jobId) {
    if (state.conditionalJobRunning || typeof jobId !== "string" || !jobId.trim()) return;
    state.conditionalJobRunning = true;
    void runConditionalBrowserJob(jobId.trim());
  }

  function setConditionalProgress(stage, result, error) {
    if (!state.conditionalPanel) return;
    state.conditionalPanel.hidden = false;
    state.conditionalPanel.dataset.decision = result?.status ?? (error ? "blocked" : "running");
    const jobLabel = state.conditionalPanel.querySelector('[data-role="conditional-job"]');
    if (jobLabel) jobLabel.textContent = state.conditionalJobId ? `job ${state.conditionalJobId.slice(0, 14)}...` : "job local";
    if (state.conditionalStage) state.conditionalStage.textContent = stage;
    if (state.conditionalDecision) state.conditionalDecision.textContent = result ? conditionalDecisionLabel(result.status) : "Em processamento";
    if (state.conditionalReason) state.conditionalReason.textContent = result ? conditionalDecisionReason(result) : "A extensão está consultando a página autenticada da Copart.";
    if (state.conditionalError) {
      state.conditionalError.hidden = !error;
      state.conditionalError.textContent = error ?? "";
    }
  }

  async function waitForConditionalPageReady() {
    const deadline = Date.now() + 4_000;
    while (Date.now() < deadline) {
      const text = normalizeForMatch(document.body?.innerText ?? "");
      if (/LOTE\s+NAO\s+EXISTE|VENDA\s+FUTURA|VENDA\s+FINALIZADA|INFORMACOES\s+DE\s+VENDA|DATA\s+DA\s+VENDA|DAR\s+LANCE|LANCE\s+AGORA/.test(text)) return;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  function conditionalDecisionLabel(status) {
    return {
      approved: "APROVADA",
      refused: "RECUSADA",
      pending: "AINDA PENDENTE",
      removed: "LOTE INDISPONÍVEL",
      blocked: "ERRO / BLOQUEIO",
    }[status] ?? "RESULTADO DESCONHECIDO";
  }

  function conditionalDecisionReason(result) {
    if (result.status === "approved") return result.statusRaw ?? "Venda finalizada após o prazo de confirmação.";
    if (result.status === "refused") return result.nextAuctionDate
      ? `${result.statusRaw ?? "Nova oportunidade de lance"} · nova data: ${formatConditionalDate(result.nextAuctionDate)}`
      : result.statusRaw ?? "O lote voltou a aceitar lance.";
    if (result.status === "removed") return result.statusRaw ?? "A Copart não encontrou o lote disponível.";
    if (result.status === "blocked") return result.statusRaw ?? "A sessão foi bloqueada durante a consulta.";
    return result.statusRaw ?? "Não foi encontrada evidência suficiente para decidir.";
  }

  function formatConditionalDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  }

  async function readConditionalApiResult(code) {
    if (!code) return { status: 0, payload: null };
    try {
      const response = await window.fetch(`${location.origin}/public/data/lotdetails/solr/${code}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      const text = await response.text();
      let payload = null;
      try { payload = JSON.parse(text); } catch { /* A página de proteção pode retornar HTML. */ }
      return { status: response.status, payload, text };
    }
    catch (error) {
      return { status: 0, payload: null, error: error instanceof Error ? error.message : String(error) };
    }
  }

  function classifyConditionalBrowserPage(apiResult, bodyText, pageHtml) {
    const apiText = normalizeForMatch(apiResult?.text ?? "");
    const normalized = normalizeForMatch(`${bodyText} ${pageHtml}`);
    const protection = apiResult?.status === 403 || apiResult?.status === 429 || apiResult?.status === 503
      || /CAPTCHA|ACCESS DENIED|INCAPSULA|INC_AP|VISID_INCAP|INCAP_SES/.test(apiText)
      || (/CAPTCHA|ACCESS DENIED|INCAPSULA/.test(normalized) && bodyText.trim().length < 500);
    if (protection) {
      return {
        status: "blocked",
        statusRaw: "Copart bloqueou a sessão com Incapsula/Captcha",
        nextAuctionDate: null,
        currentBid: null,
        error: "Copart bloqueou a sessão com Incapsula/Captcha. Resolva o desafio na aba da Copart e tente novamente.",
        source: "extension",
      };
    }

    const unavailable = /LOTE\s+NAO\s+EXISTE|LOTE\s+REMOVIDO|LOTE\s+NAO\s+ESTA\s+DISPONIVEL|LOT\s+DOES\s+NOT\s+EXIST|LOT\s+NO\s+LONGER\s+(?:EXISTS|AVAILABLE)|LOT\s+NOT\s+FOUND|VEHICLE\s+NOT\s+FOUND|PAGE\s+NOT\s+FOUND|LOT\s+REMOVED/.test(normalized);
    if (unavailable) return conditionalResult("removed", "Lote removido ou indisponível", null, null);
    const futureSale = /VENDA FUTURA/.test(normalized);
    const confirmedSale = !/NAO VENDIDO|NAO FOI VENDIDO/.test(normalized)
      && /VENDIDO|ARREMATADO|VENDA FINALIZADA|LEILAO FINALIZADO/.test(normalized);
    if (futureSale && !confirmedSale) return conditionalResult("refused", "Venda Futura · condicional recusada", null, parseConditionalBid(bodyText));

    const details = apiResult?.payload?.data?.lotDetails;
    const originalAuctionDate = getConditionalJobOriginalDate();
    const pageDates = parseConditionalDates(bodyText);
    const confirmationDate = parseConditionalSaleDate(bodyText)
      ?? resolveConditionalReferenceDate(originalAuctionDate, pageDates);
    if (details && typeof details === "object") {
      const lifecycle = normalizeForMatch([details.lss, details.saleStatus, details.gr].filter(Boolean).join(" "));
      const currentBid = typeof details.currBid === "number" && Number.isFinite(details.currBid) ? Math.round(details.currBid) : null;
      const sold = details.lotSoldFlag === true || /SOLD|VENDIDO|EXPEDIDO|FINALIZADO/.test(lifecycle);
      if (sold) {
        if (isConditionalPastDays(confirmationDate, 3)) return conditionalResult("approved", "Venda Finalizada · prazo de 3 dias confirmado", null, currentBid, confirmationDate);
        return conditionalResult("pending", `Venda Finalizada · aguardando 3 dias (data-base: ${formatConditionalDate(confirmationDate)})`, null, currentBid, confirmationDate);
      }
      const nextAuctionDate = parseConditionalDate(details.ad ?? details.auctionDate ?? details.auctionDateStr);
      const openSignal = details.lotSoldFlag === false || /ACTIVE|ON SALE|UPCOMING|OPEN/.test(lifecycle);
      if (nextAuctionDate && openSignal && (!originalAuctionDate || nextAuctionDate.getTime() > originalAuctionDate.getTime())) {
        return conditionalResult("refused", "Dar Lance Agora", nextAuctionDate, currentBid);
      }
    }

    const dates = pageDates;
    const futureDates = dates.filter((date) => date.getTime() !== confirmationDate?.getTime()
      && (!originalAuctionDate || date.getTime() > originalAuctionDate.getTime()));
    const nextAuctionDate = futureDates.sort((first, second) => first.getTime() - second.getTime())[0] ?? null;
    const currentBid = parseConditionalBid(bodyText);
    const nonSold = /NAO VENDIDO|NAO FOI VENDIDO|REPASSE/.test(normalized);
    const sold = /VENDIDO|ARREMATADO|VENDA FINALIZADA|LEILAO FINALIZADO/.test(normalized);
    const finalized = !nonSold
      && !/NAO FINALIZADO|AINDA NAO FINALIZADO/.test(normalized)
      && (sold || /FINALIZADO|FINALIZADA/.test(normalized) || /RESULTADO DA CONDICIONAL/.test(normalized) && /FINALIZAD/.test(normalized));
    if (finalized && !nextAuctionDate && isConditionalPastDays(confirmationDate, 3)) return conditionalResult("approved", "Venda Finalizada · prazo de 3 dias confirmado", null, currentBid, confirmationDate);
    if (nextAuctionDate && /DAR LANCE|LANCE AGORA|PERMITINDO DAR LANCE/.test(normalized)) return conditionalResult("refused", "Dar Lance Agora", nextAuctionDate, currentBid);
    return conditionalResult("pending", "Aguardando resultado da condicional", nextAuctionDate, currentBid);
  }

  function getConditionalJobOriginalDate() {
    if (state.conditionalOriginalAuctionDate instanceof Date && !Number.isNaN(state.conditionalOriginalAuctionDate.getTime())) {
      return state.conditionalOriginalAuctionDate;
    }
    try {
      const value = new URL(location.href).searchParams.get("picareta_conditional_original_date");
      if (!value) return null;
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? null : date;
    }
    catch {
      return null;
    }
  }

  function conditionalResult(status, statusRaw, nextAuctionDate, currentBid, originalAuctionDate = null) {
    return {
      status,
      statusRaw,
      nextAuctionDate: nextAuctionDate?.toISOString() ?? null,
      originalAuctionDate: originalAuctionDate?.toISOString() ?? null,
      currentBid,
      error: null,
      source: "extension",
    };
  }

  function isConditionalPastDays(date, days) {
    return date instanceof Date && !Number.isNaN(date.getTime()) && Date.now() - date.getTime() >= days * 24 * 60 * 60 * 1000;
  }

  function resolveConditionalReferenceDate(originalDate, pageDates) {
    if (!(originalDate instanceof Date) || Number.isNaN(originalDate.getTime())) return originalDate;
    const originalDay = brazilianCalendarDay(originalDate);
    return pageDates.find((date) => brazilianCalendarDay(date) === originalDay) ?? originalDate;
  }

  function brazilianCalendarDay(date) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  function parseConditionalDate(value) {
    if (value == null || value === "") return null;
    const numeric = typeof value === "number" ? value : /^\d+$/.test(String(value)) ? Number(value) : NaN;
    const date = Number.isFinite(numeric) && numeric > 100000000000 ? new Date(numeric) : new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function parseConditionalDates(value) {
    const dates = [];
    const pattern = /(?:SEGUNDA|TERCA|QUARTA|QUINTA|SEXTA|SABADO|DOMINGO)?\s*\|?\s*(\d{2})[./-](\d{2})[./-](\d{4})\s*(?:\|\s*)?(\d{2}):(\d{2})/gi;
    for (const match of String(value ?? "").matchAll(pattern)) {
      const [, day, month, year, hour, minute] = match;
      const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:00-03:00`);
      if (!Number.isNaN(date.getTime()) && !dates.some((item) => item.getTime() === date.getTime())) dates.push(date);
    }
    return dates;
  }

  function parseConditionalSaleDate(value) {
    const match = String(value ?? "").match(/DATA\s+DA\s+VENDA[\s\S]{0,160}?(\d{2})[./-](\d{2})[./-](\d{4})\s*(?:\|\s*)?(\d{2}):(\d{2})/i);
    if (!match) return null;
    const [, day, month, year, hour, minute] = match;
    const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:00-03:00`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function parseConditionalBid(value) {
    const match = normalizeForMatch(value ?? "").match(/(?:LANCE ATUAL|LANCE VENCEDOR|VALOR DA VENDA)\s*:?\s*R\$\s*([\d.]+(?:,[\d]{1,2})?)/);
    if (!match?.[1]) return null;
    const parsed = Number.parseFloat(match[1].replace(/\./g, "").replace(",", "."));
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
  }

  function installPanelDragging(root, handle) {
    if (!(handle instanceof HTMLElement)) return;

    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return;

      const rect = root.getBoundingClientRect();
      state.draggingPanel = true;
      state.dragPointerId = event.pointerId;
      state.dragOffsetX = event.clientX - rect.left;
      state.dragOffsetY = event.clientY - rect.top;
      handle.setPointerCapture?.(event.pointerId);
      root.classList.add("is-dragging");
      event.preventDefault();
    });

    handle.addEventListener("pointermove", (event) => {
      if (!state.draggingPanel || state.dragPointerId !== event.pointerId) return;

      const width = root.offsetWidth;
      const height = root.offsetHeight;
      const left = clamp(event.clientX - state.dragOffsetX, 8, Math.max(8, window.innerWidth - width - 8));
      const top = clamp(event.clientY - state.dragOffsetY, 8, Math.max(8, window.innerHeight - height - 8));
      state.panelPosition = { left, top };
      applyPanelPosition();
      event.preventDefault();
    });

    const stopDragging = (event) => {
      if (!state.draggingPanel || state.dragPointerId !== event.pointerId) return;
      state.draggingPanel = false;
      state.dragPointerId = null;
      root.classList.remove("is-dragging");
      handle.releasePointerCapture?.(event.pointerId);
      writePanelPosition();
    };

    handle.addEventListener("pointerup", stopDragging);
    handle.addEventListener("pointercancel", stopDragging);
  }

  function readPanelPosition() {
    try {
      const raw = localStorage.getItem(getStorageKey("panel-position:v1"));
      if (!raw) return null;
      const value = JSON.parse(raw);
      if (!isRecord(value) || !Number.isFinite(value.left) || !Number.isFinite(value.top)) return null;
      return { left: value.left, top: value.top };
    }
    catch {
      return null;
    }
  }

  function writePanelPosition() {
    if (!state.panelPosition) return;
    try {
      localStorage.setItem(getStorageKey("panel-position:v1"), JSON.stringify(state.panelPosition));
    }
    catch {
      // O armazenamento local pode estar indisponível em alguns contextos.
    }
  }

  function applyPanelPosition() {
    if (!state.root || !state.panelPosition) return;

    const width = state.root.offsetWidth;
    const height = state.root.offsetHeight;
    const left = clamp(state.panelPosition.left, 8, Math.max(8, window.innerWidth - width - 8));
    const top = clamp(state.panelPosition.top, 8, Math.max(8, window.innerHeight - height - 8));
    state.panelPosition = { left, top };
    state.root.style.left = `${left}px`;
    state.root.style.top = `${top}px`;
    state.root.style.right = "auto";
    state.root.style.bottom = "auto";
  }

  function clamp(value, minimum, maximum) {
    return Math.min(Math.max(Number(value) || minimum, minimum), maximum);
  }

  async function refreshPreview(options = {}) {
    if (!state.authenticated) return null;
    if (state.refreshing) {
      if (state.active) state.pendingRefresh = true;
      return null;
    }

    state.refreshing = true;
    state.markupCache = null;
    state.textCache = null;
    state.searchDocumentsCache = null;
    state.searchRootsCache = null;
    state.status.textContent = "Lendo lote";

    try {
      ensureSodreSynchronization();
      await waitForFrameDocuments();

      const localEvent = buildPreviewEvent();
      const frameEvents = await requestFrameSnapshots();
      const mergedEvent = mergeWithFallback(
        selectBestEvent([localEvent, ...frameEvents], localEvent),
        localEvent,
      );
      prepareVehicleTransition(mergedEvent);
      const event = stabilizeCopartLiveEvent(guardSodreLotIdentity(applyFipeOverride(applyFreitasKnownYard(mergedEvent))));
      if (isIndividualLotPage()) updateLotChangeNotice(event);
      const signature = getEventSignature(event);
      const shouldRender = options.forceRender || signature !== state.lastSignature;
      state.preview.textContent = JSON.stringify(event, null, 2);

      if (shouldRender) {
        state.lastSignature = signature;
        renderSummary(event);
      }
      scheduleAssistantRefresh(event);

      if (!isIndividualLotPage() && !options.skipSave && (state.active || hasPendingFinalCaptures())) {
        const captureReady = event.captureReady !== false;
        // Guarde o lote atual antes de qualquer chamada de rede para lotes anteriores.
        if (state.active && captureReady) captureLocalLot(event, getSaveDecision(event));
        if (state.active && captureReady && event.source === "pestana") await capturePestanaAuditSnapshot(event);
        await reconcilePendingChatResults(event);
        if (state.active && captureReady) {
          const saveStateChanged = await maybeSaveEvent(event);
          if (saveStateChanged || shouldRender) renderSummary(event);
        }
        if (state.active) await retryLocalCaptureDelivery(event);
      }

      scheduleCopartDetailSettling(event);

      state.status.textContent = state.active
        ? "Ativo"
        : event.description ? "Atualizado" : "Sem lote";

      return event;
    }
    finally {
      state.refreshing = false;
      if (state.pendingRefresh && state.active) {
        state.pendingRefresh = false;
        window.setTimeout(() => {
          void refreshPreview();
        }, 0);
      }
    }
  }

  function renderPlaceholder() {
    const event = createEmptyEvent();

    state.preview.textContent = JSON.stringify(event, null, 2);
    state.status.textContent = "Inativo";
    renderSummary(event);
  }

  function createEmptyEvent() {
    const adapter = getActiveAdapter();

    return {
      source: adapter.source,
      auctionId: null,
      lot: null,
      code: null,
      description: null,
      version: null,
      yearModel: null,
      brand: null,
      model: null,
      category: null,
      fipe: null,
      fipeRaw: null,
      damage: null,
      condition: null,
      yard: null,
      consignor: null,
      chassisRaw: null,
      bid: null,
      bidRaw: null,
      saleStatus: null,
      eventType: "snapshot",
      fipePercent: null,
      imageUrl: null,
      vehicleUrl: null,
      message: null,
      observedAt: new Date().toISOString(),
    };
  }

  function renderSummary(event) {
    const adapter = getAdapterForEvent(event);
    const assistantVehicle = isRecord(state.assistant?.vehicle) ? state.assistant.vehicle : null;
    const fipeReference = isRecord(assistantVehicle?.fipeReference) ? assistantVehicle.fipeReference : null;
    const usesDatabaseFipe = numberOrNull(event.fipe) == null
      && state.fipeSimulationFipe == null
      && assistantVehicle?.fipeOrigin === "database_reference" && fipeReference != null;
    const metrics = isRecord(state.assistant?.metrics) ? state.assistant.metrics : null;
    const marketAnalysis = isRecord(metrics?.marketAnalysis) ? metrics.marketAnalysis : null;
    const baseFeeEstimate = getCurrentFeeEstimate(event)
      ?? (state.assistantFeeSignature === getFeeEstimateSignature(event) ? metrics?.feeEstimate : null);
    const brand = assistantVehicle?.brand ?? event.brand;
    const model = assistantVehicle?.model ?? event.model;
    const year = assistantVehicle?.year ?? extractLatestYear(event.yearModel);
    // A leitura da página tem prioridade. O retorno do assistente é somente
    // um fallback para quando a Copart ainda não expôs o asset atual no DOM.
    const individualLot = isIndividualLotPage();
    const imageUrl = event.imageUrl ?? (individualLot ? null : assistantVehicle?.imageUrl);
    const title = [brand, model].filter(Boolean).join(" ") || event.description || "Aguardando lote";
    const subtitle = event.description && normalizeForMatch(event.description) !== normalizeForMatch(title)
      ? event.description
      : null;
    const lotKey = getAnalysisLotKey(event);
    const observedBid = numberOrNull(event.bid);
    if (!individualLot && lotKey && event.captureReady !== false && observedBid > 0) {
      state.assistantBidContext = { key: lotKey, bid: observedBid };
    }
    const previousBid = state.assistantBidContext?.key === lotKey ? state.assistantBidContext.bid : null;
    const actualBid = observedBid ?? (individualLot ? null : previousBid ?? numberOrNull(assistantVehicle?.bid));
    const actualFipe = numberOrNull(event.fipe ?? assistantVehicle?.fipe);
    const bidSimulationKey = getBidSimulationKey(event);
    if (
      (state.bidSimulationKey && state.bidSimulationKey !== bidSimulationKey)
      || (state.fipeSimulationKey && state.fipeSimulationKey !== bidSimulationKey)
    ) resetFinancialSimulation();
    const simulatedBid = state.bidSimulationKey === bidSimulationKey ? state.bidSimulationBid : null;
    const simulatedFipe = state.fipeSimulationKey === bidSimulationKey ? state.fipeSimulationFipe : null;
    const simulation = getBidSimulationValues(actualBid, simulatedBid, actualFipe, baseFeeEstimate, marketAnalysis, simulatedFipe);
    const bid = simulation.bid;
    const fipe = simulation.fipe;
    const feeEstimate = simulation.feeEstimate;
    const total = simulation.total;
    const totalFipePercent = simulation.totalFipePercent;
    const margin = simulation.margin;
    const isBidSimulated = simulation.isSimulated;
    const isFipeSimulated = simulation.isFipeSimulated;
    const simulationDraft = state.bidSimulationKey === bidSimulationKey && state.bidSimulationDraft != null
      ? state.bidSimulationDraft
      : actualBid != null ? Math.round(actualBid).toLocaleString("pt-BR") : "";
    const fipeSimulationDraft = state.fipeSimulationKey === bidSimulationKey && state.fipeSimulationDraft != null
      ? state.fipeSimulationDraft
      : actualFipe != null ? Math.round(actualFipe).toLocaleString("pt-BR") : "";
    const realAverageValue = numberOrNull(marketAnalysis?.averageValue);
    const realConditionalValue = numberOrNull(marketAnalysis?.conditionalAverageValue);
    const averageSoldPct = realAverageValue != null ? calculateDecimalPercent(realAverageValue, fipe) : numberOrNull(marketAnalysis?.averagePct);
    const averageConditionalPct = realConditionalValue != null ? calculateDecimalPercent(realConditionalValue, fipe) : numberOrNull(marketAnalysis?.conditionalAveragePct);
    const averageSoldValue = realAverageValue ?? (averageSoldPct != null && fipe != null ? Math.round(fipe * averageSoldPct / 100) : null);
    const averageConditionalValue = realConditionalValue ?? (averageConditionalPct != null && fipe != null ? Math.round(fipe * averageConditionalPct / 100) : null);
    const status = getStatusPresentation(event.saleStatus);
    const matched = state.assistant?.matched === true;
    const fipeReferenceDescription = usesDatabaseFipe
      ? [fipeReference.brand, fipeReference.model, fipeReference.year].filter(Boolean).join(" · ")
      : null;
    const fipeReferenceTitle = usesDatabaseFipe
      ? `FIPE obtida da base a partir de ${fipeReferenceDescription || "um veículo compatível"}. ${fipeReference.source ? `Fonte: ${fipeReference.source}. ` : ""}${fipeReference.checkedAt ? `Observada em ${new Date(fipeReference.checkedAt).toLocaleDateString("pt-BR")}. ` : ""}${fipeReference.sampleSize ? `${fipeReference.sampleSize} registro(s) compatível(is). ` : ""}Correspondência não exata; usada somente nesta análise e não salva como FIPE deste lote.`
      : null;
    const favorite = getFavoriteLot(event);
    const marketComparison = simulation.marketComparison;
    const marketStatus = marketComparison.status;
    const averageSoldTotalValue = numberOrNull(marketComparison.historicalTotalValue);
    const averageConditionalFeeEstimate = averageConditionalValue != null
      ? buildReactiveFeeEstimate(baseFeeEstimate, averageConditionalValue)
      : null;
    const averageConditionalTotalValue = numberOrNull(averageConditionalFeeEstimate?.total);
    const averageSoldTotalPct = calculateDecimalPercent(averageSoldTotalValue, fipe);
    const assistantMessage = state.assistantLoading
      ? '<div class="clp-assistant-loading">Consultando histórico e indicadores...</div>'
      : state.assistantError
        ? `<div class="clp-assistant-error">${escapeHtml(state.assistantError)}</div>`
        : "";
    const sourceBreakdownOpen = state.summary.querySelector(".clp-market-sources")?.open === true;
    const sourceBreakdownHtml = Array.isArray(marketAnalysis?.sourceBreakdown) && marketAnalysis.sourceBreakdown.length
      ? `<details class="clp-market-sources"${sourceBreakdownOpen ? " open" : ""}><summary>Por leiloeiro · mesma amostra</summary><ul>${marketAnalysis.sourceBreakdown.map(source => `<li><span>${escapeHtml(source.sourceLabel)} · ${escapeHtml(source.sampleSize)} ${source.sampleSize === 1 ? "venda" : "vendas"}</span><strong>${escapeHtml(formatMoneyValue(source.averageValue))}</strong></li>`).join("")}</ul></details>`
      : "";
    const analysisContent = marketAnalysis
      ? `
        <div class="clp-ai-card" data-status="${escapeHtml(marketStatus ?? "neutral")}">
          <div class="clp-ai-heading">
            <span>ANÁLISE IA</span>
          </div>
          <div class="clp-ai-copy">${escapeHtml(marketComparison.statusLabel)}</div>
          <div class="clp-ai-meta">
            <section class="clp-ai-section">
              <div class="clp-ai-grid">
                <h4>Média</h4>
                <div title="Média das vendas compatíveis de todas as fontes"><span>Venda</span><strong>${escapeHtml(formatMoneyValue(averageSoldValue))}</strong><p>c/ taxas: ${escapeHtml(formatMoneyValue(averageSoldTotalValue))}</p></div>
                <div title="${escapeHtml(averageConditionalPct != null ? `${averageConditionalPct}% da FIPE` : "Sem amostra condicional")}"><span>Condicional</span><strong>${escapeHtml(formatMoneyValue(averageConditionalValue))}</strong><p>c/ taxas: ${escapeHtml(formatMoneyValue(averageConditionalTotalValue))}</p></div>
                <div title="Percentual da venda média sobre a FIPE"><span>FIPE</span><strong>${escapeHtml(formatPercentageValue(averageSoldPct))}</strong><p>c/ taxas: ${escapeHtml(formatPercentageValue(averageSoldTotalPct))}</p></div>
              </div>
            </section>
            ${sourceBreakdownHtml}
            <span class="clp-ai-sample">${escapeHtml(numberOrNull(marketAnalysis.sampleSize) != null ? `${marketAnalysis.sampleSize} ${marketAnalysis.sampleSize === 1 ? "venda (última referência)" : "vendas"}` : "sem amostra")}${typeof marketAnalysis.basisLabel === "string" && marketAnalysis.basisLabel ? ` · ${escapeHtml(marketAnalysis.basisLabel)}` : ""}</span>
          </div>
        </div>
      `
      : !state.assistantLoading && fipe != null
        ? '<div class="clp-ai-empty">Histórico insuficiente para calcular o lance recomendado.</div>'
        : assistantMessage;
    const analysisHtml = analysisContent ? `<div class="clp-ai-slot">${analysisContent}</div>` : "";
    const changeNotice = state.lotChangeNotice?.length
      ? `<div class="clp-change-notice"><strong>Há mudanças na página</strong><span>${escapeHtml(state.lotChangeNotice.join(" · "))}</span><button type="button" data-role="lot-change-review">Conferir antes de salvar</button></div>`
      : "";

    state.summary.dataset.favorite = String(Boolean(favorite));

    state.summary.innerHTML = `
      <div class="clp-vehicle-head">
        <div class="clp-vehicle-identity">
          ${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="" data-clp-vehicle-image>` : ""}
          <div class="clp-vehicle-title">
            <span class="clp-eyebrow">${escapeHtml(adapter.label)} · lote ${escapeHtml(event.lot ?? event.code ?? "-")}</span>
            <strong>${escapeHtml(title)}</strong>
            ${subtitle ? `<small>${escapeHtml(subtitle)}</small>` : ""}
          </div>
        </div>
        <div class="clp-vehicle-actions">
          <span class="clp-status-badge" data-status="${escapeHtml(status.key)}" title="${escapeHtml(event.message ?? status.label)}">${escapeHtml(status.label)}</span>
          <label class="clp-whatsapp-optin" title="Enviar o resultado final deste lote pelo WhatsApp">
            <span>WhatsApp</span>
            <input type="checkbox" data-role="whatsapp-optin" aria-label="Enviar o resultado final deste lote no WhatsApp">
          </label>
        </div>
      </div>
      <div class="clp-tags">
        ${year ? `<span>${escapeHtml(year)}</span>` : ""}
        ${(assistantVehicle?.damage ?? event.damage) ? `<span>${escapeHtml(assistantVehicle?.damage ?? event.damage)}</span>` : ""}
        ${event.category ? `<span>${escapeHtml(event.category)}</span>` : ""}
        ${favorite ? '<span class="clp-favorite-tag">⭐ Favorito</span>' : ""}
        ${matched ? '<span class="clp-match-tag">Base encontrada</span>' : ""}
        ${usesDatabaseFipe ? `<span class="clp-fipe-reference-tag" title="FIPE reaproveitada de um veículo compatível; não altera o cadastro deste lote.">FIPE de referência</span>` : ""}
      </div>
      <div class="clp-metrics">
        <div class="clp-bid-metric" data-simulated="${String(isBidSimulated)}">
          <span>${isBidSimulated ? "Lance simulado" : "Lance atual"}</span>
          <label class="clp-bid-editor" title="Clique para simular outro valor de lance">
            <span aria-hidden="true">R$</span>
            <input type="text" inputmode="numeric" autocomplete="off" data-role="bid-simulator" value="${escapeHtml(simulationDraft)}" aria-label="Simular valor do lance">
          </label>
          <div class="clp-metric-reference" title="Valor máximo pela média histórica"><span>${marketAnalysis?.sampleSize === 1 ? "Última R$" : "Média R$"}</span><strong>${escapeHtml(formatMoneyNumber(marketComparison.historicalSaleValue))}</strong></div>
          ${isBidSimulated ? `<small>Real: ${escapeHtml(formatMoneyValue(actualBid))} · recarregue para restaurar</small>` : ""}
        </div>
        <div class="clp-margin-metric" data-negative="${String(margin != null && margin < 0)}" data-simulated="${String(isFipeSimulated)}" title="Margem calculada pela FIPE menos o total com taxas">
          <span>Margem</span>
          <div class="clp-margin-value"><strong>${escapeHtml(formatMarginValue(margin))}</strong><small>c/ taxas</small></div>
          <label class="clp-fipe-editor" title="Edite para simular; use Salvar lote para cadastrar esta FIPE">
            <span aria-hidden="true">FIPE</span>
            <input type="text" inputmode="numeric" autocomplete="off" data-role="fipe-simulator" value="${escapeHtml(fipeSimulationDraft)}" aria-label="Simular valor da FIPE">
            ${fipeReferenceTitle ? `<span class="clp-fipe-info" role="img" aria-label="${escapeHtml(fipeReferenceTitle)}" title="${escapeHtml(fipeReferenceTitle)}">i</span>` : ""}
          </label>
          ${isFipeSimulated ? `<small><button type="button" class="clp-fipe-save" data-role="save-fipe" ${state.saveCurrentLoading || state.savingSignature || state.recaptureLoading ? "disabled" : ""} title="FIPE em simulação. Salvar esta FIPE no lote; o lance simulado não será salvo">${state.saveCurrentLoading ? "Salvando…" : "Salvar FIPE"}</button></small>` : ""}
        </div>
        <div class="clp-total-percent-metric">
          <span>% da FIPE</span>
          <div class="clp-percent-value"><strong>${totalFipePercent != null ? `${escapeHtml(totalFipePercent)}%` : "—"}</strong><small>total</small></div>
          <div class="clp-metric-reference" title="${escapeHtml(getFeeEstimateTooltip(feeEstimate))}"><span>Valor total</span><strong>${escapeHtml(formatMoneyValue(total))}</strong></div>
        </div>
      </div>
      ${analysisHtml}
      ${changeNotice}
      <div class="clp-details">
        ${event.consignor ? `<span><b>Comitente</b><button type="button" class="clp-detail-copy" data-role="copy-detail" data-copy-label="Comitente" data-copy-value="${escapeHtml(event.consignor)}" title="Clique para copiar: ${escapeHtml(event.consignor)}" aria-label="Copiar comitente ${escapeHtml(event.consignor)}">${escapeHtml(event.consignor)}</button></span>` : ""}
        ${event.yard ? `<span><b>Pátio</b><button type="button" class="clp-detail-copy" data-role="copy-detail" data-copy-label="Pátio" data-copy-value="${escapeHtml(event.yard)}" title="Clique para copiar: ${escapeHtml(event.yard)}" aria-label="Copiar pátio ${escapeHtml(event.yard)}">${escapeHtml(event.yard)}</button></span>` : ""}
        ${event.condition ? `<span><b>Condição</b>${escapeHtml(event.condition)}</span>` : ""}
        ${event.chassisRaw ? `<span><b>Chassi</b>${escapeHtml(event.chassisRaw)}</span>` : ""}
      </div>
    `;

    renderWhatsappOptIn(event);

    const vehicleImage = state.summary.querySelector("[data-clp-vehicle-image]");
    if (vehicleImage) {
      vehicleImage.addEventListener("error", () => {
        const fallbackUrl = isSodreLotPage()
          ? buildSodreDetailPreviewEvent().imageUrl
          : findImageUrl();
        if (fallbackUrl && fallbackUrl !== imageUrl) {
          vehicleImage.setAttribute("src", fallbackUrl);
          return;
        }

        vehicleImage.remove();
      });
    }

    renderSaveSignal(event);
    renderSaveCurrentButton();
    renderRefreshButton();
    applyPanelPosition();
  }

  async function copyDetailValue(target) {
    const value = target?.getAttribute("data-copy-value") ?? "";
    if (!value) return;

    try {
      await navigator.clipboard.writeText(value);
    }
    catch {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }

    target.dataset.copied = "true";
    target.title = `${target.getAttribute("data-copy-label") ?? "Valor"} copiado`;
    window.setTimeout(() => {
      if (target.isConnected) {
        target.dataset.copied = "false";
        target.title = `Clique para copiar: ${value}`;
      }
    }, 1200);
  }

  function getAuctionSessionKey(event) {
    if (!isRecord(event)) return null;
    const source = (normalizeText(event.source) ?? getActiveAdapter().source).toLowerCase();
    const auctionId = normalizeText(event.auctionId);
    if (auctionId) return `${source}:${auctionId.toLowerCase()}`;
    const day = new Date().toISOString().slice(0, 10);
    let pathname = "";
    try {
      pathname = location.pathname ?? new URL(location.href).pathname;
    }
    catch {
      pathname = "";
    }
    const room = pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 80) || "room";
    return `${source}:live:${day}:${room}`;
  }

  async function toggleAuditPanel() {
    if (!state.auditPanel) return;
    const opening = state.auditPanel.hidden;
    state.auditPanel.hidden = !opening;
    if (opening) {
      if (state.ignoredPanel) state.ignoredPanel.hidden = true;
      if (state.settingsPanel) state.settingsPanel.hidden = true;
      await refreshAuditLog();
    }
  }

  function closeAuditPanel() {
    if (state.auditPanel) state.auditPanel.hidden = true;
  }

  async function refreshAuditLog(message = "") {
    const sessionKey = getAuctionSessionKey(getCurrentPreviewEvent());
    if (!sessionKey) {
      if (state.auditStatus) state.auditStatus.textContent = "Aguardando identificação do número do leilão.";
      if (state.auditList) state.auditList.innerHTML = "";
      return [];
    }
    const response = await sendRuntimeMessage({ type: "LIVE_AUCTION_LOG_LIST", sessionKey });
    const events = (Array.isArray(response?.body?.events) ? response.body.events : [])
      .filter((event) => isSystemAuctionMessage(event?.rawText));
    const pending = events.filter((event) => event.syncStatus !== "synced").length;
    if (state.auditStatus) state.auditStatus.textContent = message || `${events.length} mensagem(ns) · ${pending} pendente(s) de sync`;
    if (state.auditList) {
      state.auditList.innerHTML = events.length
        ? events.slice().reverse().map((event) => `
          <article class="clp-audit-item">
            <span>${escapeHtml(formatAuditTime(event.observedAt))} · ${escapeHtml(event.kind ?? "message_unclassified")} · lote ${escapeHtml(event.lot ?? "—")}</span>
            <p>${escapeHtml(event.rawText ?? "")}</p>
            <small data-sync="${escapeHtml(event.syncStatus ?? "pending")}">${escapeHtml(event.syncStatus === "synced" ? "Sincronizado" : "Aguardando sync")}</small>
          </article>
        `).join("")
        : '<div class="clp-audit-empty">Nenhuma mensagem “Sistema:” capturada para este leilão.</div>';
    }
    return events;
  }

  async function syncAuditLog() {
    if (state.auditStatus) state.auditStatus.textContent = "Sincronizando mensagens…";
    const response = await sendRuntimeMessage({ type: "LIVE_AUCTION_LOG_SYNC" });
    const synced = Number(response?.body?.synced ?? 0);
    await refreshAuditLog(`${synced} mensagem(ns) sincronizada(s) agora.`);
  }

  async function exportAuditLog() {
    const sessionKey = getAuctionSessionKey(getCurrentPreviewEvent());
    const events = await refreshAuditLog();
    if (!sessionKey || !events.length) return;
    const lots = readLocalCaptureItems().filter((item) => getAuctionSessionKey(item) === sessionKey);
    const resultByLot = new Map();
    for (const event of events) {
      if (!event.lot || !["lot_sold", "lot_conditional", "lot_not_sold"].includes(event.kind)) continue;
      resultByLot.set(event.lot, {
        lot: event.lot,
        status: event.kind === "lot_sold" ? "sold" : event.kind === "lot_conditional" ? "conditional" : "not_sold",
        amount: numberOrNull(event.amount),
        eventId: event.eventId,
        observedAt: event.observedAt,
      });
    }
    const payload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      session: {
        sessionKey,
        source: getActiveAdapter().source,
        auctionId: normalizeText(getCurrentPreviewEvent()?.auctionId),
      },
      messages: events,
      lots,
      results: [...resultByLot.values()],
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `leilao-${sessionKey.replace(/[^a-z0-9-]+/gi, "-")}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function formatAuditTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function renderWhatsappOptIn(event) {
    state.whatsappOptIn = state.summary?.querySelector('[data-role="whatsapp-optin"]') ?? null;
    if (!(state.whatsappOptIn instanceof HTMLInputElement)) return;
    const optInKey = getWhatsappOptInKey(event);
    state.whatsappOptIn.disabled = !optInKey;
    state.whatsappOptIn.checked = optInKey ? readStoredBoolean(optInKey) : false;
  }

  // O envio ao WhatsApp é escolhido por lote: o próximo lote começa desmarcado.
  // A chave inclui o lote para que o resultado reconciliado depois da troca
  // (pelo chat) ainda respeite a escolha feita no lote correspondente.
  function getWhatsappOptInKey(event) {
    if (!isRecord(event)) return null;
    const sessionKey = getAuctionSessionKey(event);
    const lot = event.source === "copart"
      ? normalizeCopartLotIdentity(event.lot, event.code)
      : normalizeText(event.lot);
    const lotKey = lot ?? normalizeLotCode(event.code);
    if (!sessionKey || !lotKey) return null;
    return getStorageKey(`whatsapp:${sessionKey}:lot:${String(lotKey).toLowerCase()}`);
  }

  function getBidSimulationValues(actualBid, simulatedBid, actualFipe, baseFeeEstimate, marketAnalysis, simulatedFipe = null) {
    const normalizedActualBid = numberOrNull(actualBid);
    const normalizedSimulatedBid = numberOrNull(simulatedBid);
    const bid = normalizedSimulatedBid ?? normalizedActualBid;
    const feeEstimate = buildReactiveFeeEstimate(baseFeeEstimate, bid);
    const total = numberOrNull(feeEstimate?.total);
    const normalizedActualFipe = numberOrNull(actualFipe);
    const normalizedSimulatedFipe = numberOrNull(simulatedFipe);
    const fipe = normalizedSimulatedFipe ?? normalizedActualFipe;

    return {
      bid,
      fipe,
      isSimulated: normalizedSimulatedBid != null,
      isFipeSimulated: normalizedSimulatedFipe != null,
      feeEstimate,
      total,
      margin: fipe != null && total != null ? fipe - total : null,
      fipePercent: calculatePercent(bid, fipe),
      totalFipePercent: calculatePercent(total, fipe),
      marketComparison: getMarketComparison(bid, total, fipe, marketAnalysis, baseFeeEstimate),
    };
  }

  function getBidSimulationKey(event) {
    return getVehicleIdentityKey(event) ?? getAssistantSignature(event);
  }

  function parseBidSimulationValue(value) {
    const normalized = normalizeText(value);
    if (!normalized) return null;

    const integerPart = normalized.split(",")[0];
    const digits = integerPart.replace(/\D/g, "");
    if (!digits) return null;

    const bid = Number(digits);
    return Number.isFinite(bid) && bid > 0 ? Math.round(bid) : null;
  }

  function parseFipeSimulationValue(value) {
    return parseBidSimulationValue(value);
  }

  function resetBidSimulation() {
    state.bidSimulationKey = "";
    state.bidSimulationDraft = null;
    state.bidSimulationBid = null;
  }

  function resetFipeSimulation() {
    state.fipeSimulationKey = "";
    state.fipeSimulationDraft = null;
    state.fipeSimulationFipe = null;
  }

  function resetFinancialSimulation() {
    resetBidSimulation();
    resetFipeSimulation();
  }

  function getMarketComparison(bid, total, fipe, marketAnalysis, baseFeeEstimate) {
    const averagePct = numberOrNull(marketAnalysis?.averagePct);
    const historicalSaleValue = numberOrNull(marketAnalysis?.averageValue) ?? (averagePct != null && fipe != null
      ? Math.round(fipe * averagePct / 100)
      : numberOrNull(marketAnalysis?.maxTotal));
    const historicalFeeEstimate = buildReactiveFeeEstimate(baseFeeEstimate, historicalSaleValue);
    const historicalTotalValue = numberOrNull(historicalFeeEstimate?.total);
    const status = historicalSaleValue != null && bid != null
      ? bid <= historicalSaleValue ? "within" : "above"
      : null;
    const statusLabel = status === "within"
      ? bid === historicalSaleValue ? "Lance atual igual à média histórica" : "Lance atual abaixo da média histórica"
      : status === "above"
        ? "Lance atual acima da média histórica"
        : "Aguardando lance para comparar com o histórico";

    return {
      historicalSaleValue,
      historicalTotalValue,
      status,
      statusLabel,
      bidDifference: historicalSaleValue != null && bid != null ? historicalSaleValue - bid : null,
      totalDifference: historicalTotalValue != null && total != null ? total - historicalTotalValue : null,
    };
  }

  function renderSaveSignal(event) {
    if (!state.actionStatus) return;
    const decision = getSaveDecision(event);
    const message = state.localCaptureError ?? state.saveMessage ?? (decision.pending ? decision.reason : null);
    const text = message
      ? `${message}${state.savedCount > 0 ? ` · ${state.savedCount} salvo(s)` : ""}`
      : "";
    state.actionStatus.textContent = text;
    state.actionStatus.title = text;
    state.actionStatus.hidden = !text;
  }

  function updateLotChangeNotice(event) {
    if (!isIndividualLotPage()) return;

    const capture = findLocalCapture(event);
    const previous = capture ? getIgnoredStoredEvent(capture) : null;
    if (!previous) {
      state.lotChangeNotice = null;
      return;
    }

    const labels = {
      bidRaw: "lance",
      saleStatus: "resultado",
      message: "mensagem",
      imageUrl: "imagem",
      condition: "condição",
      damage: "monta",
      consignor: "comitente",
      fipeRaw: "FIPE",
    };
    state.lotChangeNotice = Object.keys(labels).filter((field) => {
      const oldValue = normalizeText(previous[field]);
      const newValue = normalizeText(event[field]);
      return oldValue !== newValue;
    }).map((field) => labels[field]);
  }

  function reviewCurrentLotChanges() {
    const event = getCurrentPreviewEvent();
    const item = findLocalCapture(event);
    if (!item) {
      state.saveMessage = "Nenhuma captura anterior encontrada para comparar";
      renderSummary(event);
      return;
    }

    showIgnoredDetails({
      getAttribute: (name) => name === "data-id" ? String(item._id ?? "") : null,
    });
  }

  function scheduleAssistantRefresh(event, options = {}) {
    if (!state.authenticated) return;
    const signature = getAssistantSignature(event);
    if (!signature || !event.brand || !event.model || event.captureReady === false) {
      if (signature && !state.assistant && !state.assistantLoading) {
        state.assistantLoading = true;
        renderSummary(event);
      }
      return;
    }
    scheduleFeeEstimateRefresh(event);
    if (!options.force && signature === state.assistantSignature && state.assistant) return;
    if (!options.force && signature === state.assistantPendingSignature) return;
    if (!options.force && state.assistantFailure?.signature === signature && Date.now() < state.assistantFailure.retryAt) return;

    if (state.assistantTimer) window.clearTimeout(state.assistantTimer);
    state.assistantTimer = null;
    if (options.force) {
      state.assistantCache.delete(signature);
      state.assistantRequests.delete(signature);
    }
    const cached = state.assistantCache.get(signature);
    if (cached) {
      state.assistantRequestId += 1;
      applyAssistantResponse(event, signature, cached);
      return;
    }

    const requestId = ++state.assistantRequestId;
    state.assistantPendingSignature = signature;
    if (signature !== state.assistantSignature || options.force) {
      state.assistant = null;
      state.assistantError = null;
      state.assistantLoading = true;
      renderSummary(event);
    }

    const delay = options.immediate ? 0 : 500;
    state.assistantTimer = window.setTimeout(() => {
      state.assistantTimer = null;
      const latest = getCurrentPreviewEvent();
      if (signature !== getAssistantSignature(latest) || latest.captureReady === false || !latest.brand || !latest.model) {
        if (requestId === state.assistantRequestId) state.assistantPendingSignature = "";
        return;
      }
      void refreshAssistant(latest, signature, requestId);
    }, delay);
  }

  async function refreshAssistant(event, signature, requestId) {
    if (!state.authenticated) return;
    state.assistantLoading = true;
    state.assistantError = null;
    renderSummary(event);

    let request = state.assistantRequests.get(signature);
    if (!request) {
      request = {
        feeSignature: getFeeEstimateSignature(event),
        promise: requestLocalApi("/api/vehicles/live-assistant", {
          method: "POST",
          body: { ...event, captureContext: isIndividualLotPage() ? "vehicle_detail" : "live_room", allowDatabaseFipeReference: true },
        }).catch(() => ({ ok: false, body: { message: "Não foi possível consultar a base." } })),
      };
      state.assistantRequests.set(signature, request);
    }
    const response = await request.promise;
    const result = { body: response.body, feeSignature: request.feeSignature };
    if (state.assistantRequests.get(signature) === request) {
      state.assistantRequests.delete(signature);
      if (response.ok && isRecord(response.body)) {
        if (state.assistantCache.size >= 200) state.assistantCache.delete(state.assistantCache.keys().next().value);
        state.assistantCache.set(signature, result);
      }
    }

    if (!state.authenticated || requestId !== state.assistantRequestId || signature !== getAssistantSignature(getCurrentPreviewEvent())) return;

    state.assistantLoading = false;
    state.assistantPendingSignature = "";
    if (!response.ok || !isRecord(response.body)) {
      state.assistant = null;
      state.assistantFailure = { signature, retryAt: Date.now() + 15000 };
      state.assistantError = getApiErrorMessage(response.body) ?? "Não foi possível consultar a base.";
      renderSummary(getCurrentPreviewEvent());
      return;
    }

    applyAssistantResponse(event, signature, result);
  }

  function applyAssistantResponse(event, signature, result) {
    state.assistant = result.body;
    state.assistantSignature = signature;
    state.assistantFeeSignature = result.feeSignature;
    state.assistantPendingSignature = "";
    state.assistantLoading = false;
    state.assistantError = null;
    state.assistantFailure = null;
    registerFavoriteLot(event, result.body.favorite);

    const assistantVehicle = isRecord(result.body.vehicle) ? result.body.vehicle : null;
    rememberPestanaIdentity(event, assistantVehicle?.url);
    rememberFreitasYard(event, assistantVehicle?.yard);
    const assistantFipe = numberOrNull(assistantVehicle?.fipe);
    const currentEvent = getCurrentPreviewEvent();
    const usesDatabaseFipe = assistantVehicle?.fipeOrigin === "database_reference";
    if (assistantFipe != null && numberOrNull(currentEvent.fipe) == null && !usesDatabaseFipe) {
      setFipeOverride(currentEvent, assistantFipe, formatMoneyValue(assistantFipe));
      const eventWithFipe = applyFipeOverride(currentEvent);
      state.preview.textContent = JSON.stringify(eventWithFipe, null, 2);
      state.lastSignature = getEventSignature(eventWithFipe);
      renderSummary(eventWithFipe);
      return;
    }

    renderSummary(currentEvent);
  }

  function getFeeEstimateSignature(event) {
    return JSON.stringify({
      vehicleKey: getAnalysisLotKey(event),
      source: event.source,
      brand: event.brand,
      model: event.model,
      description: event.description,
      damage: event.damage,
      publishedFees: event.publishedFees,
    });
  }

  function getCurrentFeeEstimate(event) {
    return state.feeEstimateContext?.signature === getFeeEstimateSignature(event)
      ? state.feeEstimateContext.estimate
      : null;
  }

  function scheduleFeeEstimateRefresh(event) {
    if (!getAnalysisLotKey(event) || event.captureReady === false || !(numberOrNull(event.bid) > 0)) return;
    if (usesPublishedFees(event.source) && !isRecord(event.publishedFees)) return;
    const signature = getFeeEstimateSignature(event);
    if (signature === state.feeEstimateSignature) return;
    state.feeEstimateSignature = signature;
    const requestId = ++state.feeEstimateRequestId;
    void refreshFeeEstimate(event, signature, requestId);
  }

  async function refreshFeeEstimate(event, signature, requestId) {
    const response = await requestLocalApi("/api/vehicles/live-assistant", {
      method: "POST",
      body: { ...event, feesOnly: true },
    });
    if (requestId !== state.feeEstimateRequestId
      || signature !== getFeeEstimateSignature(getCurrentPreviewEvent())) return;
    const estimate = response.ok && isRecord(response.body?.metrics?.feeEstimate)
      ? response.body.metrics.feeEstimate
      : null;
    if (!estimate) {
      state.feeEstimateSignature = "";
      return;
    }
    state.feeEstimateContext = { signature, estimate };
    renderSummary(getCurrentPreviewEvent());
  }

  function getAssistantSignature(event) {
    return getAnalysisLotKey(event) ?? "";
  }

  function getAnalysisLotKey(event) {
    if (!isRecord(event)) return null;
    const source = normalizeText(event.source) ?? getActiveAdapter().source;
    const auctionId = normalizeText(event.auctionId), lot = normalizeText(event.lot), code = normalizeLotCode(event.code);
    // Na sala, código/link podem chegar depois da análise. Leilão + lote já identificam o bem.
    if (!isIndividualLotPage() && auctionId && lot) return `${source}:auction:${auctionId}:lot:${lot}`;
    if (code) return `${source}:code:${code}`;
    if (auctionId && lot) return `${source}:auction:${auctionId}:lot:${lot}`;
    const url = normalizeText(event.vehicleUrl);
    return url ? `${source}:url:${url}` : null;
  }

  function registerFavoriteLot(event, favorite) {
    const key = getDecisionKey(event);
    if (!key) return;

    if (!isRecord(favorite) || favorite.isFavorite !== true) {
      state.favoriteLots.delete(key);
      return;
    }

    state.favoriteLots.set(key, {
      count: numberOrNull(favorite.count) ?? 1,
      opportunityId: typeof favorite.opportunityId === "string" ? favorite.opportunityId : null,
    });
    if (state.favoriteSoundKeys.has(key)) return;

    state.favoriteSoundKeys.add(key);
    logCollector("favorito_identificado", event, { opportunityId: favorite.opportunityId ?? null });
    playFavoriteSound();
  }

  function getFavoriteLot(event) {
    const key = getDecisionKey(event);
    return key ? state.favoriteLots.get(key) ?? null : null;
  }

  function unlockAudioFromUserGesture(event) {
    if (event?.isTrusted !== true) return false;
    const audioContext = getAudioContext(true);
    if (!audioContext) return false;
    if (audioContext.state === "running") {
      if (state.pendingFavoriteSound) playFavoriteSound();
      return true;
    }

    // O navegador pode exigir outra interação. A falha do áudio não deve
    // interromper a coleta nem aparecer como erro da extensão.
    void Promise.resolve()
      .then(() => audioContext.resume())
      .then(() => {
        if (audioContext.state === "running" && state.pendingFavoriteSound) playFavoriteSound();
      })
      .catch(() => undefined);
    return true;
  }

  function getAudioContext(allowCreate = false) {
    if (state.audioContext) return state.audioContext;
    if (!allowCreate) return null;

    const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (typeof AudioContextClass !== "function") return null;

    try {
      state.audioContext = new AudioContextClass();
      return state.audioContext;
    }
    catch {
      return null;
    }
  }

  function playFavoriteSound() {
    const audioContext = getAudioContext(false);
    if (!audioContext || audioContext.state !== "running") {
      state.pendingFavoriteSound = true;
      return;
    }
    state.pendingFavoriteSound = false;

    // Arpejo ascendente repetido: diferente de qualquer som da página do leiloeiro.
    const notes = [
      { frequency: 659.25, duration: 0.1, gain: 0.1 },
      { frequency: 880, duration: 0.1, gain: 0.11 },
      { frequency: 1318.5, duration: 0.22, gain: 0.12 },
    ];
    playSoundSequence([...notes, { frequency: 0, duration: 0.12, gain: 0 }, ...notes]);
  }

  function playSoundSequence(notes) {
    const audioContext = state.audioContext;
    if (!audioContext || audioContext.state !== "running") return;

    let startAt = audioContext.currentTime + 0.015;
    for (const note of notes) {
      const endAt = startAt + note.duration;
      if (note.frequency > 0 && note.gain > 0) {
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(note.frequency, startAt);
        gainNode.gain.setValueAtTime(0.0001, startAt);
        gainNode.gain.exponentialRampToValueAtTime(note.gain, startAt + 0.018);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, endAt);
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        oscillator.start(startAt);
        oscillator.stop(endAt + 0.02);
      }
      startAt = endAt + 0.035;
    }
  }

  function setFipeOverride(event, fipe, fipeRaw, manual = false) {
    const key = getDecisionKey(event);
    if (!key) return;
    state.fipeOverrides.set(key, {
      fipe,
      fipeRaw: fipeRaw || formatMoneyValue(fipe),
      vehicleKey: getVehicleIdentityKey(event),
      manual,
    });
  }

  function applyFipeOverride(event) {
    const key = getDecisionKey(event);
    let override = key ? state.fipeOverrides.get(key) : null;
    if (!override && key) {
      const capture = findLocalCapture(event);
      const saved = isRecord(capture?.lastEvent) ? capture.lastEvent : capture;
      if (saved?.fipeManual === true && numberOrNull(saved.fipe) > 0
        && ["saved", "saved-pending", "sync-pending"].includes(capture?.saveStatus)
        && getVehicleIdentityKey(saved) === getVehicleIdentityKey(event)) {
        override = { fipe: saved.fipe, fipeRaw: saved.fipeRaw, manual: true, vehicleKey: getVehicleIdentityKey(event) };
        state.fipeOverrides.set(key, override);
      }
    }
    if (!override) return event;
    if (override.vehicleKey && override.vehicleKey !== getVehicleIdentityKey(event)) {
      state.fipeOverrides.delete(key);
      return event;
    }

    return {
      ...event,
      fipe: override.fipe,
      fipeRaw: override.fipeRaw,
      fipePercent: calculatePercent(numberOrNull(event.bid), override.fipe),
      ...(override.manual ? { fipeManual: true } : {}),
    };
  }

  function toggleActive() {
    if (!isAdminSession()) return;
    if (isIndividualLotPage()) {
      state.active = false;
      state.resumeActiveAfterAuth = false;
      writeStoredBoolean(getStorageKey("active"), false);
      renderActiveButton();
      stopActiveLoop();
      stopPendingFinalWatcher();
      state.status.textContent = "Conferência manual";
      state.saveMessage = "Página individual: confira e atualize somente pelo botão";
      renderSummary(getCurrentPreviewEvent());
      return;
    }

    state.active = !state.active;
    state.resumeActiveAfterAuth = state.active;
    writeStoredBoolean(getStorageKey("active"), state.active);
    renderActiveButton();

    if (state.active) {
      state.saveMessage = "Salvará quando identificar o resultado final";
      startActiveLoop();
      state.status.textContent = "Ativo";
      renderSummary(getCurrentPreviewEvent());
      return;
    }

    stopActiveLoop();
    state.saveMessage = null;
    state.savingSignature = "";
    state.status.textContent = "Inativo";
    renderSummary(getCurrentPreviewEvent());
  }

  function startActiveLoop() {
    if (!state.authenticated || isIndividualLotPage()) return;
    stopActiveLoop();
    stopPendingFinalWatcher();
    ensureSodreSynchronization();
    installInitialObserver();
    void refreshPreview({ forceRender: true }).then(() => {
      installActiveObservers();
    });

    state.activeTimer = window.setInterval(() => {
      if (!state.active) return;
      installActiveObservers();
      void refreshPreview();
    }, getActiveIntervalMs());

    state.activeWatchdogTimer = window.setInterval(() => {
      if (!state.active) return;

      if (state.root && !document.documentElement.contains(state.root)) {
        document.documentElement.appendChild(state.root);
      }

      if (state.activeObservers.length === 0) installActiveObservers();
      void refreshPreview();
    }, Math.max(5000, getActiveIntervalMs() * 2));
  }

  function stopActiveLoop() {
    if (state.activeTimer) window.clearInterval(state.activeTimer);
    if (state.activeDebounceTimer) window.clearTimeout(state.activeDebounceTimer);
    if (state.activeWatchdogTimer) window.clearInterval(state.activeWatchdogTimer);

    state.activeTimer = null;
    state.activeDebounceTimer = null;
    state.activeWatchdogTimer = null;
    state.lastSodreSyncAttemptAt = 0;
    if (state.copartDetailSettleTimer) window.clearTimeout(state.copartDetailSettleTimer);
    state.copartDetailSettleTimer = null;
    state.copartDetailSettleAttempts = 0;
    state.copartDetailSettleKey = "";
    state.copartLiveIdentityKey = "";
    state.copartLiveIdentityReads = 0;
    state.copartLiveIdentityChangedAt = 0;
    disconnectActiveObservers();
  }

  function hasPendingFinalCaptures() {
    return readLocalCaptureItems().some((item) => item?.pendingFinalUpdate && getIgnoredStoredEvent(item));
  }

  function startPendingFinalWatcher() {
    if (!isCopartLotPage() || state.pendingFinalTimer || state.active) return;

    state.pendingFinalTimer = window.setInterval(() => {
      if (!hasPendingFinalCaptures()) {
        stopPendingFinalWatcher();
        return;
      }
      if (document.hidden) return;
      void refreshPreview();
    }, PENDING_FINAL_INTERVAL_MS);
  }

  function startDetailPreviewWatcher() {
    if (state.detailPreviewTimer || !isIndividualLotPage()) return;
    state.detailPreviewTimer = window.setInterval(() => {
      if (!state.authenticated || document.hidden || !isIndividualLotPage()) return;
      void refreshPreview({ skipSave: true });
    }, 2500);
  }

  function stopPendingFinalWatcher() {
    if (state.pendingFinalTimer) window.clearInterval(state.pendingFinalTimer);
    state.pendingFinalTimer = null;
  }

  function ensureSodreSynchronization() {
    if (!state.active || getActiveAdapter().id !== "sodre" || document.hidden) return false;

    const syncButton = document.querySelector("#sincronizar");
    if (!(syncButton instanceof HTMLElement) || syncButton.classList.contains("ativo")) return false;

    const now = Date.now();
    if (now - state.lastSodreSyncAttemptAt < SODRE_SYNC_RETRY_MS) return false;

    state.lastSodreSyncAttemptAt = now;
    console.info("[live-auction-collector] ressincronizando_sodre", {
      at: new Date(now).toISOString(),
    });
    syncButton.click();
    return true;
  }

  function installActiveObservers() {
    disconnectActiveObservers();

    for (const target of getObserverTargets().slice(0, 30)) {
      const observer = new MutationObserver(() => {
        scheduleActiveRefresh();
      });

      observer.observe(target, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      });

      state.activeObservers.push(observer);
    }
  }

  function installChatAuditObservers() {
    for (const observer of state.chatAuditObservers) observer.disconnect();
    state.chatAuditObservers = [];
    const roots = getScopedRoots([
      ".chat-container",
      ".chat-bidding-container",
      "#chatMessageContainer",
      "colibri-auctions-g2-bidding-tool-chat",
      "#evo-transmissao-anunciohistorico",
    ]);
    const targets = roots.length ? roots : [document.body ?? document.documentElement].filter(Boolean);
    for (const target of targets.slice(0, 12)) {
      const observer = new MutationObserver(() => scheduleChatAuditCapture());
      observer.observe(target, { childList: true, subtree: true, characterData: true });
      state.chatAuditObservers.push(observer);
    }
  }

  function scheduleChatAuditCapture() {
    if (!state.authenticated) return;
    if (state.chatAuditTimer) window.clearTimeout(state.chatAuditTimer);
    state.chatAuditTimer = window.setTimeout(() => {
      state.chatAuditTimer = null;
      void captureChatAuditMessages();
    }, 120);
  }

  async function captureChatAuditMessages() {
    if (!state.authenticated || !canSendRuntimeMessage()) return 0;
    if (state.chatAuditCapturing) return 0;
    state.chatAuditCapturing = true;
    try {
      return await captureChatAuditMessagesOnce();
    }
    finally {
      state.chatAuditCapturing = false;
    }
  }

  async function captureChatAuditMessagesOnce() {
    const currentSnapshot = getCurrentPreviewEvent();
    const snapshot = currentSnapshot?.auctionId || currentSnapshot?.lot
      ? currentSnapshot
      : buildPreviewEvent();
    const source = normalizeText(snapshot.source) ?? getActiveAdapter().source;
    const auctionId = normalizeText(snapshot.auctionId);
    const sessionKey = getAuctionSessionKey({ ...snapshot, source })
      ?? `${source}:live:${new Date().toISOString().slice(0, 10)}:room`;
    if (state.chatAuditSessionKey !== sessionKey) {
      state.chatAuditSessionKey = sessionKey;
      state.chatAuditSeen.clear();
      state.chatAuditSequence = 0;
    }

    const occurrences = new Map();
    const pending = [];
    const queuedSeen = new Set();
    let contextualLot = null;
    for (const element of getChatAuditMessageElements()) {
      const rawText = normalizeText(element.textContent);
      if (!isSystemAuctionMessage(rawText)) continue;
      const auditEvent = buildChatAuditEvent({
        snapshot,
        sessionKey,
        source,
        auctionId,
        rawText,
        dedupeKey: null,
        sequence: state.chatAuditSequence + 1,
        contextLot: contextualLot,
      });
      if (auditEvent.lot) contextualLot = auditEvent.lot;
      // O chat da Copart recomeça a cada lote: textos comuns ("Novo lance de
      // R$ 11.000,00", "Incremento alterado…") repetem entre lotes e, contados só
      // pela ocorrência na tela, reaproveitavam a chave de um lote anterior e eram
      // descartados como já vistos. A ocorrência passa a ser contada por lote.
      const occurrenceKey = `${auditEvent.lot ?? "sem-lote"}|${rawText}`;
      const occurrence = (occurrences.get(occurrenceKey) ?? 0) + 1;
      occurrences.set(occurrenceKey, occurrence);
      const nativeId = normalizeText(
        element.getAttribute("data-message-id")
        ?? element.getAttribute("data-id")
        ?? element.id,
      );
      const dedupeKey = nativeId
        ? `id:${nativeId}`
        : `text:lot:${auditEvent.lot ?? "sem-lote"}:${rawText}:occurrence:${occurrence}`;
      auditEvent.dedupeKey = dedupeKey;
      const seenKey = `${sessionKey}:${dedupeKey}`;
      if (state.chatAuditSeen.has(seenKey) || queuedSeen.has(seenKey)) continue;
      queuedSeen.add(seenKey);
      state.chatAuditSequence += 1;
      auditEvent.sequence = state.chatAuditSequence;
      pending.push({ event: auditEvent, seenKey });
    }
    if (!pending.length) return 0;
    let stored = 0;
    for (let index = 0; index < pending.length; index += 100) {
      const chunk = pending.slice(index, index + 100);
      const response = await sendRuntimeMessage({ type: "LIVE_AUCTION_LOG_EVENTS", events: chunk.map(item => item.event) });
      if (response?.ok !== true) break;
      for (const item of chunk) state.chatAuditSeen.add(item.seenKey);
      stored += Number(response?.body?.stored ?? 0);
    }
    return stored;
  }

  function getChatAuditMessageElements() {
    const elements = [];
    for (const root of getScopedRoots([
      ".chat-container",
      ".chat-bidding-container",
      "#chatMessageContainer",
      "colibri-auctions-g2-bidding-tool-chat",
      "#evo-transmissao-anunciohistorico",
    ])) {
      const labels = safeQueryAll(root, "label").filter((candidate) => normalizeText(candidate.textContent));
      const candidates = labels.length
        ? labels
        : safeQueryAll(root, "li, [role='listitem'], [data-message-id], [class*='message' i]");
      for (const candidate of candidates) {
        const text = normalizeText(candidate.textContent);
        if (!isSystemAuctionMessage(text) || text.length > 10_000) continue;
        if (elements.includes(candidate)) continue;
        elements.push(candidate);
      }
    }
    return elements;
  }

  function isSystemAuctionMessage(value) {
    const text = normalizeText(value);
    return Boolean(text && /^Sistema\s*:/i.test(text));
  }

  function buildChatAuditEvent({ snapshot, sessionKey, source, auctionId, rawText, dedupeKey, sequence, contextLot = null }) {
    const final = parseFinalMessage(rawText);
    const inferred = inferSaleStatus(rawText);
    const nextLot = rawText.match(/\bPr[oó]ximo lote\s+([A-Za-z0-9.-]+)/i)?.[1] ?? null;
    const explicitLot = final?.lot ?? nextLot;
    const bid = parseBidMessage(rawText);
    let kind = "message_unclassified";
    if (/\bLeil[aã]o\s+(?:finalizado|encerrado)\b/i.test(rawText)) kind = "session_finished";
    else if (inferred === "sold") kind = "lot_sold";
    else if (inferred === "conditional") kind = "lot_conditional";
    else if (inferred === "not_sold") kind = "lot_not_sold";
    else if (nextLot) kind = "lot_announced";
    else if (bid) kind = "bid_received";
    const resolvedLot = source === "copart"
      ? normalizeCopartLotIdentity(explicitLot ?? contextLot, snapshot.code)
      : normalizeText(explicitLot ?? contextLot);
    const snapshotLot = source === "copart"
      ? normalizeCopartLotIdentity(snapshot.lot, snapshot.code)
      : normalizeText(snapshot.lot);
    const matchesSnapshot = Boolean(resolvedLot && snapshotLot && resolvedLot === snapshotLot);
    const chassisRaw = matchesSnapshot ? normalizeText(snapshot.chassisRaw ?? snapshot.chassis) : null;
    // Ao iniciar, o chat pode conter mensagens de lotes anteriores enquanto o
    // snapshot já aponta para o lote atual. Nessa situação o código atual não
    // pertence à mensagem histórica e não deve impedir a associação pelo lote.
    const code = matchesSnapshot ? normalizeText(snapshot.code) : null;
    return {
      schemaVersion: 1,
      sessionKey,
      source,
      auctionId,
      sessionLabel: buildChatAuditSessionLabel(source, auctionId),
      sequence,
      observedAt: new Date().toISOString(),
      rawText,
      normalizedText: normalizeForMatch(rawText),
      kind,
      lot: resolvedLot,
      code,
      amount: final?.bidRaw ? parseMoney(final.bidRaw) : bid?.bidRaw ? parseMoney(bid.bidRaw) : null,
      parserVersion: CHAT_AUDIT_PARSER_VERSION,
      chassisRaw,
      chassisNormalized: normalizeChassis(chassisRaw),
      vehicleUrl: matchesSnapshot ? normalizeText(snapshot.vehicleUrl) : null,
      description: matchesSnapshot ? normalizeText(snapshot.description) : null,
      consignor: matchesSnapshot ? normalizeText(snapshot.consignor) : null,
      yard: matchesSnapshot ? normalizeText(snapshot.yard) : null,
      extensionVersion: getExtensionVersion(),
      dedupeKey,
    };
  }

  function buildChatAuditSessionLabel(source, auctionId) {
    const label = source === "vipleiloes" ? "VIP" : source === "sodre" ? "Sodré" : source === "pestana" ? "Pestana" : source === "freitas" ? "Freitas" : "Copart";
    const timestamp = new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(new Date()).replace(",", "");
    return [label, timestamp, auctionId].filter(Boolean).join(" · ");
  }

  function normalizeChassis(value) {
    const normalized = normalizeText(value)?.toUpperCase().replace(/[^A-Z0-9]/g, "") ?? "";
    return normalized || null;
  }

  function installInitialObserver() {
    disconnectActiveObservers();

    const target = document.body ?? document.documentElement;
    if (!target) return;

    const observer = new MutationObserver(() => {
      scheduleActiveRefresh();
    });
    observer.observe(target, {
      childList: true,
      subtree: true,
    });
    state.activeObservers.push(observer);
  }

  function disconnectActiveObservers() {
    for (const observer of state.activeObservers) {
      observer.disconnect();
    }

    state.activeObservers = [];
  }

  function scheduleActiveRefresh() {
    if (!state.active) return;
    if (state.activeDebounceTimer) window.clearTimeout(state.activeDebounceTimer);

    state.activeDebounceTimer = window.setTimeout(() => {
      state.activeDebounceTimer = null;
      void refreshPreview();
    }, getActiveDebounceMs());
  }

  function scheduleCopartDetailSettling(event) {
    if (getActiveAdapter().id !== "copart") return;
    if (!event?.code && !(event?.auctionId && event?.lot)) return;

    const settleKey = String(event.code ?? `${event.auctionId}:${event.lot}`);
    if (state.copartDetailSettleKey !== settleKey) {
      state.copartDetailSettleKey = settleKey;
      state.copartDetailSettleAttempts = 0;
    }

    const detailFieldCount = [event.category, event.damage, event.condition, event.yard, event.consignor]
      .filter(value => Boolean(value)).length;
    const detailReady = event.captureReady !== false
      && Boolean(event.brand && event.model && event.category && (isCopartLotPage() || event.message) && event.fipeRaw && detailFieldCount >= 5);
    if (detailReady || state.copartDetailSettleAttempts >= 8) {
      if (state.copartDetailSettleTimer) window.clearTimeout(state.copartDetailSettleTimer);
      state.copartDetailSettleTimer = null;
      return;
    }

    if (state.copartDetailSettleTimer) return;

    const delays = [250, 400, 650, 900, 1300, 1800, 2500, 3500];
    const delay = delays[state.copartDetailSettleAttempts] ?? 3500;
    state.copartDetailSettleTimer = window.setTimeout(() => {
      state.copartDetailSettleTimer = null;
      state.copartDetailSettleAttempts += 1;
      void refreshPreview();
    }, delay);
  }

  function getObserverTargets() {
    const targets = [];
    const seen = new Set();

    for (const doc of getSearchDocuments()) {
      for (const selector of OBSERVER_SELECTORS) {
        for (const element of safeQueryAll(doc, selector)) {
          addObserverTarget(targets, seen, element);
        }
      }
    }

    for (const root of getSearchRoots()) {
      if (!isRelevantObserverRoot(root)) continue;

      const target = getObserverTarget(root);
      addObserverTarget(targets, seen, target);
    }

    return targets;
  }

  function addObserverTarget(targets, seen, target) {
    if (!target || seen.has(target)) return;
    if (state.root && target.closest?.(".clp-root")) return;

    seen.add(target);
    targets.push(target);
  }

  function getActiveIntervalMs() {
    if (getActiveAdapter().id === "pestana" || getActiveAdapter().id === "freitas") return 2500;
    return getActiveAdapter().id === "vipleiloes" ? VIP_ACTIVE_INTERVAL_MS : DEFAULT_ACTIVE_INTERVAL_MS;
  }

  function getActiveDebounceMs() {
    const adapterId = getActiveAdapter().id;
    if (adapterId === "vipleiloes") return VIP_ACTIVE_DEBOUNCE_MS;
    if (adapterId === "copart") return COPART_ACTIVE_DEBOUNCE_MS;
    return DEFAULT_ACTIVE_DEBOUNCE_MS;
  }

  function getObserverTarget(root) {
    if (root.nodeType === Node.DOCUMENT_NODE) {
      return root.body ?? root.documentElement;
    }

    return root;
  }

  function isRelevantObserverRoot(root) {
    if (root === document) return false;
    if (state.root && root === state.root) return false;

    if (safeQueryAll(root, [
      ".vehicle-detail-container",
      ".data-container",
      ".bid-container",
      ".main-bid-container",
      "#chatMessageContainer",
      "#evo-detalhesanuncio-tabela",
      "#evo-oferta-valoratual",
      "#evo-transmissao-anunciosituacao",
      "#evo-transmissao-anunciohistorico",
      "[data-bind-carrossel-anunciotitulo]",
    ].join(",")).length > 0) {
      return true;
    }

    const text = normalizeText(root.body?.innerText ?? root.body?.textContent ?? root.textContent ?? "");
    if (!text) return false;

    return /Leil[aã]o\s*\/\s*Lote|Oferta atual|Valor atual|FIPE|Pr[oó]ximo lote|Maior lance|Condicional|Vendido|Em Preg[aã]o|Hist[oó]rico de Lances/i.test(text);
  }

  function renderActiveButton() {
    if (!state.activateButton) return;

    const active = state.active && !isIndividualLotPage();
    state.activateButton.innerHTML = active
      ? '<span class="clp-icon" aria-hidden="true">⏹</span>'
      : '<span class="clp-icon" aria-hidden="true">▶</span>';
    state.activateButton.dataset.active = String(active);
    state.activateButton.title = active ? "Desativar coleta" : "Ativar coleta (somente leilão ao vivo)";
    state.activateButton.setAttribute("aria-label", state.activateButton.title);
  }

  function renderRefreshButton() {
    if (!state.refreshButton) return;

    const isRecapture = isIndividualLotPage();
    state.refreshButton.disabled = state.recaptureLoading;
    state.refreshButton.innerHTML = state.recaptureLoading
      ? '<span class="clp-icon clp-icon-spin" aria-hidden="true">↻</span>'
      : '<span class="clp-icon" aria-hidden="true">🔄</span>';
    state.refreshButton.title = state.recaptureLoading
      ? "Recapturando lote"
      : state.bidSimulationBid != null || state.fipeSimulationFipe != null
        ? "Restaurar lance e FIPE reais e atualizar lote"
        : isRecapture ? "Ler alterações sem salvar" : "Atualizar leitura do lote";
    state.refreshButton.setAttribute("aria-label", state.refreshButton.title);
  }

  async function refreshLotForReview() {
    if (state.recaptureLoading) return;

    state.saveMessage = "Lendo alterações sem salvar...";
    renderSummary(getCurrentPreviewEvent());
    const event = await refreshPreview({ forceRender: true, skipSave: true });
    state.saveMessage = state.lotChangeNotice?.length
      ? "Mudanças detectadas · confira antes de salvar"
      : "Leitura concluída · nenhuma mudança detectada";
    renderSummary(event ?? getCurrentPreviewEvent());
  }

  function renderSaveCurrentButton() {
    if (!state.saveCurrentButton) return;

    const saving = state.saveCurrentLoading || state.savingSignature !== "";
    state.saveCurrentButton.disabled = saving || state.recaptureLoading;
    state.saveCurrentButton.innerHTML = saving
      ? '<span class="clp-icon clp-icon-spin" aria-hidden="true">⟳</span>'
      : '<span class="clp-icon" aria-hidden="true">💾</span>';
    state.saveCurrentButton.title = saving
      ? "Salvando lote atual"
      : state.fipeSimulationFipe != null
        ? "Salvar lote atual com a FIPE digitada (o lance simulado não será salvo)"
        : "Salvar lote atual, mesmo sem resultado final";
    state.saveCurrentButton.setAttribute("aria-label", state.saveCurrentButton.title);
  }

  async function saveCurrentLot() {
    if (state.saveCurrentLoading || state.savingSignature || state.recaptureLoading) return;

    const previewEvent = getCurrentPreviewEvent();
    const fipeEdit = state.fipeSimulationKey === getBidSimulationKey(previewEvent)
      && state.fipeSimulationFipe != null
      ? { vehicleKey: getVehicleIdentityKey(previewEvent), fipe: state.fipeSimulationFipe }
      : null;

    state.saveCurrentLoading = true;
    state.saveMessage = "Preparando salvamento do lote atual...";
    renderSaveCurrentButton();
    renderSummary(getCurrentPreviewEvent());

    try {
      let event = await refreshPreview({ forceRender: true, skipSave: true });
      if (!event || (!event.code && !event.vehicleUrl) || !event.brand || !event.model) {
        throw new Error("O lote precisa ter código/link, marca e modelo para ser salvo.");
      }

      if (fipeEdit) {
        if (fipeEdit.vehicleKey !== getVehicleIdentityKey(event)) {
          throw new Error("O lote mudou. Confira a FIPE do novo veículo antes de salvar.");
        }
        setFipeOverride(event, fipeEdit.fipe, formatMoneyValue(fipeEdit.fipe), true);
        event = applyFipeOverride(event);
        state.preview.textContent = JSON.stringify(event, null, 2);
        state.lastSignature = getEventSignature(event);
        scheduleAssistantRefresh(event);
      }

      const changed = await maybeSaveEvent(event, { manualSave: true });
      const savedCapture = findLocalCapture(event);
      if (fipeEdit && ["saved", "saved-pending", "sync-pending"].includes(savedCapture?.saveStatus)) resetFipeSimulation();
      if (!changed && state.saveMessage !== "Salvo na base") state.saveMessage = "Lote já está salvo na base";
    }
    catch (error) {
      state.saveMessage = error instanceof Error ? error.message : "Falha ao salvar o lote atual";
      logCollector("salvamento_manual_falhou", getCurrentPreviewEvent(), { message: state.saveMessage });
    }
    finally {
      state.saveCurrentLoading = false;
      renderSaveCurrentButton();
      renderSummary(getCurrentPreviewEvent());
    }
  }

  async function recaptureCurrentLot() {
    if (state.recaptureLoading) return;

    state.recaptureLoading = true;
    state.saveMessage = "Recapturando lote na Copart...";
    renderRefreshButton();
    renderSummary(getCurrentPreviewEvent());

    try {
      const event = await waitForCopartDetailCapture();
      const code = findCopartLotCodeFromUrl();
      if (!event || !code || event.source !== "copart") {
        throw new Error("Não foi possível identificar o lote nesta página.");
      }

      const response = await requestLocalApi("/api/vehicles/recapture", {
        method: "POST",
        body: {
          ...event,
          code,
          vehicleUrl: buildCopartVehicleUrl(code),
        },
      });

      if (!response.ok || !isRecord(response.body)) {
        throw new Error(getApiErrorMessage(response.body) ?? "Não foi possível atualizar o lote.");
      }

      const fields = Array.isArray(response.body.fields) ? response.body.fields.length : 0;
      state.saveMessage = fields > 0
        ? `Lote recapturado e atualizado · ${fields} campo(s)`
        : "Lote recapturado e atualizado";
      if (response.body.picaretaSynced === false) {
        state.saveMessage += " · Picareta aguardando sincronização";
      }
      await maybeSaveEvent(event);
      logCollector("recapturado", event, {
        response: response.body,
        message: state.saveMessage,
      });
      scheduleAssistantRefresh(event, { immediate: true, force: true });
      notifyRecaptureResult({
        ok: true,
        code,
        vehicleUrl: event.vehicleUrl ?? buildCopartVehicleUrl(code),
        message: state.saveMessage,
      });
    }
    catch (error) {
      state.saveMessage = error instanceof Error ? error.message : "Falha ao recapturar lote";
      logCollector("recaptura_falhou", getCurrentPreviewEvent(), { message: state.saveMessage });
      notifyRecaptureResult({
        ok: false,
        code: findCopartLotCodeFromUrl(),
        vehicleUrl: buildCopartVehicleUrl(findCopartLotCodeFromUrl()),
        message: state.saveMessage,
      });
    }
    finally {
      state.recaptureLoading = false;
      renderRefreshButton();
      renderSaveCurrentButton();
      renderSummary(getCurrentPreviewEvent());
    }
  }

  async function waitForCopartDetailCapture() {
    let event = await refreshPreview({ forceRender: true, skipSave: true });
    if (!isCopartLotPage() || event?.imageUrl) return event;

    // A página da Copart injeta a foto depois dos dados do lote. Releia o
    // DOM por alguns segundos antes de enviar a recaptura, evitando persistir
    // uma captura válida sem a imagem só porque o botão foi clicado cedo.
    for (const delay of [180, 320, 500, 800, 1200, 1800]) {
      await new Promise((resolve) => window.setTimeout(resolve, delay));
      event = await refreshPreview({ forceRender: true, skipSave: true });
      if (event?.imageUrl) break;
    }

    return event;
  }

  async function toggleIgnoredPanel() {
    if (!state.ignoredPanel) return;

    const opening = state.ignoredPanel.hidden;
    if (opening) {
      closeAuditPanel();
      if (state.settingsPanel && !state.settingsPanel.hidden) toggleSettingsPanel();
      state.ignoredPanel.hidden = false;
      updateIgnoredButton();
      await refreshIgnoredLots();
      return;
    }

    closeIgnoredPanel();
  }

  function closeIgnoredPanel() {
    if (state.ignoredPanel) state.ignoredPanel.hidden = true;
    closeIgnoredDetails();
    if (state.ignoredButton) {
      state.ignoredButton.dataset.active = "false";
      state.ignoredButton.title = "Abrir lotes capturados";
      state.ignoredButton.setAttribute("aria-label", state.ignoredButton.title);
    }
  }

  async function refreshIgnoredLots() {
    if (!state.ignoredList) return;

    state.ignoredLoading = true;
    state.ignoredError = null;
    renderIgnoredLots();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    state.ignoredItems = readLocalCaptureItems();
    state.ignoredLoading = false;
    state.ignoredLoaded = true;
    renderIgnoredLots();
    updateIgnoredButton();
  }

  async function exportIgnoredLots() {
    if (!state.ignoredList) return;
    if (!state.ignoredLoaded && !state.ignoredLoading) await refreshIgnoredLots();
    if (state.ignoredError) return;

    const payload = {
      exportedAt: new Date().toISOString(),
      source: getActiveAdapter().source,
      total: state.ignoredItems.length,
      items: state.ignoredItems,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `lotes-capturados-${getActiveAdapter().source}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    state.saveMessage = `${state.ignoredItems.length} lote(s) exportado(s) para JSON`;
    renderSummary(getCurrentPreviewEvent());
  }

  function renderIgnoredLots() {
    if (!state.ignoredList) return;
    const scrollTop = state.ignoredList.scrollTop;
    const visibleItems = getFilteredIgnoredItems();
    if (state.ignoredVisibleCount) state.ignoredVisibleCount.textContent = String(visibleItems.length);
    const setListContent = (content) => {
      state.ignoredList.innerHTML = content;
      state.ignoredList.scrollTop = Math.min(scrollTop, state.ignoredList.scrollHeight);
    };
    updateIgnoredBulkUi();
    if (state.ignoredLoading) {
      setListContent('<div class="clp-ignored-state">Consultando lotes capturados...</div>');
      return;
    }
    if (state.ignoredError) {
      setListContent(`<div class="clp-ignored-state clp-ignored-state-error">${escapeHtml(state.ignoredError)}</div>`);
      return;
    }
    if (visibleItems.length === 0) {
      const searchTerm = normalizeForMatch(normalizeText(state.ignoredSearch) ?? "");
      const hasValueFilter = state.ignoredValueFilter === "different";
      const message = state.ignoredItems.length === 0
        ? "Nenhum lote capturado neste leilão."
        : searchTerm ? "Nenhum lote encontrado para esta busca."
        : hasValueFilter ? "Nenhuma divergência de valores encontrada."
          : state.ignoredFilter === "saved" ? "Nenhum lote salvo neste leilão."
          : state.ignoredFilter === "manual-saved" ? "Nenhum lote salvo manualmente neste leilão."
          : state.ignoredFilter === "missing-details" ? "Nenhum lote com condição ou comitente faltante."
            : "Nenhum lote não salvo neste leilão.";
      setListContent(`<div class="clp-ignored-state">${message}</div>`);
      return;
    }

    setListContent(visibleItems.map((item) => {
      const event = isRecord(item.lastEvent) ? item.lastEvent : item;
      const valueComparison = getIgnoredValueComparison(item);
      const title = [item.brand, item.model].filter(Boolean).join(" ") || item.description || "Lote sem identificação";
      const lot = item.lot ?? item.code ?? "-";
      const meta = [
        item.category || "Sem categoria",
        item.yard || "Pátio não informado",
        formatIgnoredDate(item.lastCapturedAt ?? item.lastIgnoredAt),
        item.saleStatus ? `status ${item.saleStatus}` : null,
      ].filter(Boolean).join(" · ");
      const url = item.vehicleUrl ?? event.vehicleUrl;
      const diagnostic = getCaptureDiagnostic(item);
      return `
        <article class="clp-ignored-item">
          <div class="clp-ignored-item-main">
            <strong>${escapeHtml(title)}</strong>
            <span>Lote ${escapeHtml(lot)} · ${escapeHtml(meta)}</span>
            ${valueComparison.messageValue != null ? `<small class="clp-ignored-values" data-different="${valueComparison.different}">Mensagem: ${escapeHtml(formatMoneyValue(valueComparison.messageValue))} · lance: ${escapeHtml(formatMoneyValue(valueComparison.bidValue))}</small>` : ""}
            <small class="clp-ignored-save-status" data-status="${escapeHtml(diagnostic.status)}">${escapeHtml(diagnostic.label)} · ${escapeHtml(diagnostic.reason)}</small>
          </div>
          <div class="clp-ignored-item-actions">
            <button type="button" class="clp-ignored-icon-button clp-ignored-details" data-role="ignored-details" data-id="${escapeHtml(item._id ?? "")}" title="Ver todos os dados do lote" aria-label="Ver todos os dados do lote"><span aria-hidden="true">📋</span></button>
            ${url ? `<a class="clp-ignored-icon-button clp-ignored-open" href="${escapeHtml(url)}" target="_blank" rel="noopener" title="Abrir link do veículo" aria-label="Abrir link do veículo"><span aria-hidden="true">↗</span></a>` : ""}
            <button type="button" class="clp-ignored-icon-button clp-ignored-reprocess" data-role="ignored-sync" data-id="${escapeHtml(item._id ?? "")}" title="Sincronizar lote" aria-label="Sincronizar lote"${state.ignoredBulkSaving ? " disabled" : ""}><span aria-hidden="true">🔄</span></button>
            <button type="button" class="clp-ignored-icon-button clp-ignored-delete" data-role="ignored-delete" data-id="${escapeHtml(item._id ?? "")}" title="Excluir este lote da lista" aria-label="Excluir este lote da lista"${state.ignoredBulkSaving ? " disabled" : ""}><span aria-hidden="true">🗑️</span></button>
          </div>
        </article>
      `;
    }).join(""));
  }

  function getFilteredIgnoredItems() {
    const searchTerm = normalizeForMatch(normalizeText(state.ignoredSearch) ?? "");
    return state.ignoredItems.filter((item) => {
      if (state.ignoredFilter === "saved") return isResolvedIgnoredItem(item);
      if (state.ignoredFilter === "manual-saved") return isManualSavedItem(item);
      if (state.ignoredFilter === "unsaved") return !isResolvedIgnoredItem(item);
      if (state.ignoredFilter === "missing-details") return hasMissingVehicleDetails(item);
      return true;
    }).filter((item) => matchesIgnoredSearch(item, searchTerm))
      .filter((item) => state.ignoredValueFilter !== "different" || getIgnoredValueComparison(item).different);
  }

  function matchesIgnoredSearch(item, searchTerm) {
    if (!searchTerm) return true;
    const event = isRecord(item?.lastEvent) ? item.lastEvent : item;
    const haystack = [
      item?.brand,
      item?.model,
      item?.description,
      item?.category,
      item?.lot,
      item?.code,
      item?.vehicleUrl,
      item?.yard,
      item?.consignor,
      event?.brand,
      event?.model,
      event?.description,
      event?.category,
      event?.lot,
      event?.code,
      event?.vehicleUrl,
      event?.yard,
      event?.consignor,
    ].filter((value) => value != null).join(" ");
    return normalizeForMatch(haystack).includes(searchTerm);
  }

  function hasMissingVehicleDetails(item) {
    const event = isRecord(item?.lastEvent) ? item.lastEvent : item;
    const condition = normalizeText(event?.condition ?? item?.condition);
    const consignor = normalizeText(event?.consignor ?? item?.consignor);
    return !condition || !consignor;
  }

  function isManualSavedItem(item) {
    const event = isRecord(item?.lastEvent) ? item.lastEvent : item;
    return item?.manualDecision === "save" || event?.manualDecision === "save";
  }

  function getIgnoredValueComparison(item) {
    const event = isRecord(item?.lastEvent) ? item.lastEvent : item;
    const messageValue = parseFinalSalePrice(event?.message ?? item?.message);
    const bidValue = numberOrNull(event?.bid) ?? parseMoney(event?.bidRaw) ?? numberOrNull(item?.bid) ?? parseMoney(item?.bidRaw);
    return {
      messageValue,
      bidValue,
      different: messageValue != null && (bidValue == null || messageValue !== bidValue),
    };
  }

  function parseFinalSalePrice(message) {
    const text = normalizeText(message);
    if (!text) return null;
    const match = text.match(/\b(?:venda\s+condicional\s+para\s+o\s+lote\s+[A-Za-z0-9.-]+|lote\s+[A-Za-z0-9.-]+\s+(?:vendido|arrematado))\s+por\s+(R\$\s*[\d.]+(?:,\d{2})?)/i);
    return match?.[1] ? parseMoney(match[1]) : null;
  }

  function applyFinalSalePrice(event) {
    if (!isRecord(event)) return event;
    const message = normalizeText(event.message);
    const finalValue = parseFinalSalePrice(message);
    if (finalValue == null) return event;
    const finalRaw = message?.match(/\b(?:venda\s+condicional\s+para\s+o\s+lote\s+[A-Za-z0-9.-]+|lote\s+[A-Za-z0-9.-]+\s+(?:vendido|arrematado))\s+por\s+(R\$\s*[\d.]+(?:,\d{2})?)/i)?.[1];
    return {
      ...event,
      bid: finalValue,
      bidRaw: finalRaw ?? event.bidRaw,
    };
  }

  function updateIgnoredBulkUi() {
    const pendingCount = state.ignoredItems.filter(item => !isResolvedIgnoredItem(item)).length;
    if (state.ignoredSaveAllButton) {
      state.ignoredSaveAllButton.disabled = state.ignoredBulkSaving || pendingCount === 0;
      state.ignoredSaveAllButton.innerHTML = state.ignoredBulkSaving
        ? '<span class="clp-icon clp-icon-spin" aria-hidden="true">⟳</span>'
        : '<span class="clp-icon" aria-hidden="true">💾</span>';
      state.ignoredSaveAllButton.title = state.ignoredBulkSaving
        ? "Salvando lotes no banco"
        : pendingCount > 0 ? `Salvar ${pendingCount} lote(s) pendente(s) no banco` : "Todos os lotes pendentes já foram salvos";
      state.ignoredSaveAllButton.setAttribute("aria-label", state.ignoredSaveAllButton.title);
      state.ignoredSaveAllButton.setAttribute("aria-busy", String(state.ignoredBulkSaving));
    }

    if (state.ignoredReprocessAllButton) {
      const visibleCount = getFilteredIgnoredItems().filter((item) => getIgnoredStoredEvent(item)).length;
      state.ignoredReprocessAllButton.disabled = state.ignoredBulkSaving || visibleCount === 0;
      state.ignoredReprocessAllButton.innerHTML = state.ignoredBulkSaving
        ? '<span class="clp-icon clp-icon-spin" aria-hidden="true">⟳</span>'
        : `<span class="clp-icon" aria-hidden="true">🔁</span> ${visibleCount > 0 ? `Atualizar ${visibleCount} exibido(s)` : "Atualizar exibidos"}`;
      state.ignoredReprocessAllButton.title = state.ignoredBulkSaving
        ? "Reprocessando lotes capturados"
        : visibleCount > 0 ? `Reprocessar e atualizar ${visibleCount} lote(s) exibido(s)` : "Nenhum lote exibido para reprocessar";
      state.ignoredReprocessAllButton.setAttribute("aria-label", state.ignoredReprocessAllButton.title);
      state.ignoredReprocessAllButton.setAttribute("aria-busy", String(state.ignoredBulkSaving));
    }

    if (!state.ignoredBulkStatus) return;
    const progress = state.ignoredBulkProgress;
    if (state.ignoredBulkSaving && progress) {
      state.ignoredBulkStatus.hidden = false;
      state.ignoredBulkStatus.className = "clp-ignored-bulk-status is-running";
      const action = state.ignoredBulkMode === "reprocess" ? "Atualizando" : "Salvando";
      state.ignoredBulkStatus.textContent = `${action} ${progress.current}/${progress.total} · ${progress.saved} concluído(s) · ${progress.skipped} rejeitado(s)`;
      return;
    }

    if (state.ignoredBulkMessage) {
      const wasOpen = Boolean(state.ignoredBulkStatus.querySelector("details")?.open);
      state.ignoredBulkStatus.hidden = false;
      state.ignoredBulkStatus.className = `clp-ignored-bulk-status${state.ignoredBulkLogs.length ? " has-logs" : ""}`;
      state.ignoredBulkStatus.innerHTML = `
        <div>${escapeHtml(state.ignoredBulkMessage)}</div>
        ${state.ignoredBulkLogs.length ? `
          <details${wasOpen ? " open" : ""}>
            <summary>Ver logs (${state.ignoredBulkLogs.length})</summary>
            <div class="clp-ignored-bulk-log-list">
              ${state.ignoredBulkLogs.map((entry) => `
                <div class="clp-ignored-bulk-log" data-status="${escapeHtml(entry.status)}">
                  <strong>${escapeHtml(entry.label)}</strong>
                  <span>${escapeHtml(entry.message)}</span>
                </div>
              `).join("")}
            </div>
          </details>
        ` : ""}
      `;
      return;
    }

    state.ignoredBulkStatus.hidden = true;
    state.ignoredBulkStatus.innerHTML = "";
  }

  function getIgnoredBulkLogEntry(item, result) {
    const event = getIgnoredStoredEvent(item) ?? item;
    const vehicle = [event.brand ?? item?.brand, event.model ?? item?.model].filter(Boolean).join(" ") || "Veículo não identificado";
    const lot = event.lot ?? item?.lot ?? event.code ?? item?.code ?? "—";
    if (result.status === "saved") {
      return {
        status: result.pendingFinalUpdate ? "pending" : "saved",
        label: `Lote ${lot} · ${vehicle}`,
        message: result.pendingFinalUpdate ? "Atualizado · aguardando resultado final" : "Atualizado com sucesso",
      };
    }
    return {
      status: result.status === "error" ? "error" : "skipped",
      label: `Lote ${lot} · ${vehicle}`,
      message: result.message ?? (result.status === "error" ? "Erro ao atualizar" : "Lote rejeitado"),
    };
  }

  function isResolvedIgnoredItem(item) {
    return !item?.pendingFinalUpdate
      && (item?.status === "approved" || item?.status === "resolved" || Boolean(item?.resolvedAt));
  }

  function getSaleStatusLabel(value) {
    return {
      sold: "Vendido",
      conditional: "Condicional",
      not_sold: "Não vendido",
      open: "Em andamento",
    }[value] ?? "Sem resultado final";
  }

  function getDecisionLabel(value) {
    if (value === "save") return "Salvar manualmente";
    if (value === "skip") return "Ignorar manualmente";
    return "Regra automática";
  }

  function getCaptureDecisionLabel(item, event) {
    if (item?.decisionMode === "favorite") return "Favorito do Picareta";
    return item?.decisionMode === "auto"
      ? "Regra automática"
      : getDecisionLabel(item?.manualDecision ?? event?.manualDecision ?? "auto");
  }

  function getCaptureDiagnostic(item) {
    const event = isRecord(item?.lastEvent) ? item.lastEvent : item;
    const saleStatus = event?.saleStatus ?? item?.saleStatus ?? null;
    const hasFinalResult = FINAL_SALE_STATUSES.has(saleStatus);
    const syncPending = item?.saveStatus === "sync-pending";
    const localEditsPendingSync = item?.saveStatus === "local-edits-pending-sync";
    const resolved = isResolvedIgnoredItem(item);
    const rawReason = typeof item?.reason === "string" && item.reason.trim()
      ? item.reason.trim()
      : "Capturado no leilão";
    if (localEditsPendingSync) {
      return {
        status: "sync-pending",
        label: "Alterado localmente · Sync pendente",
        reason: rawReason,
        decision: getCaptureDecisionLabel(item, event),
        result: getSaleStatusLabel(saleStatus),
        at: item.lastDecisionAt ?? item.lastCapturedAt ?? null,
      };
    }
    if (syncPending) {
      return {
        status: "sync-pending",
        label: "Salvo no Bot · aguardando Picareta",
        reason: rawReason,
        decision: getCaptureDecisionLabel(item, event),
        result: getSaleStatusLabel(saleStatus),
        at: item.lastDecisionAt ?? item.lastSaveAttemptAt ?? item.lastCapturedAt ?? null,
      };
    }
    if (resolved) {
      return {
        status: hasFinalResult ? "saved" : "saved-no-result",
        label: hasFinalResult ? `Salvo · ${getSaleStatusLabel(saleStatus)}` : "Salvo · sem resultado final",
        reason: hasFinalResult
          ? (item.resolution ?? "Resultado final capturado e salvo na base.")
          : "Salvo por decisão manual, mas o resultado final da venda ainda não foi capturado.",
        decision: getCaptureDecisionLabel(item, event),
        result: getSaleStatusLabel(saleStatus),
        at: item.resolvedAt ?? item.lastSaveAttemptAt ?? item.lastCapturedAt ?? null,
      };
    }

    const pending = item?.pendingFinalUpdate
      || item?.saveStatus === "saved-pending"
      || item?.saveStatus === "pending"
      || /aguardando resultado/i.test(rawReason)
      || /salvar manual quando liberar/i.test(rawReason);
    const failed = item?.saveStatus === "error";
    return {
      status: failed ? "error" : pending ? "pending" : "not-saved",
      label: failed ? "Falha ao salvar" : pending
        ? (item?.pendingFinalUpdate || item?.saveStatus === "saved-pending"
          ? "Salvo · aguardando resultado final"
          : "Não salvo · aguardando resultado")
        : "Não salvo",
      reason: rawReason,
      decision: getCaptureDecisionLabel(item, event),
      result: getSaleStatusLabel(saleStatus),
      at: item.lastDecisionAt ?? item.lastSaveAttemptAt ?? item.lastCapturedAt ?? null,
    };
  }

  function getIgnoredStoredEvent(item) {
    const storedEvent = isRecord(item?.lastEvent) ? item.lastEvent : item;
    if (!isRecord(storedEvent)) return null;
    return {
      ...storedEvent,
      manualDecision: "save",
      decisionMode: "manual",
      observedAt: storedEvent.observedAt ?? item.lastCapturedAt ?? new Date().toISOString(),
    };
  }

  function getIgnoredStoredImageUrl(item) {
    const itemImageUrl = normalizeImageUrl(item?.imageUrl);
    if (itemImageUrl) return itemImageUrl;

    const storedEvent = isRecord(item?.lastEvent) ? item.lastEvent : null;
    return normalizeImageUrl(storedEvent?.imageUrl);
  }

  function updateLocalCaptureDiagnostic(event, update) {
    const key = getDecisionKey(event);
    if (!key) return;

    const items = readLocalCaptureItems();
    const index = items.findIndex((item) => item.identityKey === key);
    if (index < 0) return;

    items[index] = {
      ...items[index],
      ...update,
      lastDecisionAt: new Date().toISOString(),
    };
    state.ignoredItems = items;
    writeLocalCaptureItems(items);
    if (state.ignoredPanel && !state.ignoredPanel.hidden) renderIgnoredLots();
  }

  function markLocalCaptureSyncPending(event, reason) {
    const key = getDecisionKey(event);
    if (!key) return;

    const items = readLocalCaptureItems();
    const index = items.findIndex((item) => item.identityKey === key);
    if (index < 0) return;

    const pending = { ...mergeCaptureSummaryFields(items[index], event) };
    delete pending.resolvedAt;
    delete pending.resolution;
    const savedAt = new Date().toISOString();
    items[index] = {
      ...pending,
      status: "pending",
      pendingFinalUpdate: !FINAL_SALE_STATUSES.has(event.saleStatus),
      saveStatus: "sync-pending",
      reason,
      lastSaveAttemptAt: savedAt,
      lastDecisionAt: savedAt,
    };
    state.ignoredItems = items;
    writeLocalCaptureItems(items);
    if (items[index].pendingFinalUpdate) startPendingFinalWatcher();
    if (state.ignoredPanel && !state.ignoredPanel.hidden) renderIgnoredLots();
    updateIgnoredButton();
  }

  async function resolveIgnoredItem(item) {
    const id = String(item?._id ?? "");
    if (!id || id.startsWith("local:")) return true;

    const response = await requestLocalApi(`/api/vehicles/ignored-lots/${encodeURIComponent(id)}/resolve`, {
      method: "POST",
      body: { resolution: "Salvo na base pela lista de lotes capturados" },
    });
    return response.ok;
  }

  async function saveIgnoredItem(item, editedEvent = null) {
    const eventToSave = applyFinalSalePrice(editedEvent ?? getIgnoredStoredEvent(item));
    if (!eventToSave) return { status: "skipped" };

    const response = await requestLocalApi("/api/vehicles/ingest", {
      method: "POST",
      body: eventToSave,
    });
    const accepted = Number(response.body?.accepted ?? 0);
    if (!response.ok || accepted < 1) {
      const message = getIngestErrorMessage(response.body)
        ?? getApiErrorMessage(response.body)
        ?? "O lote não foi aceito pelo banco.";
      updateLocalCaptureDiagnostic(eventToSave, {
        saveStatus: response.ok ? "not-saved" : "error",
        reason: message,
        lastSaveAttemptAt: new Date().toISOString(),
      });
      return {
        status: response.ok || response.status === 400 || response.status === 422 ? "skipped" : "error",
        message,
      };
    }

    if (response.body?.picaretaSynced === false) {
      const message = getPicaretaSyncPendingMessage(response.body);
      markLocalCaptureSyncPending(eventToSave, message);
      return { status: "error", message };
    }

    const awaitingFinal = !FINAL_SALE_STATUSES.has(eventToSave.saleStatus);
    if (awaitingFinal) {
      markLocalCaptureResolved(eventToSave, "Salvo na base pela lista de lotes capturados", true);
      startPendingFinalWatcher();
      return { status: "saved", pendingFinalUpdate: true };
    }

    const resolved = await resolveIgnoredItem(item);
    if (!resolved) {
      updateLocalCaptureDiagnostic(eventToSave, {
        saveStatus: "error",
        reason: "Lote salvo, mas não foi possível atualizar a lista.",
        lastSaveAttemptAt: new Date().toISOString(),
      });
      return { status: "error", message: "Lote salvo, mas não foi possível atualizar a lista." };
    }

    markLocalCaptureResolved(eventToSave, "Salvo na base pela lista de lotes capturados");
    return { status: "saved" };
  }

  async function saveAllIgnoredLots() {
    if (state.ignoredBulkSaving) return;
    if (!state.ignoredLoaded && !state.ignoredLoading) await refreshIgnoredLots();

    const pendingItems = state.ignoredItems.filter(item => !isResolvedIgnoredItem(item) && getIgnoredStoredEvent(item));
    if (pendingItems.length === 0) {
      state.ignoredError = null;
      state.ignoredBulkMessage = "Não há lotes pendentes para salvar.";
      renderIgnoredLots();
      return;
    }

    state.ignoredBulkSaving = true;
    state.ignoredBulkMode = "save";
    state.ignoredError = null;
    state.ignoredBulkMessage = null;
    state.ignoredBulkLogs = [];
    state.ignoredBulkProgress = {
      current: 0,
      total: pendingItems.length,
      saved: 0,
      pendingFinal: 0,
      skipped: 0,
      errors: 0,
      reasons: {},
    };
    renderIgnoredLots();

    for (const item of pendingItems) {
      const result = await saveIgnoredItem(item);
      state.ignoredBulkLogs.push(getIgnoredBulkLogEntry(item, result));
      if (result.status === "saved") {
        state.ignoredBulkProgress.saved += 1;
        if (result.pendingFinalUpdate) state.ignoredBulkProgress.pendingFinal += 1;
      }
      else if (result.status === "error") state.ignoredBulkProgress.errors += 1;
      else state.ignoredBulkProgress.skipped += 1;
      if (result.status !== "saved") {
        const reason = result.message?.replace(/^Ignorado:\s*/i, "") ?? "sem detalhe retornado";
        state.ignoredBulkProgress.reasons[reason] = (state.ignoredBulkProgress.reasons[reason] ?? 0) + 1;
      }
      state.ignoredBulkProgress.current += 1;
      renderIgnoredLots();
    }

    const progress = state.ignoredBulkProgress;
    state.ignoredBulkSaving = false;
    const reasonSummary = progress
      ? Object.entries(progress.reasons)
        .sort(([, first], [, second]) => second - first)
        .slice(0, 2)
        .map(([reason, count]) => `${reason} (${count})`)
        .join(", ")
      : "";
    state.ignoredBulkMessage = progress
      ? `Concluído: ${progress.saved} salvo(s)${progress.pendingFinal ? ` · ${progress.pendingFinal} aguardando resultado final` : ""} · ${progress.skipped} rejeitado(s)${progress.errors ? ` · ${progress.errors} erro(s)` : ""}${reasonSummary ? ` · ${reasonSummary}` : ""}.`
      : "Processamento concluído.";
    state.saveMessage = progress?.saved > 0
      ? `${progress.saved} lote(s) salvo(s) na base`
      : "Nenhum lote foi salvo na base";
    renderIgnoredLots();
    renderSummary(getCurrentPreviewEvent());
  }

  async function reprocessAllCapturedLots() {
    if (state.ignoredBulkSaving) return;
    if (!state.ignoredLoaded && !state.ignoredLoading) await refreshIgnoredLots();

    const items = getFilteredIgnoredItems().filter((item) => getIgnoredStoredEvent(item));
    if (items.length === 0) {
      state.ignoredBulkMessage = "Não há lotes capturados para reprocessar.";
      renderIgnoredLots();
      return;
    }

    if (!window.confirm(`Reprocessar ${items.length} lote(s) exibido(s) e atualizar os registros existentes?`)) return;

    state.ignoredBulkSaving = true;
    state.ignoredBulkMode = "reprocess";
    state.ignoredError = null;
    state.ignoredBulkMessage = null;
    state.ignoredBulkLogs = [];
    state.ignoredBulkProgress = {
      current: 0,
      total: items.length,
      saved: 0,
      pendingFinal: 0,
      skipped: 0,
      errors: 0,
      reasons: {},
    };
    renderIgnoredLots();

    for (const item of items) {
      const result = await saveIgnoredItem(item);
      state.ignoredBulkLogs.push(getIgnoredBulkLogEntry(item, result));
      if (result.status === "saved") {
        state.ignoredBulkProgress.saved += 1;
        if (result.pendingFinalUpdate) state.ignoredBulkProgress.pendingFinal += 1;
      }
      else if (result.status === "error") state.ignoredBulkProgress.errors += 1;
      else state.ignoredBulkProgress.skipped += 1;
      if (result.status !== "saved") {
        const reason = result.message?.replace(/^Ignorado:\s*/i, "") ?? "sem detalhe retornado";
        state.ignoredBulkProgress.reasons[reason] = (state.ignoredBulkProgress.reasons[reason] ?? 0) + 1;
      }
      state.ignoredBulkProgress.current += 1;
      renderIgnoredLots();
    }

    const progress = state.ignoredBulkProgress;
    state.ignoredBulkSaving = false;
    const reasonSummary = progress
      ? Object.entries(progress.reasons)
        .sort(([, first], [, second]) => second - first)
        .slice(0, 2)
        .map(([reason, count]) => `${reason} (${count})`)
        .join(", ")
      : "";
    state.ignoredBulkMessage = progress
      ? `Reprocessamento concluído: ${progress.saved} atualizado(s)${progress.pendingFinal ? ` · ${progress.pendingFinal} aguardando resultado final` : ""}${progress.skipped ? ` · ${progress.skipped} rejeitado(s)` : ""}${progress.errors ? ` · ${progress.errors} erro(s)` : ""}${reasonSummary ? ` · ${reasonSummary}` : ""}.`
      : "Reprocessamento concluído.";
    state.saveMessage = progress?.saved > 0
      ? `${progress.saved} lote(s) reprocessado(s) e atualizado(s)`
      : "Nenhum lote foi atualizado";
    renderIgnoredLots();
    renderSummary(getCurrentPreviewEvent());
  }

  function ignoredItemKey(item) {
    if (typeof item?.identityKey === "string" && item.identityKey) return item.identityKey;
    const storedEvent = getIgnoredStoredEvent(item);
    return storedEvent ? getDecisionKey(storedEvent) : null;
  }

  function removeIgnoredItems(itemsToRemove) {
    const removedKeys = new Set(itemsToRemove.map(ignoredItemKey).filter(Boolean));
    state.ignoredItems = state.ignoredItems.filter((item) => !itemsToRemove.includes(item));
    for (const key of removedKeys) {
      state.observedSignatures.delete(key);
      state.ignoredSignatures.delete(key);
    }
    writeLocalCaptureItems(state.ignoredItems);
    state.ignoredLoaded = true;
    state.ignoredError = null;
    renderIgnoredLots();
    updateIgnoredButton();
  }

  function deleteIgnoredLot(button) {
    if (state.ignoredBulkSaving) return;
    const id = button?.getAttribute("data-id");
    const item = state.ignoredItems.find((candidate) => String(candidate?._id ?? "") === id);
    if (!item) return;

    const title = [item.brand, item.model].filter(Boolean).join(" ") || item.description || "este lote";
    if (!window.confirm(`Excluir ${title} da lista de lotes capturados?`)) return;

    removeIgnoredItems([item]);
    closeIgnoredDetails();
    state.ignoredBulkMessage = "Lote excluído da lista local.";
    renderIgnoredLots();
  }

  function clearIgnoredLots() {
    if (state.ignoredBulkSaving || state.ignoredItems.length === 0) return;
    const amount = state.ignoredItems.length;
    if (!window.confirm(`Excluir os ${amount} lotes capturados desta fonte? Essa ação remove apenas a lista local.`)) return;

    const items = [...state.ignoredItems];
    removeIgnoredItems(items);
    closeIgnoredDetails();
    state.ignoredBulkMessage = `${amount} lote(s) excluído(s) da lista local.`;
    renderIgnoredLots();
  }

  function formatIgnoredDetailValue(value) {
    if (value === undefined) return "—";
    if (value === null) return "null";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    try {
      return JSON.stringify(value, null, 2);
    }
    catch {
      return String(value);
    }
  }

  function showIgnoredDetails(button) {
    const id = button?.getAttribute("data-id");
    const item = state.ignoredItems.find((candidate) => String(candidate?._id ?? "") === id);
    if (!item || !state.ignoredDetailsModal || !state.ignoredDetailsTable) return;

    const title = [item.brand, item.model].filter(Boolean).join(" ") || item.description || "Lote sem identificação";
    const diagnostic = getCaptureDiagnostic(item);
    const storedEvent = getIgnoredStoredEvent(item) ?? item;
    const storedImageUrl = getIgnoredStoredImageUrl(item);
    const editableEvent = storedImageUrl
      ? { ...storedEvent, imageUrl: storedImageUrl }
      : storedEvent;
    const detailsItem = storedImageUrl
      ? { ...item, imageUrl: storedImageUrl }
      : item;
    if (state.ignoredDetailsTitle) state.ignoredDetailsTitle.textContent = title;
    const saveButton = state.ignoredDetailsModal.querySelector('[data-role="ignored-save-edits"]');
    if (saveButton instanceof HTMLElement) {
      saveButton.setAttribute("data-id", String(item._id ?? ""));
      saveButton.disabled = false;
      saveButton.textContent = "💾 Salvar alterações";
    }
    const syncButton = state.ignoredDetailsModal.querySelector('[data-role="ignored-sync"]');
    if (syncButton instanceof HTMLElement) {
      syncButton.setAttribute("data-id", String(item._id ?? ""));
      syncButton.disabled = false;
      syncButton.textContent = "🔄 Sync";
    }
    state.ignoredDetailsTable.innerHTML = `
      <div class="clp-details-diagnostic" data-status="${escapeHtml(diagnostic.status)}">
        <div class="clp-details-diagnostic-heading">
          <strong>Log do salvamento</strong>
          <span>${escapeHtml(diagnostic.label)}</span>
        </div>
        <div class="clp-details-diagnostic-grid">
          <div><b>Motivo</b><span>${escapeHtml(diagnostic.reason)}</span></div>
          <div><b>Decisão</b><span>${escapeHtml(diagnostic.decision)}</span></div>
          <div><b>Resultado capturado</b><span>${escapeHtml(diagnostic.result)}</span></div>
          <div><b>Última ação</b><span>${escapeHtml(diagnostic.at ? formatIgnoredDate(diagnostic.at) : "—")}</span></div>
        </div>
      </div>
      <div class="clp-details-edit-hint">“Salvar alterações” atualiza somente o JSON local. Use “Sync” para enviar este lote ao Bot e ao Picareta.</div>
      <table class="clp-details-table clp-details-edit-table">
        <thead><tr><th>Campo editável</th><th>Valor</th></tr></thead>
        <tbody>${EDITABLE_CAPTURE_FIELDS.map((field) => renderIgnoredEditableRow(field, editableEvent)).join("")}</tbody>
      </table>
      <table class="clp-details-table">
        <thead><tr><th>Campo</th><th>Valor</th></tr></thead>
        <tbody>${Object.entries(detailsItem).map(([key, value]) => `
          <tr>
            <th scope="row">${escapeHtml(key)}</th>
            <td>${key === "imageUrl" && typeof value === "string" && isUsableImageUrl(value)
              ? `<a class="clp-details-image-link" href="${escapeHtml(value)}" target="_blank" rel="noopener">Abrir imagem correta</a><pre>${escapeHtml(value)}</pre>`
              : `<pre>${escapeHtml(formatIgnoredDetailValue(value))}</pre>`}</td>
          </tr>
        `).join("")}</tbody>
      </table>
    `;
    state.ignoredDetailsModal.hidden = false;
    state.ignoredDetailsModal.setAttribute("aria-hidden", "false");
    const closeButton = state.ignoredDetailsModal.querySelector('[data-role="ignored-details-close"]');
    if (closeButton instanceof HTMLElement) closeButton.focus();
  }

  function renderIgnoredEditableRow(field, event) {
    const value = event?.[field.key];
    const inputValue = value == null ? "" : String(value);
    let control;
    if (field.type === "textarea") {
      control = `<textarea data-role="ignored-edit-field" data-field="${escapeHtml(field.key)}" rows="2">${escapeHtml(inputValue)}</textarea>`;
    }
    else if (field.type === "status") {
      const options = [
        ["unknown", "Sem resultado"],
        ["open", "Em andamento"],
        ["sold", "Vendido"],
        ["conditional", "Condicional"],
        ["not_sold", "Não vendido"],
      ];
      control = `<select data-role="ignored-edit-field" data-field="${escapeHtml(field.key)}">${options.map(([option, label]) => `<option value="${option}"${inputValue === option ? " selected" : ""}>${label}</option>`).join("")}</select>`;
    }
    else {
      const type = field.type === "number" ? "text" : field.type;
      control = `<input type="${type}" data-role="ignored-edit-field" data-field="${escapeHtml(field.key)}" value="${escapeHtml(inputValue)}">`;
    }
    return `<tr><th scope="row">${escapeHtml(field.label)}</th><td>${control}</td></tr>`;
  }

  function readIgnoredEditedEvent(item) {
    const baseEvent = getIgnoredStoredEvent(item);
    if (!baseEvent || !state.ignoredDetailsModal) return baseEvent;

    const event = { ...baseEvent };
    const storedImageUrl = getIgnoredStoredImageUrl(item);
    if (storedImageUrl) event.imageUrl = storedImageUrl;
    for (const control of state.ignoredDetailsModal.querySelectorAll('[data-role="ignored-edit-field"]')) {
      if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement)) continue;
      const field = control.getAttribute("data-field");
      if (!field) continue;
      const value = control.value.trim();
      if (field === "bid" || field === "fipe") {
        const number = parseMoney(value);
        event[field] = number;
        event[`${field}Raw`] = number == null ? null : formatMoneyValue(number);
      }
      else if (field === "saleStatus") {
        event[field] = ["unknown", "open", "sold", "conditional", "not_sold"].includes(value) ? value : "unknown";
      }
      else {
        event[field] = value || null;
      }
    }
    event.manualDecision = "save";
    event.observedAt = new Date().toISOString();
    return event;
  }

  function saveIgnoredEditsLocally(item, editedEvent) {
    if (!isRecord(item) || !isRecord(editedEvent)) return null;

    const items = readLocalCaptureItems();
    const id = String(item._id ?? "");
    const identityKey = ignoredItemKey(item);
    const index = items.findIndex((candidate) => (id && String(candidate?._id ?? "") === id)
      || (identityKey && ignoredItemKey(candidate) === identityKey));
    if (index < 0) return null;

    const savedAt = new Date().toISOString();
    const pending = mergeCaptureSummaryFields(items[index], editedEvent);
    delete pending.resolvedAt;
    delete pending.resolution;
    const updated = {
      ...pending,
      status: "pending",
      manualDecision: "save",
      pendingFinalUpdate: false,
      saveStatus: "local-edits-pending-sync",
      reason: "Alterações salvas somente no JSON local · sincronização pendente",
      lastDecisionAt: savedAt,
    };
    items[index] = updated;
    state.ignoredItems = items;
    const persisted = writeLocalCaptureItems(items);
    if (state.ignoredPanel && !state.ignoredPanel.hidden) renderIgnoredLots();
    updateIgnoredButton();
    return { item: updated, persisted };
  }

  function saveIgnoredDetailsEdits(button) {
    const id = button?.getAttribute("data-id");
    if (!id) return;
    const item = state.ignoredItems.find((candidate) => String(candidate?._id ?? "") === id);
    if (!item) return;

    button.disabled = true;
    button.textContent = "💾 Salvando local...";
    try {
      const result = saveIgnoredEditsLocally(item, readIgnoredEditedEvent(item));
      state.saveMessage = result?.persisted === false
        ? "Alterações mantidas nesta aba · exporte o JSON antes de fechar"
        : result ? "Alterações salvas no JSON local · Sync pendente" : "Não foi possível atualizar o JSON local";
      if (result) showIgnoredDetails({ getAttribute: (name) => name === "data-id" ? id : null });
      renderSummary(getCurrentPreviewEvent());
    }
    finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = "💾 Salvar alterações";
      }
    }
  }

  function closeIgnoredDetails() {
    if (!state.ignoredDetailsModal) return;
    state.ignoredDetailsModal.hidden = true;
    state.ignoredDetailsModal.setAttribute("aria-hidden", "true");
  }

  async function syncIgnoredLot(button) {
    const id = button?.getAttribute("data-id");
    if (!id) return;

    const item = state.ignoredItems.find((candidate) => String(candidate?._id ?? "") === id);
    if (!item) return;

    button.disabled = true;
    button.textContent = "🔄 Sincronizando...";
    try {
      const result = await saveIgnoredItem(item);
      state.saveMessage = result.status === "saved"
        ? result.pendingFinalUpdate ? "Sync concluído · aguardando resultado final" : "Sync concluído"
        : result.message ?? "Não foi possível sincronizar o lote";
      state.ignoredError = result.status === "saved" ? null : state.saveMessage;
      await refreshIgnoredLots();
      const updatedItem = state.ignoredItems.find((candidate) => String(candidate?._id ?? "") === id);
      if (updatedItem && state.ignoredDetailsModal && !state.ignoredDetailsModal.hidden) {
        showIgnoredDetails({ getAttribute: (name) => name === "data-id" ? id : null });
      }
      renderSummary(getCurrentPreviewEvent());
    }
    finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = "🔄 Sync";
      }
    }
  }

  function installRecaptureChannel() {
    if (state.recaptureChannel) return;
    if (typeof BroadcastChannel !== "function") return;

    try {
      state.recaptureChannel = new BroadcastChannel("picareta-live-auction-recapture");
      state.recaptureChannel.addEventListener("message", (event) => {
        const result = event.data;
        if (!isRecord(result) || result.type !== "LIVE_AUCTION_RECAPTURE_RESULT") return;

        const code = normalizeText(result.code);
        const vehicleUrl = normalizeText(result.vehicleUrl);
        const item = state.ignoredItems.find((candidate) => {
          const storedEvent = isRecord(candidate.lastEvent) ? candidate.lastEvent : candidate;
          return (code && normalizeText(candidate.code ?? storedEvent.code) === code)
            || (vehicleUrl && normalizeText(candidate.vehicleUrl ?? storedEvent.vehicleUrl) === vehicleUrl);
        });
        if (!item) return;

        state.saveMessage = result.ok
          ? (normalizeText(result.message) ?? "Lote atualizado automaticamente")
          : (normalizeText(result.message) ?? "Falha ao atualizar o lote na nova guia");
        if (result.ok) closeIgnoredDetails();
        void refreshIgnoredLots();
        renderSummary(getCurrentPreviewEvent());
      });
    }
    catch {
      state.recaptureChannel = null;
    }
  }

  function notifyRecaptureResult(result) {
    if (!state.recaptureChannel) return;
    try {
      state.recaptureChannel.postMessage({
        type: "LIVE_AUCTION_RECAPTURE_RESULT",
        ...result,
      });
    }
    catch {
      // A nova guia pode ser encerrada antes da comunicação entre as páginas.
    }
  }

  function updateIgnoredButton(payload = null) {
    if (!state.ignoredButton) return;
    const active = state.ignoredPanel && !state.ignoredPanel.hidden;
    const hasNewItem = isRecord(payload) && payload._id != null;
    const count = payload && Number.isFinite(Number(payload.total))
      ? Number(payload.total)
      : hasNewItem ? Math.max(1, state.ignoredItems.length) : state.ignoredItems.length;
    state.ignoredButton.dataset.active = String(Boolean(active));
    state.ignoredButton.dataset.hasItems = String(count > 0);
    state.ignoredButton.title = count > 0 ? `Lotes capturados (${count})` : "Abrir lotes capturados";
    state.ignoredButton.setAttribute("aria-label", state.ignoredButton.title);
  }

  function formatIgnoredDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "data desconhecida";
    return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  }

  function toggleSettingsPanel() {
    if (!state.settingsPanel) return;

    const opening = state.settingsPanel.hidden;
    if (opening) {
      closeAuditPanel();
      if (state.ignoredPanel && !state.ignoredPanel.hidden) closeIgnoredPanel();
      state.settingsDraft = cloneSettings(state.settings);
      renderSettingsForm();
    }

    state.settingsPanel.hidden = !opening;
    if (state.settingsButton) {
      state.settingsButton.dataset.active = String(opening);
      state.settingsButton.title = opening ? "Fechar configuração" : "Abrir configuração";
      state.settingsButton.setAttribute("aria-label", state.settingsButton.title);
    }
  }

  function renderSettingsForm() {
    renderSettingsStates();
    renderSettingsCategoryToggles();

    if (state.settingsCategoriesInput) {
      state.settingsCategoriesInput.value = state.settingsDraft.allowedCategories.join(", ");
    }

    if (state.settingsRequireStateInput) {
      state.settingsRequireStateInput.checked = state.settingsDraft.requireDetectedState;
    }

    if (state.settingsAllowTrucksInput) {
      state.settingsAllowTrucksInput.checked = state.settingsDraft.allowTrucks;
    }

    if (state.settingsAllowMotorcyclesInput) {
      state.settingsAllowMotorcyclesInput.checked = state.settingsDraft.allowMotorcycles;
    }

    if (state.settingsIgnoreLargeDamageInput) {
      state.settingsIgnoreLargeDamageInput.checked = state.settingsDraft.ignoreLargeDamage;
    }
  }

  function renderSettingsStates() {
    if (!state.settingsStatesContainer || !state.settingsDraft) return;

    state.settingsStatesContainer.innerHTML = SORTED_BRAZIL_STATE_CODES.map((uf) => {
      const active = state.settingsDraft.autoSaveStates.includes(uf);
      return `<button type="button" class="clp-settings-chip" data-role="settings-state-chip" data-uf="${uf}" data-active="${active}">${uf}</button>`;
    }).join("");
  }

  function toggleSettingsStateChip(chip) {
    if (!chip || !state.settingsDraft) return;

    const uf = chip.getAttribute("data-uf");
    if (!uf) return;

    const list = state.settingsDraft.autoSaveStates;
    const index = list.indexOf(uf);
    if (index === -1) list.push(uf);
    else list.splice(index, 1);

    renderSettingsStates();
  }

  function renderSettingsCategoryToggles() {
    if (!state.settingsCategoryTogglesContainer || !state.settingsDraft) return;

    state.settingsCategoryTogglesContainer.innerHTML = COPART_CATEGORY_OPTIONS.map(({ key, label }) => {
      const ignored = state.settingsDraft.ignoredCategories.includes(key);
      return `<button type="button" class="clp-settings-category-chip" data-role="settings-category-toggle" data-category="${key}" data-active="${ignored}" title="${ignored ? "Clique para aceitar" : "Clique para ignorar"} ${label}">${ignored ? "Ignorar " : "Aceitar "}${label}</button>`;
    }).join("");
  }

  function toggleSettingsCategory(button) {
    if (!button || !state.settingsDraft) return;

    const category = normalizeCategory(button.getAttribute("data-category"));
    if (!category) return;

    const list = state.settingsDraft.ignoredCategories;
    const index = list.indexOf(category);
    if (index === -1) list.push(category);
    else list.splice(index, 1);

    renderSettingsCategoryToggles();
  }

  function saveSettingsFromForm() {
    if (!state.settingsDraft) return;

    const categoriesRaw = state.settingsCategoriesInput?.value ?? "";
    const allowedCategories = categoriesRaw.split(",").map((value) => normalizeText(value)).filter(Boolean);
    const requireDetectedState = state.settingsRequireStateInput?.checked ?? DEFAULT_SETTINGS.requireDetectedState;
    const allowTrucks = state.settingsAllowTrucksInput?.checked ?? DEFAULT_SETTINGS.allowTrucks;
    const allowMotorcycles = state.settingsAllowMotorcyclesInput?.checked ?? DEFAULT_SETTINGS.allowMotorcycles;
    const ignoreLargeDamage = state.settingsIgnoreLargeDamageInput?.checked ?? DEFAULT_SETTINGS.ignoreLargeDamage;
    const ignoredCategories = [...new Set(state.settingsDraft.ignoredCategories.map((value) => normalizeCategory(value)).filter(Boolean))];

    state.settings = {
      autoSaveStates: state.settingsDraft.autoSaveStates.length > 0
        ? [...state.settingsDraft.autoSaveStates]
        : [...DEFAULT_SETTINGS.autoSaveStates],
      allowedCategories: allowedCategories.length > 0 ? allowedCategories : [...DEFAULT_SETTINGS.allowedCategories],
      ignoredCategories,
      allowTrucks,
      allowMotorcycles,
      ignoreLargeDamage,
      requireDetectedState,
    };
    writeStoredSettings(state.settings);
    state.saveMessage = "Configuracoes salvas";
    if (state.settingsPanel) state.settingsPanel.hidden = true;
    if (state.settingsButton) {
      state.settingsButton.dataset.active = "false";
      state.settingsButton.title = "Abrir configuração";
      state.settingsButton.setAttribute("aria-label", state.settingsButton.title);
    }
    renderSummary(getCurrentPreviewEvent());
  }

  function resetSettingsForm() {
    state.settingsDraft = cloneSettings(DEFAULT_SETTINGS);
    renderSettingsForm();
  }

  function getStorageKey(name) {
    return `liveAuctionCollector:${getActiveAdapter().id}:${name}`;
  }

  // O formato compacto remove apenas valores repetidos entre resumo e lastEvent.
  // A leitura reconstrói o mesmo JSON usado pela lista, exportação e ingestão.
  function encodeLocalCaptureItems(items) {
    return JSON.stringify({
      version: 2,
      items: items.map((item) => {
        if (!isRecord(item.lastEvent)) return [item, null, null];
        const { lastEvent, ...summary } = item;
        const differences = {};
        for (const [key, value] of Object.entries(lastEvent)) {
          if (!Object.hasOwn(summary, key) || JSON.stringify(summary[key]) !== JSON.stringify(value)) {
            differences[key] = value;
          }
        }
        return [summary, Object.keys(lastEvent), differences];
      }),
    });
  }

  function decodeLocalCaptureItems(raw) {
    const value = raw ? JSON.parse(raw) : [];
    if (Array.isArray(value)) return value.filter(isRecord);
    if (value?.version !== 2 || !Array.isArray(value.items)) throw new Error("Formato de histórico local inválido");
    return value.items.map(([summary, keys, differences]) => {
      if (!Array.isArray(keys)) return summary;
      return {
        ...summary,
        lastEvent: Object.fromEntries(keys.map((key) => [
          key, Object.hasOwn(differences, key) ? differences[key] : summary[key],
        ])),
      };
    });
  }

  function readLocalCaptureItems() {
    const key = getStorageKey("capturedLots:v1");
    const fallback = state.localCaptureFallback.get(key);
    if (fallback) return migrateLegacyPendingFinalCaptures([...fallback]);
    try {
      return migrateLegacyPendingFinalCaptures(decodeLocalCaptureItems(localStorage.getItem(key)));
    }
    catch {
      state.unreadableCaptureKeys.add(key);
      state.localCaptureError = "Falha ao ler o histórico local. Não limpe os dados do navegador.";
      return [];
    }
  }

  function migrateLegacyPendingFinalCaptures(items) {
    return items.map((item) => {
      const event = isRecord(item?.lastEvent) ? item.lastEvent : item;
      const manualSave = item?.manualDecision === "save" || event?.manualDecision === "save";
      const hasFinalResult = FINAL_SALE_STATUSES.has(event?.saleStatus ?? item?.saleStatus);
      if (!manualSave || hasFinalResult || !isResolvedIgnoredItem(item)) return item;

      const migrated = {
        ...item,
        status: "pending",
        pendingFinalUpdate: true,
        saveStatus: "saved-pending",
        reason: "Salvo na base · aguardando resultado final",
      };
      delete migrated.resolvedAt;
      return migrated;
    });
  }

  function writeLocalCaptureItems(items) {
    const key = getStorageKey("capturedLots:v1");
    try {
      if (state.unreadableCaptureKeys.has(key)) throw new Error("Histórico anterior preservado por falha de leitura");
      localStorage.setItem(key, encodeLocalCaptureItems(items));
      state.localCaptureFallback.delete(key);
      state.localCaptureError = null;
      void publishLocalCaptureSnapshots(items);
      return true;
    }
    catch (error) {
      // Mantém os lotes disponíveis para reconciliação, nova tentativa e exportação.
      state.localCaptureFallback.set(key, [...items]);
      // O snapshot da extensão usa chrome.storage e continua disponível para a
      // auditoria mesmo quando o localStorage da página atingiu o limite.
      void publishLocalCaptureSnapshots(items);
      if (!state.localCaptureError) console.warn("[live-auction-collector] armazenamento_local_falhou", error);
      state.localCaptureError = "Falha ao gravar histórico local. Novos dados estão só nesta aba; exporte o JSON antes de fechar ou recarregar.";
      return false;
    }
  }

  async function publishLocalCaptureSnapshots(items) {
    if (!canSendRuntimeMessage() || !Array.isArray(items)) return;
    const groups = new Map();
    for (const item of items) {
      const sessionKey = getAuctionSessionKey(item);
      if (!sessionKey) continue;
      const current = groups.get(sessionKey) ?? [];
      current.push(item);
      groups.set(sessionKey, current);
    }
    await sendRuntimeMessage({
      type: "LIVE_AUCTION_LOCAL_SNAPSHOT_PUBLISH",
      source: getActiveAdapter().source,
      snapshots: [...groups.entries()].map(([sessionKey, values]) => ({
        sessionKey,
        items: values,
        updatedAt: values.map((item) => Date.parse(item?.lastCapturedAt ?? item?.observedAt ?? ""))
          .filter(Number.isFinite)
          .sort((first, second) => second - first)[0] ?? Date.now(),
      })),
    });
  }

  function captureLocalLot(event, decision) {
    event = applyFinalSalePrice(normalizeCopartCaptureLot(event));
    if (event.source === "pestana" && event.captureReady !== false && event.auctionId && event.lot && isRecord(event.publishedFees)) {
      if (state.pestanaFees.size >= 2000) state.pestanaFees.delete(state.pestanaFees.keys().next().value);
      state.pestanaFees.set(`${event.auctionId}:${event.lot}`, { description: normalizeForMatch(event.description), terms: event.publishedFees });
    }
    const key = getDecisionKey(event);
    const signature = getObservedSignature(event);
    if (!key || !signature) return;

    const previousSignature = state.observedSignatures.get(key);
    const items = readLocalCaptureItems();
    const existingIndex = findExistingCaptureIndex(items, event, key);
    const existing = existingIndex >= 0 ? items[existingIndex] : null;
    const capturedAt = new Date().toISOString();
    const decisionData = {
      decisionMode: decision.mode,
      manualDecision: decision.manualDecision,
      saveStatus: decision.shouldSave ? "saving" : decision.pending ? "pending" : "not-saved",
      reason: decision.reason,
      lastDecisionAt: capturedAt,
    };

    if (previousSignature === signature && existing) {
      items[existingIndex] = { ...existing, ...decisionData };
      state.ignoredItems = items;
      if (writeLocalCaptureItems(items)) state.observedSignatures.set(key, signature);
      if (state.ignoredPanel && !state.ignoredPanel.hidden) renderIgnoredLots();
      return;
    }

    const eventToCapture = preserveResolvedFinalCapture(existing, event);
    const mergedEvent = mergeCapturedValues(existing, eventToCapture);
    const item = {
      ...(existing ?? {}),
      ...mergedEvent,
      ...decisionData,
      _id: existing?._id ?? `local:${key}`,
      identityKey: key,
      localOnly: true,
      captureType: decision.shouldSave || decision.pending ? "observed" : "ignored",
      status: existing?.status === "approved" || existing?.status === "resolved" ? existing.status : "pending",
      reason: decision.reason,
      firstCapturedAt: existing?.firstCapturedAt ?? capturedAt,
      lastCapturedAt: capturedAt,
      lastEvent: mergeCapturedValues(existing?.lastEvent, eventToCapture),
    };

    if (existingIndex >= 0) items[existingIndex] = item;
    else items.unshift(item);
    state.ignoredItems = items;
    if (writeLocalCaptureItems(items)) state.observedSignatures.set(key, signature);
    if (state.ignoredPanel && !state.ignoredPanel.hidden) renderIgnoredLots();
    updateIgnoredButton();
  }

  function findExistingCaptureIndex(items, event, key) {
    const code = normalizeLotCode(event.code);
    const auctionId = normalizeText(event.auctionId);
    const lot = normalizeText(event.lot);

    return items.findIndex((item) => {
      if (item.identityKey === key) return true;
      const itemCode = normalizeLotCode(item.code ?? item.lastEvent?.code);
      if (code && itemCode) return itemCode === code;
      return Boolean(auctionId && lot
        && normalizeText(item.auctionId) === auctionId
        && normalizeText(item.lot) === lot);
    });
  }

  function preserveResolvedFinalCapture(existing, event) {
    if (!isRecord(existing) || !isRecord(event) || !isResolvedIgnoredItem(existing)) return event;
    const storedEvent = isRecord(existing.lastEvent) ? existing.lastEvent : existing;
    if (!FINAL_SALE_STATUSES.has(storedEvent.saleStatus)) return event;

    // A confirmação Pestana pertence ao lote central e não repete seu número no texto.
    // Permita atualizar condicional -> vendido sem confundir o resultado com uma mensagem antiga de chat.
    const pestanaResult = {
      sold: /^ESTE LOTE FOI VENDIDO[!.]*$/,
      conditional: /^ESTE LOTE ESTA PENDENTE DE HOMOLOGACAO[!.]*$/,
      not_sold: /^ESTE LOTE NAO FOI VENDIDO[!.]*$/,
    };
    if (event.source === "pestana" && storedEvent.source === "pestana" && event.captureReady !== false
      && String(event.auctionId) === String(storedEvent.auctionId) && String(event.lot) === String(storedEvent.lot)
      && pestanaResult[event.saleStatus]?.test(normalizeForMatch(event.message ?? ""))) return event;

    // Na Freitas o status fica no mesmo quadro do lote aberto (#spnStatusLote) e já passou
    // pela estabilização de troca de lote; condicional -> vendido deve atualizar o registro.
    if (event.source === "freitas" && storedEvent.source === "freitas" && event.captureReady !== false
      && String(event.auctionId) === String(storedEvent.auctionId) && String(event.lot) === String(storedEvent.lot)
      && FREITAS_SALE_STATUS_BY_TEXT[normalizeFreitasStatusText(event.message)] === event.saleStatus) return event;

    const explicitFinal = parseFinalMessage(event.message);
    const explicitStatus = explicitFinal ? inferSaleStatus(explicitFinal.message) : null;
    const sameExplicitLot = explicitFinal?.lot
      && normalizeCopartLotIdentity(explicitFinal.lot, event.code ?? storedEvent.code)
        === normalizeCopartLotIdentity(event.lot ?? storedEvent.lot, event.code ?? storedEvent.code);
    if (sameExplicitLot && FINAL_SALE_STATUSES.has(explicitStatus)) return event;

    return {
      ...event,
      saleStatus: storedEvent.saleStatus,
      bid: storedEvent.bid,
      bidRaw: storedEvent.bidRaw,
      message: storedEvent.message,
      eventType: storedEvent.eventType,
    };
  }

  function markLocalCaptureResolved(event, resolution, pendingFinalUpdate = false) {
    const key = getDecisionKey(event);
    if (!key) return;

    const items = readLocalCaptureItems();
    const index = items.findIndex((item) => item.identityKey === key);
    if (index < 0) return;

    const savedAt = new Date().toISOString();
    const current = items[index];
    const updatedCapture = mergeCaptureSummaryFields(current, event);
    if (pendingFinalUpdate) {
      const withoutResolvedAt = { ...updatedCapture };
      delete withoutResolvedAt.resolvedAt;
      items[index] = {
        ...withoutResolvedAt,
        ...updatedCapture,
        status: "pending",
        resolution,
        pendingFinalUpdate: true,
        saveStatus: "saved-pending",
        reason: `${resolution} · aguardando resultado final`,
        lastSaveAttemptAt: savedAt,
      };
    }
    else {
      items[index] = {
        ...updatedCapture,
        status: "approved",
        resolution,
        pendingFinalUpdate: false,
        saveStatus: "saved",
        reason: `${resolution} · resultado: ${getSaleStatusLabel(event.saleStatus)}`,
        lastSaveAttemptAt: savedAt,
        resolvedAt: savedAt,
      };
    }
    state.ignoredItems = items;
    writeLocalCaptureItems(items);
    if (state.ignoredPanel && !state.ignoredPanel.hidden) renderIgnoredLots();
    updateIgnoredButton();
    if (!pendingFinalUpdate && !hasPendingFinalCaptures()) stopPendingFinalWatcher();
  }

  function mergeCaptureSummaryFields(item, event) {
    const lastEvent = mergeCapturedValues(item?.lastEvent, event);
    const updated = { ...item, lastEvent };
    for (const field of EDITABLE_CAPTURE_FIELDS) {
      if (lastEvent[field.key] != null) updated[field.key] = lastEvent[field.key];
    }
    for (const field of ["bidRaw", "fipeRaw", "imageUrl"]) {
      if (lastEvent[field] != null) updated[field] = lastEvent[field];
    }
    return updated;
  }

  function mergeCapturedValues(previous, next) {
    const merged = isRecord(previous) ? { ...previous } : {};
    if (!isRecord(next)) return merged;

    for (const [key, value] of Object.entries(next)) {
      if (value == null) continue;
      if (typeof value === "string" && !value.trim()) continue;
      if (key === "imageUrl" && !isUsableImageUrl(value)) continue;
      merged[key] = value;
    }
    return merged;
  }

  function readStoredBoolean(key, defaultValue = false) {
    try {
      const storedValue = localStorage.getItem(key);
      return storedValue == null ? defaultValue : storedValue === "1";
    }
    catch {
      return defaultValue;
    }
  }

  function readStoredSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return cloneSettings(DEFAULT_SETTINGS);

      const parsed = JSON.parse(raw);
      const autoSaveStates = Array.isArray(parsed?.autoSaveStates)
        ? parsed.autoSaveStates.filter((uf) => BRAZIL_STATE_CODES.has(uf))
        : [];
      const allowedCategories = Array.isArray(parsed?.allowedCategories)
        ? parsed.allowedCategories.map((value) => normalizeText(value)).filter(Boolean)
        : [];
      const ignoredCategories = Array.isArray(parsed?.ignoredCategories)
        ? parsed.ignoredCategories.map((value) => normalizeCategory(value)).filter(Boolean)
        : [];

      return {
        autoSaveStates: autoSaveStates.length > 0 ? autoSaveStates : [...DEFAULT_SETTINGS.autoSaveStates],
        allowedCategories: allowedCategories.length > 0 ? allowedCategories : [...DEFAULT_SETTINGS.allowedCategories],
        ignoredCategories: [...new Set(ignoredCategories)],
        allowTrucks: typeof parsed?.allowTrucks === "boolean" ? parsed.allowTrucks : DEFAULT_SETTINGS.allowTrucks,
        allowMotorcycles: typeof parsed?.allowMotorcycles === "boolean" ? parsed.allowMotorcycles : DEFAULT_SETTINGS.allowMotorcycles,
        ignoreLargeDamage: typeof parsed?.ignoreLargeDamage === "boolean" ? parsed.ignoreLargeDamage : DEFAULT_SETTINGS.ignoreLargeDamage,
        requireDetectedState: typeof parsed?.requireDetectedState === "boolean"
          ? parsed.requireDetectedState
          : DEFAULT_SETTINGS.requireDetectedState,
      };
    }
    catch {
      return cloneSettings(DEFAULT_SETTINGS);
    }
  }

  function writeStoredSettings(settings) {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    }
    catch {
      // Storage pode estar indisponivel em alguns contextos.
    }
  }

  function cloneSettings(settings) {
    return {
      autoSaveStates: [...settings.autoSaveStates],
      allowedCategories: [...settings.allowedCategories],
      ignoredCategories: [...settings.ignoredCategories],
      allowTrucks: settings.allowTrucks,
      allowMotorcycles: settings.allowMotorcycles,
      ignoreLargeDamage: settings.ignoreLargeDamage,
      requireDetectedState: settings.requireDetectedState,
    };
  }

  function writeStoredBoolean(key, value) {
    try {
      if (value) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
    }
    catch {
      // Storage pode estar indisponivel em alguns contextos.
    }
  }

  function getCurrentPreviewEvent() {
    try {
      return JSON.parse(state.preview.textContent ?? "{}");
    }
    catch {
      return createEmptyEvent();
    }
  }

  function getEventSignature(event) {
    return JSON.stringify({
      source: event.source,
      auctionId: event.auctionId,
      lot: event.lot,
      code: event.code,
      brand: event.brand,
      model: event.model,
      yearModel: event.yearModel,
      description: event.description,
      captureReady: event.captureReady,
      category: event.category,
      damage: event.damage,
      condition: event.condition,
      yard: event.yard,
      consignor: event.consignor,
      chassisRaw: event.chassisRaw,
      bidRaw: event.bidRaw,
      fipe: event.fipe,
      fipeRaw: event.fipeRaw,
      saleStatus: event.saleStatus,
      message: event.message,
      imageUrl: event.imageUrl,
      publishedFees: event.publishedFees,
    });
  }

  function getDecisionKey(event) {
    const source = normalizeText(event.source) ?? getActiveAdapter().source;
    if (source === "pestana" && event.auctionId && event.lot) return `${source}:auction:${event.auctionId}:lot:${event.lot}`;
    const code = normalizeLotCode(event.code);
    if (code) return `${source}:code:${code}`;

    const auctionId = normalizeText(event.auctionId);
    const lot = normalizeText(event.lot);
    if (auctionId && lot) return `${source}:auction:${auctionId}:lot:${lot}`;

    return null;
  }

  function getVehicleIdentityKey(event) {
    if (!isRecord(event)) return null;

    const source = normalizeText(event.source) ?? getActiveAdapter().source;
    const decisionKey = getDecisionKey(event);
    const vehicleUrl = normalizeText(event.vehicleUrl);
    const descriptor = [event.brand, event.model, event.yearModel]
      .map(value => normalizeForMatch(value))
      .filter(Boolean)
      .join("|") || normalizeForMatch(event.description);
    const identity = decisionKey ?? (vehicleUrl ? `${source}:url:${vehicleUrl}` : null);
    if (!identity && !descriptor) return null;

    return `${identity ?? source}:vehicle:${descriptor ?? ""}`;
  }

  function prepareVehicleTransition(event) {
    const nextKey = getAnalysisLotKey(event);
    if (!nextKey || nextKey === state.currentVehicleKey) return false;

    const changedVehicle = state.currentVehicleKey !== "";
    state.currentVehicleKey = nextKey;
    if (!changedVehicle) return false;

    resetFinancialSimulation();
    resetAssistantAnalysis();
    state.feeEstimateContext = null;
    state.feeEstimateSignature = "";
    state.feeEstimateRequestId += 1;
    return true;
  }

  function resetAssistantAnalysis() {
    if (state.assistantTimer) window.clearTimeout(state.assistantTimer);
    state.assistantTimer = null;
    state.assistant = null;
    state.assistantError = null;
    state.assistantLoading = false;
    state.assistantSignature = "";
    state.assistantFeeSignature = "";
    state.assistantFailure = null;
    state.assistantBidContext = null;
    state.assistantPendingSignature = "";
    state.assistantRequestId += 1;
  }

  function getManualDecision() {
    return "auto";
  }

  async function maybeSaveEvent(event, options = {}) {
    event = applyFipeOverride(event);
    event = applyFinalSalePrice(normalizeCopartCaptureLot(event));
    event = { ...event, auctionUrl: getCaptureAuctionRoomUrl(event) };
    const capture = findLocalCapture(event);
    const storedEvent = isRecord(capture?.lastEvent) ? capture.lastEvent : capture;
    const effectiveEvent = storedEvent
      ? mergeCapturedValues(storedEvent, event.source === "copart" ? preserveResolvedFinalCapture(capture, event) : event)
      : event;
    if (capture?.saveStatus === "local-edits-pending-sync" && !options.manualSave) {
      const message = "Alterações locais aguardando Sync";
      const changed = state.saveMessage !== message;
      state.saveMessage = message;
      return changed;
    }
    let decision = getSaveDecision(effectiveEvent);

    if (options.manualSave) {
      const manualBlock = !effectiveEvent.code && !effectiveEvent.vehicleUrl && !(effectiveEvent.source === "pestana" && effectiveEvent.auctionId && effectiveEvent.lot)
        ? "Sem codigo/link"
        : !effectiveEvent.brand || !effectiveEvent.model ? "Sem marca/modelo" : null;
      decision = manualBlock
        ? {
            mode: "manual",
            manualDecision: "save",
            shouldSave: false,
            pending: false,
            reason: manualBlock,
          }
        : {
            mode: "manual",
            manualDecision: "save",
            shouldSave: true,
            pending: false,
            reason: "Salvo manualmente",
          };
    }
    else if ((capture?.pendingFinalUpdate || (options.reconcileFinal && isResolvedIgnoredItem(capture)))
      && FINAL_SALE_STATUSES.has(effectiveEvent.saleStatus)) {
      decision = {
        mode: "manual",
        manualDecision: "save",
        shouldSave: true,
        pending: false,
        reason: "Atualizando lote salvo antes do resultado final",
      };
    }

    captureLocalLot(effectiveEvent, decision);
    if (!decision.shouldSave) {
      const changed = state.saveMessage !== decision.reason;
      state.saveMessage = decision.reason;
      if (changed) {
        logCollector("nao_enviado", event, {
          decisionMode: decision.mode,
          manualDecision: decision.manualDecision,
          message: decision.reason,
        });
      }
      if (!decision.pending) void recordIgnoredEvent(event, decision.reason, decision.mode, decision.manualDecision);
      return changed;
    }

    const eventToSave = {
      ...effectiveEvent,
      auctionSessionKey: getAuctionSessionKey(effectiveEvent),
      shareFinalResult: FINAL_SALE_STATUSES.has(effectiveEvent.saleStatus)
        && Boolean(getWhatsappOptInKey(effectiveEvent))
        && readStoredBoolean(getWhatsappOptInKey(effectiveEvent)),
      manualDecision: decision.manualDecision,
      decisionMode: decision.mode,
      allowedStates: [...state.settings.autoSaveStates],
    };
    const signature = getSaveSignature(eventToSave);
    const retryPendingSync = (options.manualSave || options.retryDelivery) && capture?.saveStatus === "sync-pending";
    if (state.lastSavedSignature === signature && !retryPendingSync) {
      if (capture?.saveStatus === "sync-pending") {
        const pendingLabel = "Salvo no Bot · Picareta aguardando sincronização";
        const changed = state.saveMessage !== pendingLabel;
        state.saveMessage = pendingLabel;
        return changed;
      }

      const awaitingFinal = !FINAL_SALE_STATUSES.has(eventToSave.saleStatus);
      markLocalCaptureResolved(eventToSave, "Salvo na base", awaitingFinal);
      if (awaitingFinal) startPendingFinalWatcher();
      const savedLabel = awaitingFinal ? "Salvo na base · aguardando resultado final" : "Salvo na base";
      const changed = state.saveMessage !== savedLabel;
      state.saveMessage = savedLabel;
      return changed;
    }

    if (state.savingSignature === signature) {
      const changed = state.saveMessage !== "Salvando";
      state.saveMessage = "Salvando";
      return changed;
    }

    state.savingSignature = signature;
    state.saveMessage = "Salvando";
    renderSaveCurrentButton();

    try {
      logCollector("post", eventToSave, {
        endpoint: getIngestEndpoint(),
        decisionMode: decision.mode,
        decisionReason: decision.reason,
      });

      const headers = {
        "Content-Type": "application/json",
      };

      const response = await sendIngestEvent(eventToSave, headers);
      const responseBody = response.body ?? null;

      if (!response.ok) {
        state.saveMessage = getIngestErrorMessage(responseBody) ?? "Falha ao salvar";
        updateLocalCaptureDiagnostic(eventToSave, {
          saveStatus: "error",
          reason: state.saveMessage,
          lastSaveAttemptAt: new Date().toISOString(),
        });
        logCollector("post_falhou", eventToSave, {
          status: response.status,
          decisionMode: decision.mode,
          message: state.saveMessage,
        });
        return true;
      }

      const accepted = Number(responseBody?.accepted ?? 0);
      if (!isRecord(responseBody) || accepted < 1) {
        state.saveMessage = getIngestErrorMessage(responseBody) ?? "O lote não foi aceito pelo banco";
        updateLocalCaptureDiagnostic(eventToSave, {
          saveStatus: "not-saved",
          reason: state.saveMessage,
          lastSaveAttemptAt: new Date().toISOString(),
        });
        logCollector("post_nao_aceito", eventToSave, {
          status: response.status,
          decisionMode: decision.mode,
          message: state.saveMessage,
        });
        return true;
      }

      if (responseBody.picaretaSynced === false) {
        const message = getPicaretaSyncPendingMessage(responseBody);
        state.lastSavedSignature = signature;
        state.saveMessage = "Salvo no Bot · Picareta aguardando sincronização";
        markLocalCaptureSyncPending(eventToSave, message);
        logCollector("picareta_sincronizacao_pendente", eventToSave, {
          status: response.status,
          decisionMode: decision.mode,
          message,
        });
        return true;
      }

      state.lastSavedSignature = signature;
      state.savedCount += 1;
      const awaitingFinal = !FINAL_SALE_STATUSES.has(eventToSave.saleStatus);
      state.saveMessage = awaitingFinal ? "Salvo na base · aguardando resultado final" : "Salvo na base";
      markLocalCaptureResolved(eventToSave, "Salvo na base", awaitingFinal);
      if (awaitingFinal) startPendingFinalWatcher();
      logCollector("salvo", eventToSave, {
        status: response.status,
        decisionMode: decision.mode,
        response: summarizeIngestResponse(responseBody),
      });
      return true;
    }
    catch (error) {
      state.saveMessage = "Backend indisponivel";
      updateLocalCaptureDiagnostic(eventToSave, {
        saveStatus: "error",
        reason: error instanceof Error ? error.message : "Erro desconhecido",
        lastSaveAttemptAt: new Date().toISOString(),
      });
      logCollector("post_erro", eventToSave, {
        decisionMode: decision.mode,
        message: error instanceof Error ? error.message : "Erro desconhecido",
      });
      return true;
    }
    finally {
      if (state.savingSignature === signature) state.savingSignature = "";
      renderSaveCurrentButton();
    }
  }

  function findLocalCapture(event) {
    const key = getDecisionKey(event);
    if (!key) return null;
    return readLocalCaptureItems().find((item) => findExistingCaptureIndex([item], event, key) === 0) ?? null;
  }

  async function retryLocalCaptureDelivery(currentEvent) {
    if (!state.authenticated || state.localRetryRunning || Date.now() < state.nextLocalRetryAt) return 0;
    state.localRetryRunning = true;
    state.nextLocalRetryAt = Date.now() + 30_000;
    let retried = 0;
    try {
      const currentSession = getAuctionSessionKey(currentEvent);
      const pending = readLocalCaptureItems().filter(item => {
        if (getAuctionSessionKey(item) !== currentSession) return false;
        if (!["error", "sync-pending", "saving"].includes(item.saveStatus)) return false;
        const attemptedAt = Date.parse(item.lastSaveAttemptAt ?? item.lastDecisionAt ?? "");
        return !Number.isFinite(attemptedAt) || Date.now() - attemptedAt >= 30_000;
      }).slice(0, 3);
      for (const item of pending) {
        const event = isRecord(item.lastEvent) ? item.lastEvent : item;
        if (!FINAL_SALE_STATUSES.has(event.saleStatus)) continue;
        // Retentar transporte não equivale a uma nova aprovação manual.
        await maybeSaveEvent(event, { retryDelivery: true });
        retried += 1;
      }
      return retried;
    } finally {
      state.localRetryRunning = false;
    }
  }

  async function reconcilePendingChatResults(currentEvent) {
    if (currentEvent?.source !== "copart") return 0;

    const sessionKey = getAuctionSessionKey(currentEvent);
    let archivedEvents = [];
    if (sessionKey && canSendRuntimeMessage()) {
      const cache = state.reconciliationLogCache;
      if (!cache || cache.sessionKey !== sessionKey || Date.now() - cache.loadedAt >= 3_000) {
        const response = await sendRuntimeMessage({ type: "LIVE_AUCTION_LOG_LIST", sessionKey });
        if (response?.ok === true && Array.isArray(response.body?.events)) {
          state.reconciliationLogCache = { sessionKey, loadedAt: Date.now(), events: response.body.events };
        }
      }
      archivedEvents = state.reconciliationLogCache?.sessionKey === sessionKey
        ? state.reconciliationLogCache.events : [];
    }
    const archived = archivedEvents
      .filter(event => event.sessionKey === sessionKey && isSystemAuctionMessage(event.rawText))
      .map(event => ({ message: event.rawText, at: Date.parse(event.observedAt) || 0, sequence: Number(event.sequence) || 0 }));
    const recordedByMessage = new Map(archived.map(event => [event.message, event]));
    // "Lote N não foi vendido" não informa valor; o último lance registrado no
    // log do mesmo lote é o valor final do não vendido.
    const lastLoggedBidByLot = new Map();
    for (const event of [...archivedEvents].sort((first, second) => (Number(first.sequence) || 0) - (Number(second.sequence) || 0))) {
      const amount = Number(event.amount);
      // "Lance inicial" é o preço de abertura definido pelo leiloeiro, não um lance recebido.
      if (event.sessionKey !== sessionKey || !/\bNovo lance\b/i.test(event.rawText ?? "")
        || !Number.isFinite(amount) || amount <= 0) continue;
      const lot = normalizeCopartLotIdentity(event.lot, null);
      if (lot) lastLoggedBidByLot.set(lot, amount);
    }
    const visible = getSystemMessages().map((message, index) => {
      // Uma mensagem antiga ainda visível mantém a data do log: não pode
      // sobrescrever uma correção posterior que já saiu da área do chat.
      const recorded = recordedByMessage.get(message);
      return recorded ?? { message, at: Date.now(), sequence: index };
    });
    const latestFinalByLot = new Map();
    let order = 0;
    for (const { message, at } of [...archived, ...visible]
      .sort((first, second) => first.at - second.at || first.sequence - second.sequence)) {
      // O leiloeiro pode reabrir um lote já encerrado ("Próximo lote 41" depois de
      // "Lote 41 não foi vendido"). O resultado anterior deixa de valer até o novo.
      const reopenedLot = message.match(/\bPr[oó]ximo lote\s+([A-Za-z0-9.-]+)/i)?.[1];
      if (reopenedLot) {
        latestFinalByLot.delete(normalizeCopartLotIdentity(reopenedLot, null));
        continue;
      }
      const final = parseFinalMessage(message);
      if (!final || !FINAL_SALE_STATUSES.has(inferSaleStatus(final.message))) continue;
      latestFinalByLot.set(normalizeCopartLotIdentity(final.lot, null), {
        ...final, observedAt: new Date(at).toISOString(), order: order++,
      });
    }
    if (latestFinalByLot.size === 0) return 0;

    let items = readLocalCaptureItems();
    const currentAuctionId = normalizeText(currentEvent.auctionId);
    if (!currentAuctionId) return 0;
    // Resultado observado sem captura vira pendência local identificável,
    // nunca um veículo inventado ou um descarte silencioso.
    for (const [lot, final] of latestFinalByLot) {
      if (!lot) continue;
      const known = items.some(item => {
        const stored = isRecord(item.lastEvent) ? item.lastEvent : item;
        if (normalizeText(stored.auctionId ?? item.auctionId) !== currentAuctionId) return false;
        return normalizeCopartLotIdentity(stored.lot ?? item.lot, stored.code ?? item.code)
          === normalizeCopartLotIdentity(lot, stored.code ?? item.code);
      });
      if (known) continue;
      const pending = {
        source: "copart", auctionId: currentAuctionId, lot, code: null,
        vehicleUrl: null, brand: null, model: null, description: null,
        saleStatus: inferSaleStatus(final.message),
        bid: final.bidRaw ? parseMoney(final.bidRaw) : null, bidRaw: final.bidRaw,
        message: final.message, observedAt: final.observedAt, eventType: "sale",
      };
      captureLocalLot(pending, getSaveDecision(pending));
    }
    items = readLocalCaptureItems();
    let resolvedCount = 0;

    // Uma captura salva continua elegível para correções posteriores do chat.
    // Se várias mensagens forem relidas, use só a última para cada lote.
    const reconciledLots = new Set();
    const chatOrder = item => {
      const stored = isRecord(item?.lastEvent) ? item.lastEvent : item;
      const code = stored.code ?? item.code;
      const lot = normalizeCopartLotIdentity(stored.lot ?? item.lot, code);
      return Math.max(latestFinalByLot.get(lot)?.order ?? -1,
        code ? latestFinalByLot.get(`${lot}${code}`)?.order ?? -1 : -1);
    };
    for (const item of [...items].sort((first, second) => chatOrder(first) - chatOrder(second)
      || captureStartedAt(first) - captureStartedAt(second))) {
      const storedEvent = isRecord(item?.lastEvent) ? item.lastEvent : item;
      if (!isRecord(storedEvent) || normalizeText(storedEvent.source ?? item.source) !== "copart") continue;
      const itemAuctionId = normalizeText(storedEvent.auctionId ?? item.auctionId);
      if (!currentAuctionId || !itemAuctionId || currentAuctionId !== itemAuctionId) continue;
      const code = storedEvent.code ?? item.code;
      const lot = normalizeCopartLotIdentity(storedEvent.lot ?? item.lot, code);
      if (!lot) continue;
      const lotKey = `${itemAuctionId}:${lot}`;
      if (reconciledLots.has(lotKey)) continue;
      const final = [latestFinalByLot.get(lot), code ? latestFinalByLot.get(`${lot}${code}`) : null]
        .filter(Boolean).sort((first, second) => first.order - second.order).at(-1);
      if (!final) continue;
      reconciledLots.add(lotKey);
      const finalStatus = inferSaleStatus(final.message);
      const loggedBid = finalStatus === "not_sold" && !final.bidRaw ? lastLoggedBidByLot.get(lot) ?? null : null;
      const finalBid = final.bidRaw ? parseMoney(final.bidRaw) : loggedBid ?? storedEvent.bid;
      const finalBidRaw = final.bidRaw
        ?? (loggedBid != null ? `R$ ${loggedBid.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : storedEvent.bidRaw);
      if (storedEvent.saleStatus === finalStatus && storedEvent.bid === finalBid
        && storedEvent.message === final.message && storedEvent.lot === lot
        && item.saveStatus === "saved") continue;

      const itemKey = ignoredItemKey(item) ?? `copart:lot:${lot}`;
      if (state.reconcilingChatLots.has(itemKey)) continue;
      state.reconcilingChatLots.add(itemKey);

      try {
        const saleStatus = finalStatus;
        const finalEvent = {
          ...storedEvent,
          lot,
          saleStatus,
          eventType: inferEventType({
            bid: finalBid,
            saleStatus,
            message: final.message,
          }),
          bid: finalBid,
          bidRaw: finalBidRaw,
          message: final.message,
          observedAt: final.observedAt,
        };

        await maybeSaveEvent(finalEvent, { reconcileFinal: true });
        const updatedItems = readLocalCaptureItems();
        const updatedItem = updatedItems.find((candidate) => ignoredItemKey(candidate) === itemKey);
        if (updatedItem && isResolvedIgnoredItem(updatedItem)) {
          const resolved = await resolveIgnoredItem(updatedItem);
          if (resolved) resolvedCount += 1;
        }
      }
      finally {
        state.reconcilingChatLots.delete(itemKey);
      }
    }

    if (resolvedCount > 0 && state.ignoredPanel && !state.ignoredPanel.hidden) {
      await refreshIgnoredLots();
    }

    return resolvedCount;
  }

  async function sendIngestEvent(event, headers) {
    if (canSendRuntimeMessage()) {
      return sendRuntimeMessage({
        type: "LIVE_AUCTION_INGEST_EVENT",
        endpoint: getIngestEndpoint(),
        headers,
        event,
      });
    }

    const response = await fetch(getIngestEndpoint(), {
      method: "POST",
      headers,
      body: JSON.stringify(event),
    });
    const body = await response.json().catch(() => null);

    return {
      ok: response.ok,
      status: response.status,
      body,
    };
  }

  async function requestLocalApi(path, options = {}) {
    const endpoint = new URL(path, DATABASE_INGEST_ENDPOINT).toString();
    const method = options.method === "GET" || options.method === "PATCH" ? options.method : "POST";
    const headers = {
      "Content-Type": "application/json",
    };

    if (canSendRuntimeMessage()) {
      return sendRuntimeMessage({
        type: "LIVE_AUCTION_API_REQUEST",
        endpoint,
        method,
        headers,
        body: options.body ?? null,
      });
    }

    try {
      const response = await fetch(endpoint, {
        method,
        headers,
        body: method === "GET" ? undefined : JSON.stringify(options.body ?? null),
      });
      const body = await response.json().catch(() => null);
      return {
        ok: response.ok,
        status: response.status,
        body,
      };
    }
    catch (error) {
      return {
        ok: false,
        status: 0,
        body: { message: error instanceof Error ? error.message : "Backend indisponível" },
      };
    }
  }

  async function recordIgnoredEvent(event, reason, decisionMode, manualDecision) {
    const key = getDecisionKey(event);
    if (!key) return;

    const signature = `${key}:${reason}:${event.saleStatus ?? ""}:${event.category ?? ""}`;
    if (state.ignoredSignatures.get(key) === signature) return;
    state.ignoredSignatures.set(key, signature);

    const response = await requestLocalApi("/api/vehicles/ignored-lots", {
      method: "POST",
      body: {
        event: {
          ...event,
          manualDecision: manualDecision ?? event.manualDecision ?? getManualDecision(event),
        },
        reason,
        decisionMode,
      },
    });

    if (response.ok && isRecord(response.body?.item)) {
      const item = response.body.item;
      const itemId = String(item._id ?? "");
      const existingIndex = state.ignoredItems.findIndex((candidate) => candidate.identityKey === item.identityKey
        || String(candidate?._id ?? "") === itemId);
      if (existingIndex >= 0) {
        state.ignoredItems[existingIndex] = { ...state.ignoredItems[existingIndex], ...item };
      } else {
        state.ignoredItems.unshift(item);
      }
      writeLocalCaptureItems(state.ignoredItems);
      if (state.ignoredPanel && !state.ignoredPanel.hidden) renderIgnoredLots();
      state.saveMessage = "Ignorado e salvo na lista";
      renderSummary(getCurrentPreviewEvent());
      updateIgnoredButton(response.body.item);
      return;
    }

    logCollector("registro_ignorado_falhou", event, {
      reason,
      message: getApiErrorMessage(response.body) ?? "Não foi possível registrar o lote ignorado",
    });
    if (state.ignoredSignatures.get(key) === signature) state.ignoredSignatures.delete(key);
  }

  function getObservedSignature(event) {
    const key = getDecisionKey(event);
    if (!key) return null;

    return `${key}:${JSON.stringify({
      auctionId: event.auctionId ?? null,
      lot: event.lot ?? null,
      code: event.code ?? null,
      description: event.description ?? null,
      version: event.version ?? null,
      yearModel: event.yearModel ?? null,
      brand: event.brand ?? null,
      model: event.model ?? null,
      category: event.category ?? null,
      fipe: event.fipe ?? null,
      fipeRaw: event.fipeRaw ?? null,
      damage: event.damage ?? null,
      condition: event.condition ?? null,
      yard: event.yard ?? null,
      consignor: event.consignor ?? null,
      bid: event.bid ?? null,
      bidRaw: event.bidRaw ?? null,
      saleStatus: event.saleStatus ?? null,
      imageUrl: event.imageUrl ?? null,
      vehicleUrl: event.vehicleUrl ?? null,
      message: event.message ?? null,
      publishedFees: event.publishedFees ?? null,
    })}`;
  }

  function canSendRuntimeMessage() {
    try {
      return typeof globalThis.chrome?.runtime?.sendMessage === "function";
    }
    catch {
      return false;
    }
  }

  function getExtensionVersion() {
    try {
      return chrome.runtime.getManifest().version;
    }
    catch {
      return "desconhecida";
    }
  }

  function sendRuntimeMessage(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          try {
            const runtimeError = chrome.runtime.lastError;
            if (runtimeError) {
              resolve(buildRuntimeFailure(runtimeError));
              return;
            }

            resolve(isRecord(response) ? response : buildRuntimeFailure("Sem resposta do service worker"));
          }
          catch (error) {
            resolve(buildRuntimeFailure(error));
          }
        });
      }
      catch (error) {
        resolve(buildRuntimeFailure(error));
      }
    });
  }

  function buildRuntimeFailure(error) {
    const rawMessage = error instanceof Error
      ? error.message
      : typeof error === "string" ? error : "Falha na comunica\u00e7\u00e3o da extens\u00e3o";
    const message = /extension context invalidated/i.test(rawMessage)
      ? "Extens\u00e3o atualizada. Recarregue esta p\u00e1gina."
      : rawMessage;

    return {
      ok: false,
      status: 0,
      body: { message },
    };
  }

  function getApiErrorMessage(value) {
    if (!isRecord(value)) return null;
    if (typeof value.message === "string" && value.message.trim()) return value.message.trim().slice(0, 160);
    if (typeof value.statusMessage === "string" && value.statusMessage.trim()) return value.statusMessage.trim().slice(0, 160);
    return null;
  }

  function logCollector(action, event, extra = {}) {
    const payload = {
      at: new Date().toISOString(),
      source: event.source ?? getActiveAdapter().source,
      auctionId: event.auctionId ?? null,
      lot: event.lot ?? null,
      code: event.code ?? null,
      brand: event.brand ?? null,
      model: event.model ?? null,
      category: event.category ?? null,
      yearModel: event.yearModel ?? null,
      damage: event.damage ?? null,
      condition: event.condition ?? null,
      yard: event.yard ?? null,
      consignor: event.consignor ?? null,
      imageUrl: event.imageUrl ?? null,
      saleStatus: event.saleStatus ?? null,
      manualDecision: event.manualDecision ?? getManualDecision(event),
      bidRaw: event.bidRaw ?? null,
      fipeRaw: event.fipeRaw ?? null,
      ...extra,
    };

    console.info(`[live-auction-collector] ${action}`, payload);
  }

  function summarizeIngestResponse(responseBody) {
    if (!isRecord(responseBody)) return null;
    const firstVehicle = Array.isArray(responseBody.vehicles) && isRecord(responseBody.vehicles[0])
      ? responseBody.vehicles[0]
      : null;

    return {
      accepted: responseBody.accepted ?? null,
      inserted: responseBody.inserted ?? null,
      updated: responseBody.updated ?? null,
      skipped: Array.isArray(responseBody.skipped) ? responseBody.skipped.length : null,
      vehicle: firstVehicle
        ? {
            brand: firstVehicle.brand ?? null,
            model: firstVehicle.model ?? null,
            category: firstVehicle.category ?? null,
            year: firstVehicle.year ?? null,
            damage: firstVehicle.damage ?? null,
            yard: firstVehicle.yard ?? null,
            consignor: firstVehicle.consignor ?? null,
            manualDecision: firstVehicle.manualDecision ?? null,
          }
        : null,
    };
  }

  function getPicaretaSyncPendingMessage(responseBody) {
    return responseBody?.picaretaSyncError
      ? `Lote salvo no Bot, mas não foi sincronizado com o Picareta: ${responseBody.picaretaSyncError}`
      : "Lote salvo no Bot, mas não foi sincronizado com o Picareta.";
  }

  function captureStartedAt(item) {
    const value = item?.firstCapturedAt ?? item?.lastCapturedAt ?? item?.lastDecisionAt;
    const timestamp = value ? new Date(value).getTime() : Number.NaN;
    return Number.isFinite(timestamp) ? timestamp : Number.MAX_SAFE_INTEGER;
  }

  function getSaveDecision(event) {
    const hardReason = getHardSaveBlockReason(event);
    const softReason = getSoftSaveBlockReason(event);
    const onlyWaitingResult = hardReason === "Aguardando resultado";
    if (hardReason === "Sem codigo/link" || hardReason === "Sem marca/modelo"
      || softReason === "Sem categoria" || softReason === "Sem estado") {
      return { mode: "auto", manualDecision: "auto", shouldSave: false, pending: true,
        reason: hardReason && !onlyWaitingResult ? hardReason : softReason };
    }

    const favorite = getFavoriteLot(event);

    if (onlyWaitingResult) {
      if (softReason && !favorite) {
        return {
          mode: "auto",
          manualDecision: "auto",
          shouldSave: false,
          pending: false,
          reason: softReason,
        };
      }

      return {
        mode: "auto",
        manualDecision: "auto",
        shouldSave: false,
        pending: true,
        reason: favorite ? "Aguardando resultado final" : "Salvará quando identificar o resultado final",
      };
    }

    if (hardReason) {
      return {
        mode: "auto",
        manualDecision: "auto",
        shouldSave: false,
        pending: false,
        reason: hardReason,
      };
    }

    if (softReason && favorite) {
      // Lote favoritado no Picareta é salvo mesmo fora dos filtros fracos
      // para o resultado chegar ao grupo do WhatsApp.
      return {
        mode: "favorite",
        manualDecision: "save",
        shouldSave: true,
        pending: false,
        reason: "Favorito aprovado",
      };
    }

    if (softReason) {
      return {
        mode: "auto",
        manualDecision: "auto",
        shouldSave: false,
        pending: false,
        reason: softReason,
      };
    }

    return {
      // manualDecision "save" (nao "auto") para que o servidor honre as regras
      // configuradas aqui (estados/categorias) em vez do proprio limite fixo dele.
      mode: "auto",
      manualDecision: "save",
      shouldSave: true,
      pending: false,
      reason: "Regra automatica aprovada",
    };
  }

  function getHardSaveBlockReason(event) {
    if (!FINAL_SALE_STATUSES.has(event.saleStatus)) return "Aguardando resultado";
    if (!event.code && !event.vehicleUrl && !(event.source === "pestana" && event.auctionId && event.lot)) return "Sem codigo/link";
    if (!event.brand || !event.model) return "Sem marca/modelo";

    return null;
  }

  function getSoftSaveBlockReason(event) {
    if (state.settings.ignoreLargeDamage && isBlockedDamage(event)) return "Grande monta ignorada";

    const adapter = getAdapterForEvent(event);
    if (adapter.id === "copart" || adapter.id === "pestana") {
      if (!event.category) return "Sem categoria";
      if (!isAllowedCategory(event.category)) return `Categoria ignorada: ${event.category}`;
    }

    const stateBlockReason = getStateBlockReason(event);
    if (stateBlockReason) return stateBlockReason;

    return null;
  }

  function getStateBlockReason(event) {
    const stateCode = extractStateCode(event.yard)
      ?? (event.source === "sodre" ? extractStateCode(event.description) : null);
    if (!stateCode) return state.settings.requireDetectedState ? "Sem estado" : null;
    if (!state.settings.autoSaveStates.includes(stateCode)) return `Estado ignorado: ${stateCode} (configure em ⚙️ Config)`;

    return null;
  }

  function extractStateCode(value) {
    const text = normalizeText(value);
    if (!text) return null;

    const normalized = normalizeForMatch(text);
    const slashStateMatch = normalized.match(/\/\s*([A-Z]{2})(?=$|[\s,.;:)\-])/);
    if (slashStateMatch?.[1] && BRAZIL_STATE_CODES.has(slashStateMatch[1])) return slashStateMatch[1];

    const cityStateMatch = normalized.match(/^(.*?)\s*-\s*([A-Z]{2})$/);
    if (cityStateMatch?.[2]) return cityStateMatch[2];

    const addressMatch = normalized.match(/,\s*([^,]+?)\s*,\s*([A-Z]{2})(?:\b|,)/);
    if (addressMatch?.[2]) return addressMatch[2];

    const labeledStateMatch = normalized.match(/^(?:LOCAL DO LOTE|LOCAL|ESTADO|UF)?\s*:?\s*([A-Z]{2})$/);
    if (labeledStateMatch?.[1] && BRAZIL_STATE_CODES.has(labeledStateMatch[1])) return labeledStateMatch[1];

    return null;
  }

  function isAllowedCategory(category) {
    const normalized = normalizeCategory(category);
    if (!normalized) return false;

    if (state.settings.ignoredCategories.includes(normalized)) return false;

    // Estas categorias fazem parte da coleta principal e continuam aceitas
    // mesmo quando existe uma lista personalizada de categorias.
    if (normalized === "SUV GRANDES"
      || normalized === "UTILITARIOS PEQUENOS"
      || normalized === "UTILITARIOS GRANDES") return true;

    if (isTruckCategory(normalized)) return state.settings.allowTrucks;
    if (isMotorcycleCategory(normalized)) return state.settings.allowMotorcycles;

    if (state.settings.allowedCategories.length === 0) return true;

    return state.settings.allowedCategories.some((allowed) => normalizeCategory(allowed) === normalized);
  }

  function isBlockedDamage(event) {
    const text = normalizeForMatch([event.damage, event.condition, event.description].filter(Boolean).join(" "));
    return /GRANDE\s+MONTA|SUCATA|PERDA\s+TOTAL|IRRECUPERAVEL|RECUPERACAO\s+IMPOSSIVEL/.test(text);
  }

  function isTruckCategory(normalizedCategory) {
    return TRUCK_CATEGORY_KEYS.has(normalizedCategory)
      || normalizedCategory.startsWith("CAMINHAO ")
      || normalizedCategory.startsWith("CAMINHOES ")
      || normalizedCategory.startsWith("REBOCADOR ")
      || normalizedCategory.startsWith("ONIBUS ")
      || normalizedCategory.startsWith("MICROONIBUS ");
  }

  function isMotorcycleCategory(normalizedCategory) {
    return MOTORCYCLE_CATEGORY_KEYS.has(normalizedCategory)
      || normalizedCategory.startsWith("MOTO ")
      || normalizedCategory.startsWith("MOTOS ")
      || normalizedCategory.startsWith("MOTOCICLETA ")
      || normalizedCategory.startsWith("MOTOCICLETAS ");
  }

  function normalizeCategory(value) {
    return normalizeForMatch(value ?? "").replace(/[^A-Z0-9]+/g, " ").trim();
  }

  function getSaveSignature(event) {
    return JSON.stringify({
      endpoint: getIngestEndpoint(),
      source: event.source,
      auctionId: event.auctionId,
      auctionUrl: event.auctionUrl ?? null,
      lot: event.lot,
      code: event.code,
      consignor: event.consignor,
      condition: event.condition,
      saleStatus: event.saleStatus,
      manualDecision: event.manualDecision ?? getManualDecision(event),
      bidRaw: event.bidRaw,
      fipeRaw: event.fipeRaw,
      imageUrl: event.imageUrl,
    });
  }

  function getIngestEndpoint() {
    return DATABASE_INGEST_ENDPOINT;
  }

  function getIngestErrorMessage(responseBody) {
    if (!isRecord(responseBody)) return null;

    const data = responseBody.data;
    if (isRecord(data) && Array.isArray(data.skipped) && data.skipped.length > 0) {
      const firstSkipped = data.skipped[0];
      if (firstSkipped?.reason === "identidade_pestana_indisponivel") return "Aguardando confirmação do lote na Pestana. Tente Sync novamente.";
      if (isRecord(firstSkipped) && typeof firstSkipped.reason === "string") return `Ignorado: ${firstSkipped.reason}`;
    }

    if (typeof responseBody.message === "string" && responseBody.message.trim()) {
      return responseBody.message.trim().slice(0, 80);
    }

    return null;
  }

  function parseFrameMessage(value) {
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value);
    }
    catch {
      return null;
    }
  }

  function installFrameBridge() {
    window.addEventListener("message", (messageEvent) => {
      const data = parseFrameMessage(messageEvent.data);
      if (!isRecord(data) || (data.type !== "LIVE_AUCTION_PREVIEW_REQUEST" && data.type !== "COPART_PREVIEW_REQUEST")) return;

      state.markupCache = null;

      const event = buildPreviewEvent();
      const response = {
        type: "LIVE_AUCTION_PREVIEW_RESPONSE",
        requestId: data.requestId,
        event,
      };

      messageEvent.source?.postMessage(JSON.stringify(response), "*");
    });
  }

  function requestFrameSnapshots() {
    const frames = Array.from(getRootDocument().querySelectorAll("iframe"))
      .map((frame) => frame.contentWindow)
      .filter(Boolean);

    if (frames.length === 0) return Promise.resolve([]);

    const requestId = `live-auction-preview-${Date.now()}-${Math.random().toString(16).slice(2)}`;

    return new Promise((resolve) => {
      const events = [];
      const timeoutId = window.setTimeout(() => {
        window.removeEventListener("message", onMessage);
        resolve(events);
      }, 500);

      function onMessage(messageEvent) {
        const data = parseFrameMessage(messageEvent.data);
        if (!isRecord(data) || (data.type !== "LIVE_AUCTION_PREVIEW_RESPONSE" && data.type !== "COPART_PREVIEW_RESPONSE")) return;
        if (data.requestId !== requestId || !isRecord(data.event)) return;

        events.push(data.event);
      }

      window.addEventListener("message", onMessage);

      for (const frame of frames) {
        try {
          frame.postMessage(JSON.stringify({ type: "LIVE_AUCTION_PREVIEW_REQUEST", requestId }), "*");
        }
        catch {
          // Ignora frames inacessiveis.
        }
      }

      window.setTimeout(() => {
        window.clearTimeout(timeoutId);
        window.removeEventListener("message", onMessage);
        resolve(events);
      }, 220);
    });
  }

  function selectBestEvent(events, reference = null) {
    const compatibleEvents = reference
      ? events.filter((event) => event === reference || eventIdentityMatches(event, reference) !== false)
      : events;
    let best = compatibleEvents[0] ?? reference ?? createEmptyEvent();
    let bestScore = scoreEvent(best);

    for (const event of compatibleEvents.slice(1)) {
      const score = scoreEvent(event);
      if (score > bestScore) {
        best = event;
        bestScore = score;
      }
    }

    return best;
  }

  function scoreEvent(event) {
    if (!isRecord(event)) return 0;

    let score = 0;
    if (event.description) score += 5;
    if (event.code) score += 4;
    if (event.lot) score += 3;
    if (event.fipe != null || event.fipeRaw) score += 3;
    if (event.bid != null || event.bidRaw) score += 2;
    if (event.consignor) score += 1;
    if (event.message || event.saleStatus) score += 1;

    return score;
  }

  function mergeWithFallback(event, fallback) {
    if (eventIdentityMatches(event, fallback) === false) return fallback;
    const merged = { ...fallback, ...event };

    for (const [key, value] of Object.entries(fallback)) {
      if (merged[key] == null && value != null) merged[key] = value;
    }

    return merged;
  }

  function eventIdentityMatches(first, second) {
    if (!isRecord(first) || !isRecord(second)) return null;

    const firstSource = normalizeText(first.source);
    const secondSource = normalizeText(second.source);
    if (firstSource && secondSource && firstSource !== secondSource) return false;

    const firstUrl = normalizeText(first.vehicleUrl);
    const secondUrl = normalizeText(second.vehicleUrl);
    if (firstUrl && secondUrl) return firstUrl === secondUrl;

    const firstCode = normalizeText(first.code);
    const secondCode = normalizeText(second.code);
    if (firstCode && secondCode) return firstCode === secondCode;

    const firstAuction = normalizeText(first.auctionId);
    const secondAuction = normalizeText(second.auctionId);
    const firstLot = normalizeText(first.lot);
    const secondLot = normalizeText(second.lot);
    if (firstAuction && secondAuction && firstLot && secondLot) {
      return firstAuction === secondAuction && firstLot === secondLot;
    }

    if (firstLot && secondLot) return firstLot === secondLot;
    return null;
  }

  function stabilizeCopartLiveEvent(event) {
    // A Sodré troca título, status e foto em momentos diferentes; a mesma janela
    // de estabilização evita juntar o lote novo com dados do anterior.
    if (!isRecord(event) || !["copart", "sodre", "pestana", "freitas"].includes(event.source) || isIndividualLotPage()) return event;

    const identity = getAnalysisLotKey(event);
    if (!identity) return event;

    if (state.copartLiveIdentityKey !== identity) {
      state.copartLiveIdentityKey = identity;
      state.copartLiveIdentityReads = 1;
      state.copartLiveIdentityChangedAt = Date.now();
      return demoteUnstableCopartEvent(event);
    }

    state.copartLiveIdentityReads += 1;
    const settleMs = event.source === "freitas" ? FREITAS_LIVE_TRANSITION_SETTLE_MS : COPART_LIVE_TRANSITION_SETTLE_MS;
    if (Date.now() - state.copartLiveIdentityChangedAt < settleMs) {
      return demoteUnstableCopartEvent(event);
    }
    return event;
  }

  // Na Sodré o lote vem do título e o código da foto do slideshow, que costuma
  // trocar depois. Código já ligado a outro lote desta sessão (ou lote já ligado a
  // outro código) indica leitura em transição: o lote passa a ser identificado só
  // por leilão + lote, e a foto é descartada porque o Bot também derivaria dela o
  // código antigo. Assim a leitura nunca sobrescreve o lote anterior.
  function guardSodreLotIdentity(event) {
    if (!isRecord(event) || event.source !== "sodre") return event;
    if (isSodreLotPage()) return event;
    const auctionId = normalizeLotCode(event.auctionId);
    const lot = normalizeText(event.lot);
    const code = normalizeLotCode(event.code);
    if (!auctionId || !lot || !code) return event;

    const conflict = readLocalCaptureItems().some((item) => {
      if (!isRecord(item)) return false;
      if (normalizeLotCode(item.auctionId ?? item.lastEvent?.auctionId) !== auctionId) return false;
      const itemLot = normalizeText(item.lot ?? item.lastEvent?.lot);
      const itemCode = normalizeLotCode(item.code ?? item.lastEvent?.code);
      if (!itemLot || !itemCode) return false;
      return (itemCode === code) !== (itemLot === lot);
    });
    if (!conflict) return event;
    return { ...event, code: null, imageUrl: null, vehicleUrl: null, identityConflict: true };
  }

  function demoteUnstableCopartEvent(event) {
    return {
      ...event,
      bid: null,
      bidRaw: null,
      fipe: null,
      fipeRaw: null,
      saleStatus: "open",
      eventType: "snapshot",
      message: null,
      fipePercent: null,
      captureReady: false,
    };
  }

  function buildPreviewEvent() {
    const adapter = getActiveAdapter();
    state.adapter = adapter;

    if (adapter.id === "vipleiloes") return buildVipPreviewEvent();
    if (adapter.id === "sodre") return buildSodrePreviewEvent();
    if (adapter.id === "pestana") return buildPestanaPreviewEvent();
    if (adapter.id === "freitas") return buildFreitasPreviewEvent();
    return buildCopartPreviewEvent();
  }

  // Painel 4.0 da Freitas. A página www.../Leiloes/Painel só embute o iframe
  // painel4.../Leiloes/Pregao/:id (outra origem): o iframe responde pela ponte de frames
  // e o topo contribui apenas com o ID do leilão. O lance vem de #spnLoteMaiorLanceValor,
  // nunca do botão de próximo lance (#spnValorIncremento). A cidade exibida em
  // #spnUserLance é do licitante e não é coletada.
  function buildFreitasPreviewEvent() {
    const auctionId = findFreitasAuctionId();
    const lot = normalizeFreitasLot(findFirstText(["#spnLoteNumero"]));
    const description = readFreitasPlaceholderFree(findFirstText(["#spnDescricaoLote"]));
    const parsed = parseFreitasDescription(description);
    const statusText = readFreitasPlaceholderFree(findFirstText(["#spnStatusLote"]));
    const saleStatus = FREITAS_SALE_STATUS_BY_TEXT[normalizeFreitasStatusText(statusText)] ?? "open";
    const bidText = readFreitasPlaceholderFree(findFirstText(["#spnLoteMaiorLanceValor"]));
    const bidValue = parseMoney(bidText);
    const bid = bidValue > 0 ? bidValue : null;
    const options = readFreitasPlaceholderFree(findFirstText(["#spnOpcionaisLote"]));
    const notes = readFreitasPlaceholderFree(findFirstText(["#spnObsLote"]));
    const damageMatch = `${description ?? ""} ${notes ?? ""}`
      .match(/\b(?:PEQUENA|M[EÉ]DIA|GRANDE)\s+MONTA\b|\bSEM\s+MONTA\b|\bSUCATA\b|\bPERDA\s+TOTAL\b/i);
    const vehicleUrl = auctionId && lot
      ? `https://www.freitasleiloeiro.com.br/Leiloes/LoteDetalhes?leilaoId=${auctionId}&loteNumero=${lot}`
      : null;
    return {
      source: "freitas", auctionId,
      auctionUrl: auctionId ? `https://www.freitasleiloeiro.com.br/Leiloes/Painel?leilaoId=${auctionId}` : null,
      lot, code: null, description, brand: parsed?.brand ?? null, model: parsed?.model ?? null, version: null,
      yearModel: parsed?.yearModel ?? null, fuel: parsed?.fuel ?? null, category: null,
      damage: damageMatch ? normalizeText(damageMatch[0].toUpperCase()) : null,
      condition: options, yard: null, consignor: null,
      imageUrl: findFreitasLotImage(auctionId, lot),
      bid, bidRaw: bid != null ? `R$ ${bidText}` : null, fipe: null, fipeRaw: null, saleStatus,
      publishedFees: readFreitasPublishedFees(),
      eventType: inferEventType({ bid, saleStatus, message: statusText }),
      message: statusText, fipePercent: null, vehicleUrl,
      captureReady: Boolean(auctionId && lot && parsed), observedAt: new Date().toISOString(),
    };
  }

  function findFreitasAuctionId() {
    try {
      const url = new URL(location.href);
      const id = url.pathname.match(/^\/Leiloes\/Pregao\/([1-9]\d{0,9})\/?$/i)?.[1]
        ?? (/^\/Leiloes\/Painel\/?$/i.test(url.pathname) ? url.searchParams.get("leilaoId") : null);
      return id && /^[1-9]\d{0,9}$/.test(id) ? id : null;
    } catch { return null; }
  }

  function normalizeFreitasLot(value) {
    const text = normalizeText(value);
    return text && /^\d{1,6}$/.test(text) && Number(text) > 0 ? String(Number(text)) : null;
  }

  // O HTML inicial traz marcadores como "[Descrição do Lote]" e "[0.00]" até o primeiro GET.
  function readFreitasPlaceholderFree(value) {
    const text = normalizeText(value);
    return text && !/^\[[^\]]*\]$/.test(text) ? text : null;
  }

  function normalizeFreitasStatusText(value) {
    return normalizeForMatch(value ?? "").replace(/[!.]+$/, "").trim();
  }

  // Mesmo formato do scraper: "I/FORD FOCUS 2L FC FLEX, 12/13, PLACA: F__-___1, GASOLINA/ÁLCOOL, PRATA".
  function parseFreitasDescription(description) {
    if (!description) return null;
    const identity = description.replace(/^I\//i, "");
    const match = identity.match(/^([A-Z.]+)[/ ]([^,]+),\s*(\d{2}|\d{4})\s*\/\s*(\d{2}|\d{4})\b/i);
    if (!match) return null;
    const rawBrand = match[1].trim().toUpperCase();
    const toYear = (value) => {
      const year = Number(value);
      return year < 100 ? (year <= 30 ? 2000 : 1900) + year : year;
    };
    const segments = description.split(",").map(value => value.trim());
    return {
      brand: FREITAS_BRAND_ALIASES[rawBrand] ?? rawBrand,
      model: normalizeText(match[2]),
      yearModel: `${toYear(match[3])}/${toYear(match[4])}`,
      fuel: segments.find(value => /^(?:GASOL|ALC|ÁLC|DIESEL|FLEX|ELETR|HIBR|HÍBR)/i.test(value)) ?? null,
    };
  }

  // Galeria do lote no iframe #ifrSlideFotos (mesma origem do painel, lida por getElements).
  // A pasta do CDN repete leilão e lote: foto de outro lote ainda carregada é descartada.
  function findFreitasLotImage(auctionId, lot) {
    if (!auctionId || !lot) return null;
    for (const image of getElements([".carousel-item img", ".card-lotes img"])) {
      const url = normalizeImageUrl(image.currentSrc || image.getAttribute?.("src"));
      const match = url?.match(/\/LEILOES\/(\d+)\/FOTOS\/(\d+)\//i);
      if (match && String(Number(match[1])) === auctionId && String(Number(match[2])) === lot) return url;
    }
    return null;
  }

  // Comissão (%), despesas operacionais e logística publicadas no cabeçalho do lote.
  function readFreitasPublishedFees() {
    const parseDecimal = (value) => {
      const text = readFreitasPlaceholderFree(value);
      if (!text || !/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$|^\d+\.\d{1,2}$/.test(text)) return null;
      const number = Number(/,/.test(text) || /\.\d{3}/.test(text) ? text.replace(/\./g, "").replace(",", ".") : text);
      return Number.isFinite(number) && number >= 0 ? Math.round(number * 100) / 100 : null;
    };
    const percent = parseDecimal(findFirstText(["#spnPorcComissao"]));
    const expenses = parseDecimal(findFirstText(["#spnLoteDespAdm"]));
    const logistics = parseDecimal(findFirstText(["#spnLoteLogistica"]));
    if (percent == null || percent > 100 || expenses == null || logistics == null) return null;
    return { commissionRate: Math.round(percent * 100) / 10000, operationalExpenses: expenses, logistics };
  }

  function rememberFreitasYard(event, yard) {
    const value = normalizeText(yard);
    if (event?.source !== "freitas" || !event.auctionId || !event.lot || !event.description || !value) return;
    if (state.freitasYards.size >= 2000) state.freitasYards.delete(state.freitasYards.keys().next().value);
    state.freitasYards.set(`${event.auctionId}:${event.lot}`, { description: normalizeForMatch(event.description), yard: value });
  }

  // O painel não mostra o pátio. Reaproveita o pátio do veículo já raspado, devolvido
  // pela análise para o mesmo leilão/lote/título, para os filtros de UF.
  function applyFreitasKnownYard(event) {
    if (!isRecord(event) || event.source !== "freitas" || event.yard || !event.auctionId || !event.lot || !event.description) return event;
    const known = state.freitasYards.get(`${event.auctionId}:${event.lot}`);
    return known?.description === normalizeForMatch(event.description) ? { ...event, yard: known.yard } : event;
  }

  function usesPublishedFees(source) {
    return source === "pestana" || source === "freitas";
  }

  function getFeeEstimateTooltip(feeEstimate) {
    const base = `Comissão: ${formatMoneyValue(feeEstimate?.commission)} · Despesas operacionais: ${formatMoneyValue(feeEstimate?.operationalExpenses)}`;
    if (feeEstimate?.source === "pestana") return base;
    if (feeEstimate?.source === "freitas") return `${base} · Logística: ${formatMoneyValue(feeEstimate.logistics)}`;
    return "Valor total do lance com taxas";
  }

  function buildPestanaPreviewEvent() {
    const auctionId = findPestanaAuctionId();
    const title = findFirstText(["#loteHeader h1.descricao"]);
    const lot = findFirstText(["#loteHeader .lote-numero"])?.match(/^Lote\s+(\d+)$/i)?.[1] ?? null;
    const fields = {};
    for (const element of getElements(["#content-leilao-live .carateristica-item"])) {
      if (!isVisibleElement(element)) continue;
      const text = normalizeText(element.textContent);
      const colon = text?.indexOf(":") ?? -1;
      if (colon > 0) fields[normalizeForMatch(text.slice(0, colon)).replace(/[^A-Z0-9]/g, "")] = normalizeText(text.slice(colon + 1));
    }
    const brandRaw = fields.MARCA;
    const aliases = { VW: "VOLKSWAGEN", GM: "CHEVROLET", "MERCEDES BENZ": "MERCEDES-BENZ" };
    const brand = brandRaw ? aliases[normalizeForMatch(brandRaw)] ?? brandRaw.toUpperCase() : null;
    const version = fields.VERSAO ?? null;
    const model = fields.MODELO ? [fields.MODELO, version && !normalizeForMatch(fields.MODELO).includes(normalizeForMatch(version)) ? version : null].filter(Boolean).join(" ") : null;
    const yearModel = fields.ANO && fields.MOD ? `${fields.ANO}/${fields.MOD}` : fields.MOD ?? null;
    const statuses = {
      VENDIDO: "sold", ARREMATADO: "sold", CONDICIONAL: "conditional", "EM CONDICIONAL": "conditional", "NAO VENDIDO": "not_sold",
      "ESTE LOTE FOI VENDIDO": "sold", "ESTE LOTE ESTA PENDENTE DE HOMOLOGACAO": "conditional", "ESTE LOTE NAO FOI VENDIDO": "not_sold",
    };
    const statusKey = text => normalizeForMatch(text ?? "").replace(/[!.]+$/, "").trim();
    // O portal substitui o formulário por h2 ao finalizar. "Lance atual" é só o título do histórico.
    const result = getElements(["#content-leilao-live .right h2", "#content-leilao-live .right .clock", "#loteHeader .clock"])
      .filter(isVisibleElement).map(element => normalizeText(element.textContent)).find(text => statuses[statusKey(text)]);
    const statusText = result ?? findFirstText(["#label-lance"]);
    const saleStatus = statuses[statusKey(statusText)] ?? "open";
    // Só o vencedor do histórico: "Seu lance", incremento e total incluem a próxima oferta.
    const winner = getElements(["#content-leilao-live .numeroLanceVencedor"]).find(isVisibleElement);
    const bidRaw = extractMoneyText(winner?.parentElement?.parentElement?.querySelector(".valorLance")?.textContent);
    const bidValue = parseMoney(bidRaw);
    const bid = bidValue > 0 ? bidValue : null;
    const fipeRaw = extractMoneyText(fields.FIPE ?? fields.VALORFIPE);
    const fipeValue = parseMoney(fipeRaw);
    const fipe = fipeValue > 0 ? fipeValue : null;
    const categoryKey = normalizeForMatch(fields.TIPO ?? "");
    const category = /^(?:AUTOMOVEL|CARRO|VEICULO)$/.test(categoryKey) ? "Automóveis"
      : /^(?:MOTO|MOTOCICLETA)$/.test(categoryKey) ? "Motocicletas"
      : /CAMINHAO|TRATOR|ONIBUS/.test(categoryKey) ? "Caminhões" : fields.TIPO ?? null;
    const damage = /^(?:NAO SE APLICA|NAO INFORMADO)$/.test(normalizeForMatch(fields.MONTA ?? "")) ? null : fields.MONTA ?? null;
    const yard = findFirstText(["#loteHeader .lote-details"])?.match(/\/\s*([A-Z]{2})\s*$/)?.[1] ?? null;
    const image = getElements(["#content-leilao-live .containerImg img.print-image"]).find(isVisibleElement);
    const imageUrl = normalizeImageUrl(image?.currentSrc || image?.getAttribute("src"));
    const matchesTitle = title && brandRaw && fields.MODELO
      && normalizeForMatch(title).startsWith(normalizeForMatch(brandRaw))
      && normalizeForMatch(title).includes(normalizeForMatch(fields.MODELO))
      && (!fields.MOD || normalizeForMatch(title).includes(fields.MOD));
    const knownIdentity = state.pestanaIdentities.get(`${auctionId}:${lot}`);
    const identity = knownIdentity?.description === normalizeForMatch(title) ? knownIdentity : null;
    const knownFees = state.pestanaFees.get(`${auctionId}:${lot}`);
    const publishedFees = readPestanaPublishedFees()
      ?? (knownFees?.description === normalizeForMatch(title) ? knownFees.terms : null);
    return {
      source: "pestana", auctionId, auctionUrl: auctionId ? `https://www.pestanaleiloes.com.br/agenda-de-leiloes/${auctionId}/aovivo` : null,
      lot, code: identity?.code ?? null, description: title, brand, model, version, yearModel, category,
      damage, condition: [fields.CONDICAODOBEM, fields.ORIGEM].filter(Boolean).join(" · ") || null,
      yard, consignor: findFirstText(["#loteHeader .gtm-nome-parceiro"]), imageUrl,
      bid, bidRaw, fipe, fipeRaw, saleStatus,
      publishedFees,
      eventType: inferEventType({ bid, saleStatus, message: statusText }),
      message: statusText, fipePercent: calculatePercent(bid, fipe), vehicleUrl: identity?.url ?? null,
      // O DOM não publica o ID global: o backend resolve leilão + número pela API pública.
      captureReady: Boolean(auctionId && lot && matchesTitle), observedAt: new Date().toISOString(),
    };
  }

  function readPestanaPublishedFees() {
    const totalRow = getElements(["#content-leilao-live .right .valor-total-taxas"]).find(isVisibleElement);
    if (!totalRow) return null;
    const values = {};
    for (const row of Array.from(totalRow.parentElement?.children ?? [])) {
      if (!isVisibleElement(row) || row.children?.length !== 2) continue;
      const label = normalizeForMatch(row.children[0].textContent ?? "");
      const raw = extractMoneyText(row.children[1].textContent);
      if (!raw) continue;
      const value = Number(raw.replace(/[^\d,.]/g, "").replace(/\./g, "").replace(",", "."));
      if (Number.isFinite(value) && value >= 0) values[label] = value;
    }
    const bid = values.LANCE, commission = values.COMISSAO, expenses = values["DESPESAS OPERACIONAIS"], total = values["VALOR A SER PAGO"];
    if (!(bid > 0) || commission == null || expenses == null || total == null) return null;
    // A cotação é da oferta do formulário. Extraia a regra, sem usá-la como lance atual.
    const rate = Math.round(commission / bid * 10000) / 10000;
    if (rate < 0 || rate > 1 || Math.abs(Math.round(bid * rate * 100) / 100 - commission) > 0.011
      || Math.abs(bid + commission + expenses - total) > 0.011) return null;
    return { commissionRate: rate, operationalExpenses: expenses };
  }

  function findPestanaAuctionId() {
    try {
      const url = new URL(location.href);
      const id = url.pathname.match(/^\/agenda-de-leiloes\/([1-9]\d*)\/aovivo\/?$/i)?.[1];
      if (id) return id;
      return null;
    } catch { return null; }
  }

  function rememberPestanaIdentity(event, value) {
    if (event?.source !== "pestana" || !event.auctionId || !event.lot || !event.description || !value) return;
    try {
      const url = new URL(value);
      const match = url.pathname.match(/^\/agenda-de-leiloes\/([1-9]\d*)\/([1-9]\d*)(?:\/[^/]+)?\/?$/);
      if (url.origin !== "https://www.pestanaleiloes.com.br" || url.username || url.password || match?.[1] !== String(event.auctionId)) return;
      if (state.pestanaIdentities.size >= 2000) state.pestanaIdentities.delete(state.pestanaIdentities.keys().next().value);
      state.pestanaIdentities.set(`${event.auctionId}:${event.lot}`, { code: match[2], url: `${url.origin}/agenda-de-leiloes/${match[1]}/${match[2]}`, description: normalizeForMatch(event.description) });
    } catch { /* Sem identificação confirmada, o backend continua resolvendo por leilão/lote. */ }
  }

  async function capturePestanaAuditSnapshot(event) {
    const sessionKey = getAuctionSessionKey(event);
    const signature = `${sessionKey}:${event.lot}:${event.saleStatus}:${event.bid ?? "sem-lance"}`;
    const lotKey = `${sessionKey}:${event.lot}`;
    if (!sessionKey || state.pestanaAuditSignature === signature) return;
    const kind = event.saleStatus === "sold" ? "lot_sold" : event.saleStatus === "conditional" ? "lot_conditional"
      : event.saleStatus === "not_sold" ? "lot_not_sold" : state.pestanaAuditLotKey !== lotKey ? "lot_opened" : "bid_updated";
    const sequence = state.chatAuditSequence + 1;
    const dedupeKey = `pestana-dom:${signature}:${sequence}`;
    const rawText = `Lote ${event.lot}: ${event.message ?? "Em acompanhamento"}${event.bidRaw ? ` · ${event.bidRaw}` : ""}`;
    const response = await sendRuntimeMessage({ type: "LIVE_AUCTION_LOG_EVENTS", events: [{
      schemaVersion: 1, sessionKey, source: "pestana", auctionId: event.auctionId,
      sessionLabel: buildChatAuditSessionLabel("pestana", event.auctionId), sequence,
      observedAt: event.observedAt, rawText, normalizedText: normalizeForMatch(rawText), kind,
      lot: event.lot, code: event.code, amount: event.bid, parserVersion: CHAT_AUDIT_PARSER_VERSION,
      vehicleUrl: event.vehicleUrl, description: event.description, consignor: event.consignor, yard: event.yard,
      extensionVersion: getExtensionVersion(), dedupeKey,
    }] });
    if (response?.ok === true) {
      state.chatAuditSequence = sequence;
      state.pestanaAuditSignature = signature;
      state.pestanaAuditLotKey = lotKey;
    }
  }

  function buildCopartPreviewEvent() {
    const detail = extractCurrentVehicleDetail();
    const pageCode = findCopartLotCodeFromUrl();
    const lotVaga = detail.lot
      ? { lot: detail.lot, auctionId: null }
      : parseCopartLotVaga(getSearchText());
    const auctionLot = parseAuctionAndLot(detail.auctionLotRaw);
    const currentLot = normalizeCopartLotIdentity(
      normalizeCopartLotCandidate(coalesceText(lotVaga?.lot, auctionLot.lot, detail.lot)),
      coalesceText(detail.code, pageCode),
    );
    const chat = extractChatState(currentLot);
    const visibleStatus = findVisibleStatusText();
    const visibleSaleStatus = inferSaleStatus(visibleStatus);
    const visibleHasFinalStatus = FINAL_SALE_STATUSES.has(visibleSaleStatus);
    const statusText = visibleHasFinalStatus
      ? visibleStatus
      : coalesceText(chat.finalForCurrentLot?.message, visibleStatus, chat.message);
    // A tela pode continuar exibindo o lance inicial/atual depois que o chat
    // registra o resultado. No encerramento, o valor da mensagem final é a
    // fonte correta para `bid` e, no backend, para `soldPrice`.
    const finalBidRaw = currentLot && chat.finalForCurrentLot?.lot
      && normalizeText(chat.finalForCurrentLot.lot) === normalizeText(currentLot)
      ? chat.finalForCurrentLot.bidRaw
      : null;
    const bidRaw = coalesceText(
      finalBidRaw,
      findCurrentBidRaw(),
      chat.bidRaw,
    );
    const bid = parseMoney(bidRaw);
    const fipe = parseMoney(detail.fipeRaw);
    const saleStatus = inferSaleStatus(statusText);
    const code = coalesceText(normalizeLotCode(detail.code), normalizeLotCode(pageCode));
    const individualPage = pageCode != null;
    const description = coalesceText(detail.description, [detail.brand, detail.model].filter(Boolean).join(" "));
    const lot = normalizeCopartLotIdentity(normalizeCopartLotCandidate(individualPage
      ? coalesceText(currentLot, auctionLot.lot, detail.lot)
      : coalesceText(currentLot, chat.lot, auctionLot.lot, detail.lot)), code);

    return {
      source: "copart",
      // O ID da URL identifica a sala ao vivo e permanece estável. O campo
      // "Leilão / Lote" pode aparecer depois e trazer outro identificador,
      // o que antes dividia o mesmo pregão em duas sessões de auditoria.
      auctionId: coalesceText(findAuctionId(), auctionLot.auctionId),
      lot,
      code,
      description,
      version: detail.version ?? null,
      yearModel: detail.yearModel ?? null,
      brand: detail.brand ?? null,
      model: detail.model ?? null,
      category: detail.category ?? null,
      fipe,
      fipeRaw: detail.fipeRaw ?? null,
      damage: detail.damage ?? null,
      condition: detail.condition ?? null,
      yard: detail.yard ?? null,
      consignor: detail.consignor ?? null,
      chassisRaw: detail.chassisRaw ?? null,
      bid,
      bidRaw,
      saleStatus,
      eventType: inferEventType({ bid, saleStatus, message: statusText }),
      fipePercent: bid != null && fipe != null && fipe > 0 ? Math.round((bid / fipe) * 100) : null,
      imageUrl: findImageUrl(getImagesBelongingToOtherCopartLots(code)),
      vehicleUrl: pageCode ? buildCopartVehicleUrl(pageCode) : buildCopartVehicleUrl(code),
      message: statusText,
      observedAt: new Date().toISOString(),
    };
  }

  function buildVipPreviewEvent() {
    const details = extractVipDetailTable();
    const title = coalesceText(
      findFirstText(["[data-bind-carrossel-anunciotitulo]"]),
      details.veiculo,
    );
    const brandModel = parseVipBrandModel(title, findFirstText(["[data-bind-carrossel-anunciosubtitulo2]"]));
    const auctionId = coalesceText(
      findInputValue(["#evo-hidden-eventocodigo"]),
      findInputValue(["#evo-hidden-uriamigavel"]),
      findVipAuctionIdFromUrl(),
    );
    const lot = coalesceText(
      findInputValue(["#evo-hidden-anuncionumero"]),
      details.numeroDoLote,
      extractLotNumber(findFirstText(["#evo-numerolote-titulo", "[data-bind-carrossel-anunciotitulonumeroanuncio]"])),
    );
    const slug = findInputValue(["#evo-hidden-anunciouriamigavel"]);
    const code = coalesceText(details.codigo, slug);
    const yearModel = normalizeYearModel(coalesceText(
      findFirstText(["[data-bind-carrossel-anunciosubtitulo1]"]),
      details.ano,
    ));
    const bidRaw = coalesceText(
      extractMoneyText(findFirstText(["#evo-oferta-valoratual"])),
      extractMoneyText(findFirstText(["#evo-transmissao-anunciohistorico li"])),
    );
    const bid = parseMoney(bidRaw);
    const primaryStatusText = findVipPrimaryStatusText();
    const statusText = buildVipStatusText(primaryStatusText);
    const saleStatus = inferVipSaleStatus(primaryStatusText, statusText);
    const yard = coalesceText(details.localizacao, findVipLotState());
    const condition = coalesceText(details.procedencia, details.condicao, details.funcionandoNaEntrada);
    const damage = coalesceText(details.tipoDeMonta, details.monta, "Sem monta");

    return {
      source: "vipleiloes",
      auctionId,
      lot,
      code,
      description: title,
      version: null,
      yearModel,
      brand: brandModel.brand,
      model: brandModel.model,
      category: "Automóveis",
      fipe: null,
      fipeRaw: null,
      damage,
      condition,
      yard,
      consignor: details.comitente ?? null,
      bid,
      bidRaw,
      saleStatus,
      eventType: inferEventType({ bid, saleStatus, message: statusText }),
      fipePercent: null,
      imageUrl: findVipImageUrl(),
      vehicleUrl: buildVipVehicleUrl(slug, auctionId, lot),
      message: statusText,
      observedAt: new Date().toISOString(),
    };
  }

  function extractVipDetailTable() {
    const values = {};

    for (const table of getElements(["#evo-detalhesanuncio-tabela", "#evo-carrossel-principaisinformacoes"]).slice(0, 6)) {
      for (const row of safeQueryAll(table, "tr")) {
        const label = normalizeDetailKey(row.querySelector("th")?.textContent);
        const value = normalizeText(row.querySelector("td")?.textContent);

        if (label && value && values[label] == null) values[label] = value;
      }
    }

    return values;
  }

  function parseVipBrandModel(title, brandHint) {
    const normalizedTitle = normalizeText(title);
    const normalizedBrandHint = normalizeText(brandHint);
    const titleParts = normalizedTitle?.split(/\s+-\s+/).map((part) => normalizeText(part)).filter(Boolean) ?? [];
    const brand = normalizedBrandHint ?? titleParts[0] ?? null;
    let model = titleParts.length > 1 ? titleParts.slice(1).join(" - ") : null;

    if (!model && normalizedTitle && brand) {
      const regex = new RegExp(`^${escapeRegExp(brand)}\\s*-?\\s*`, "i");
      model = normalizeText(normalizedTitle.replace(regex, ""));
    }

    return {
      brand,
      model: normalizeText(model) ?? normalizedTitle,
    };
  }

  function findVipPrimaryStatusText() {
    return findFirstText(["#evo-transmissao-anunciosituacao"]);
  }

  function buildVipStatusText(primaryStatusText) {
    const parts = [
      primaryStatusText,
      findFirstText(["#evo-oferta-tipo"]),
      findFirstText(["#evo-oferta-descricao"]),
      findFirstText(["#evo-oferta-vencedor"]),
      normalizeVipMessage(findFirstText(["#evo-transmissao-texto-anunciomensagem"])),
      ...findVipHistoryTexts(),
    ].map((value) => normalizeText(value)).filter(Boolean);

    return uniqueTexts(parts).join(" | ") || null;
  }

  function findVipHistoryTexts() {
    const texts = [];
    const elements = getElements(["#evo-transmissao-anunciohistorico li"]);
    const candidates = [...elements.slice(0, 4), ...elements.slice(-4)];

    for (const element of candidates) {
      const text = normalizeText(element.textContent);
      if (text) texts.push(text);
    }

    return texts;
  }

  function normalizeVipMessage(value) {
    const text = normalizeText(value);
    if (!text || normalizeForMatch(text) === "SEM MENSAGEM PARA EXIBIR") return null;

    return text;
  }

  function inferVipSaleStatus(primaryStatus, message) {
    const primaryText = normalizeForMatch(primaryStatus ?? "");
    const text = normalizeForMatch(message ?? "");

    if (primaryText.includes("CONDICIONAL")) return "conditional";
    if (primaryText.includes("REPASSE") || primaryText.includes("NAO VENDIDO") || primaryText.includes("NAO FOI VENDIDO")) return "not_sold";
    if (primaryText.includes("VENDIDO") || primaryText.includes("ARREMATADO")) return "sold";
    if (primaryText.includes("EM PREGAO") || primaryText.includes("DOU LHE") || primaryText.includes("DOU-LHE") || primaryText.includes("ABERTO")) return "open";

    if (text.includes("CONDICIONAL") || text.includes("EM ANALISE")) return "conditional";
    if (text.includes("REPASSE") || text.includes("NAO VENDIDO") || text.includes("SEM LANCE") || text.includes("RETIRADO") || text.includes("CANCELADO")) return "not_sold";
    if (text.includes("VENDIDO") || text.includes("ARREMATADO") || text.includes("LANCE VENCEDOR") || text.includes("VENCEDOR")) return "sold";
    if (text.includes("EM PREGAO") || text.includes("DOU LHE") || text.includes("DOU-LHE") || text.includes("ABERTO") || text.includes("LANCE") || text.includes("VALOR ATUAL")) return "open";

    return null;
  }

  function findVipImageUrl() {
    for (const image of getElements([
      "#evo-carrossel-itens .carousel-item.active img",
      "#evo-carrossel-itens img",
      ".carousel-image",
    ])) {
      const url = normalizeImageUrl(image.currentSrc || image.getAttribute("src"));
      if (url) return url;
    }

    return null;
  }

  function buildVipVehicleUrl(slug, auctionId, lot) {
    const normalizedSlug = normalizeText(slug);
    if (normalizedSlug) return `https://www.vipleiloes.com.br/evento/anuncio/${encodeURIComponent(normalizedSlug)}`;

    const normalizedAuctionId = normalizeText(auctionId);
    const normalizedLot = normalizeText(lot)?.replace(/\D/g, "");
    if (normalizedAuctionId && normalizedLot) {
      return `https://www.vipleiloes.com.br/eventoonline/${encodeURIComponent(normalizedAuctionId.toLowerCase())}#lote-${normalizedLot}`;
    }

    return isVipHref(location.href) ? location.href : null;
  }

  function findVipAuctionIdFromUrl() {
    try {
      const url = new URL(location.href);
      const match = url.pathname.match(/\/eventoonline\/([^/?#]+)/i);
      return normalizeText(match?.[1] ?? null);
    }
    catch {
      return null;
    }
  }

  function findVipLotState() {
    const stateText = findFirstText(["[data-bind-anuncio-estado]"]);
    return stateText ? `Local do Lote: ${stateText}` : null;
  }

  function buildSodrePreviewEvent() {
    if (isSodreLotPage()) return buildSodreDetailPreviewEvent();
    const imageUrl = findSodreImageUrl();
    const imageIdentity = extractSodreImageIdentity(imageUrl);
    const auctionId = normalizeLotCode(imageIdentity?.auctionId) ?? normalizeLotCode(findInputValue(["#leilao_id"]));
    const code = normalizeLotCode(imageIdentity?.code) ?? normalizeLotCode(findInputValue(["#lote_id"]));
    const titleRaw = findFirstText([".act-titulo-lote-atual"]);
    const { lot, rest: titleRest } = splitSodreLotTitle(titleRaw);
    const description = findFirstText([".act-descricao-lote-atual"]);
    const vehicleInfo = parseSodreVehicle(description, titleRest);
    const operatorMessage = findFirstText([".act-mensagem-lote-atual"]);
    const statusInfo = findSodreStatusInfo();
    const saleStatus = inferSodreSaleStatus(statusInfo.classes);
    const message = coalesceText(
      uniqueTexts([statusInfo.text, operatorMessage]).join(" | "),
      statusInfo.text,
      operatorMessage,
    );
    const bidRaw = extractMoneyText(findFirstText([".act-valor-lance-atual"]));
    const bid = parseMoney(bidRaw);

    return {
      source: "sodre",
      auctionId,
      lot,
      code,
      description: titleRest ?? description,
      version: null,
      yearModel: vehicleInfo.yearText,
      brand: vehicleInfo.brand,
      model: vehicleInfo.model,
      category: "Automóveis",
      fipe: null,
      fipeRaw: null,
      damage: extractSodreDamage(description),
      condition: null,
      yard: extractSodreYardHint(description),
      consignor: null,
      bid,
      bidRaw,
      saleStatus,
      eventType: inferEventType({ bid, saleStatus, message }),
      fipePercent: null,
      imageUrl,
      vehicleUrl: buildSodreVehicleUrl(auctionId, code),
      message,
      observedAt: new Date().toISOString(),
    };
  }

  function findSodreLotIdentityFromUrl(href = location.href) {
    try {
      const url = new URL(href);
      if (!isSodreHref(url.href)) return null;
      const match = url.pathname.match(/^\/leilao\/(\d+)\/lote\/(\d+)\/?$/i);
      const auctionId = normalizeLotCode(match?.[1]);
      const code = normalizeLotCode(match?.[2]);
      return auctionId && code ? { auctionId, code } : null;
    }
    catch { return null; }
  }

  function isSodreLotPage() {
    return findSodreLotIdentityFromUrl() != null;
  }

  function isIndividualLotPage() {
    return isCopartLotPage() || isSodreLotPage();
  }

  function findVisibleSodreDetailText(selectors) {
    for (const element of getElements(selectors)) {
      if (!isVisibleElement(element)) continue;
      const text = normalizeText(element.textContent);
      if (text) return text;
    }
    return null;
  }

  function buildSodreDetailPreviewEvent() {
    const identity = findSodreLotIdentityFromUrl();
    const title = findVisibleSodreDetailText(["#titleLot"]);
    const description = findVisibleSodreDetailText(["#detail_info_lot_description"]);
    const vehicle = parseSodreVehicle(description, title);
    if (!description && vehicle.model) vehicle.model = vehicle.model.replace(/\s+\d{2}\s*\/\s*\d{2}\s*$/, "");
    const lotText = findVisibleSodreDetailText(["#aditionalInfoLot_lot_number"]);
    const lot = normalizeLotCode(lotText?.match(/Lote\s*:\s*(\d+)/i)?.[1]);
    const bidRaw = extractMoneyText(findVisibleSodreDetailText(["#currentBid", '[data-lances-target="currentBidValue"]']));
    const bidValue = parseMoney(bidRaw);
    const bid = bidValue > 0 ? bidValue : null;
    // Nunca ler sugestões de lance, incrementos, formulários ou valores da descrição.
    const fipeRaw = extractMoneyText(findVisibleSodreDetailText(["#detail_info_lot_fipe", "#fipeLot", '[data-lot-target="fipe"]']));
    const fipeValue = parseMoney(fipeRaw);
    const fipe = fipeValue > 0 ? fipeValue : null;
    const status = findVisibleSodreDetailText(["#detail_info_lot_status", '[data-lances-target="lotStatus"]']);
    const normalizedStatus = normalizeForMatch(status ?? "");
    const saleStatus = /NAO (?:VENDIDO|ARREMATADO)/.test(normalizedStatus) ? "not_sold"
      : /CONDICIONAL/.test(normalizedStatus) ? "conditional"
      : /\b(?:VENDIDO|ARREMATADO)\b/.test(normalizedStatus) ? "sold"
      : !status && bid != null ? "open" : null;
    let imageUrl = null;
    for (const image of getElements([".box-content-detail .swiper img", '.caixa-slider img'])) {
      const url = normalizeImageUrl(image.currentSrc || image.getAttribute("src"));
      const imageIdentity = extractSodreImageIdentity(url);
      if (imageIdentity?.auctionId === identity?.auctionId && imageIdentity?.code === identity?.code) {
        imageUrl = url;
        break;
      }
    }
    const yardText = findVisibleSodreDetailText(["#aditionalInfoLot_lot_address"]);
    return {
      source: "sodre", ...identity, lot,
      description: title ?? description, version: null,
      brand: vehicle.brand, model: vehicle.model, yearModel: vehicle.yearText,
      category: "Automóveis", fipe, fipeRaw,
      damage: extractSodreDamage(description), condition: null, consignor: null,
      yard: yardText?.replace(/^Local do lote\s*:\s*/i, "") ?? extractSodreYardHint(description),
      bid, bidRaw, saleStatus, message: status,
      eventType: inferEventType({ bid, saleStatus, message: status }),
      fipePercent: calculatePercent(bid, fipe), imageUrl,
      vehicleUrl: buildSodreVehicleUrl(identity?.auctionId, identity?.code),
      observedAt: new Date().toISOString(),
    };
  }

  function splitSodreLotTitle(titleRaw) {
    const text = normalizeText(titleRaw);
    const match = text?.match(/^(\d{3,6})\s*-\s*(.+)$/);

    return match
      ? { lot: match[1], rest: normalizeText(match[2]) }
      : { lot: null, rest: text };
  }

  function parseSodreVehicle(description, titleRest) {
    const desc = normalizeText(description) ?? "";
    const segments = desc.split(/\s+-\s+/).map((part) => normalizeText(part)).filter(Boolean);
    const head = segments[0] ?? titleRest ?? "";
    const yearSegment = segments.slice(1).find((part) => /\d{4}\s*\/\s*\d{4}/.test(part));
    const yearText = coalesceText(yearSegment, parseSodreShortYearAsFull(titleRest));
    const headParts = head.split(/\s+/).filter(Boolean);

    return {
      brand: headParts[0] ?? null,
      model: headParts.length > 1 ? headParts.slice(1).join(" ") : null,
      yearText,
    };
  }

  function parseSodreShortYearAsFull(text) {
    const match = normalizeText(text)?.match(/(\d{2})\s*\/\s*(\d{2})\s*$/);
    if (!match) return null;

    const toFullYear = (twoDigits) => {
      const value = Number.parseInt(twoDigits, 10);
      return value <= 39 ? 2000 + value : 1900 + value;
    };

    return `${toFullYear(match[1])}/${toFullYear(match[2])}`;
  }

  function findSodreStatusInfo() {
    const element = getElements([".act-status-lote-atual"])[0];
    if (!element) return { text: null, classes: [] };

    return {
      text: normalizeText(element.textContent),
      classes: Array.from(element.classList ?? []),
    };
  }

  function inferSodreSaleStatus(classes) {
    for (const className of classes) {
      const mapped = SODRE_SALE_STATUS_BY_CLASS[className];
      if (mapped) return mapped;
    }

    return null;
  }

  function extractSodreDamage(description) {
    const text = normalizeText(description);
    if (!text) return null;

    const match = text.match(/(?:pequena|m[eé]dia|grande)\s+monta|sucata|perda\s+total|irrecuper[aá]vel|sem\s+monta|n[aã]o\s+batid[oa]|sem\s+sinistro|n[aã]o\s+sinistrad[oa]|semi[- ]?novo|usado/i);
    return match ? normalizeText(match[0]) : null;
  }

  function extractSodreYardHint(description) {
    const text = normalizeText(description);
    if (!text) return null;

    const addressMatch = text.match(/(?:Bem\s+encontra-se|Local(?:iza(?:ção|cao)\s+do\s+lote|\s+do\s+lote)?|P[aá]tio)\s*:\s*(.+?)(?=\s+-\s+|$)/i);
    const address = normalizeText(addressMatch?.[1] ?? null);
    const stateToken = extractStateCode(address) ?? extractStateCode(text);
    const inferredState = inferSodreStateFromLocation(address);
    const stateCode = stateToken ?? inferredState;

    if (address && stateCode) return `${address} - ${stateCode}`;
    return address ?? stateCode;
  }

  function inferSodreStateFromLocation(value) {
    const normalized = normalizeForMatch(value ?? "");
    if (!normalized) return null;

    return SODRE_LOCATION_STATE_HINTS.find(({ term }) => new RegExp(`(?:^| )${term}(?= |$)`).test(normalized))?.state ?? null;
  }

  function findSodreImageUrl() {
    for (const anchor of getElements([".slideshow .item.current a.act-colorbox", ".slideshow .item.current a"])) {
      const url = normalizeImageUrl(anchor.getAttribute("href"));
      if (url) return url;
    }

    for (const image of getElements([".slideshow .item.current img"])) {
      const url = normalizeImageUrl(image.currentSrc || image.getAttribute("src"));
      if (url) return url;
    }

    return null;
  }

  function extractSodreImageIdentity(imageUrl) {
    if (!imageUrl) return null;

    try {
      const match = new URL(imageUrl).pathname.match(/\/veiculos\/(\d+)\/(\d+)\//i);
      if (!match?.[1] || !match[2]) return null;
      return { auctionId: match[1], code: match[2] };
    }
    catch {
      return null;
    }
  }

  function buildSodreVehicleUrl(auctionId, code) {
    const normalizedAuctionId = normalizeLotCode(normalizeText(auctionId)?.replace(/\D/g, ""));
    const normalizedCode = normalizeLotCode(normalizeText(code)?.replace(/\D/g, ""));

    if (normalizedAuctionId && normalizedCode) {
      return `https://leilao.sodresantoro.com.br/leilao/${normalizedAuctionId}/lote/${normalizedCode}/`;
    }

    // A URL do telão é a mesma para todos os lotes; só a página do lote identifica o veículo.
    return isSodreHref(location.href) && /\/lote\/\d+/i.test(location.pathname) ? location.href : null;
  }

  function extractLotNumber(value) {
    return normalizeText(value)?.match(/\bLote\s+([A-Za-z0-9.-]+)/i)?.[1] ?? null;
  }

  function findFirstText(selectors) {
    for (const element of getElements(selectors)) {
      const text = normalizeText(element.textContent);
      if (text) return text;
    }

    return null;
  }

  function findInputValue(selectors) {
    for (const element of getElements(selectors)) {
      const value = normalizeText(element.value ?? element.getAttribute?.("value"));
      if (value) return value;
    }

    return null;
  }

  function normalizeDetailKey(value) {
    const label = normalizeLabel(value);
    const aliases = {
      "veiculo": "veiculo",
      "ano": "ano",
      "cor": "cor",
      "combustivel": "combustivel",
      "km": "km",
      "funcionando na entrada": "funcionandoNaEntrada",
      "procedencia": "procedencia",
      "localizacao": "localizacao",
      "numero do lote": "numeroDoLote",
      "final da placa": "finalDaPlaca",
      "comitente": "comitente",
      "cambio": "cambio",
      "chave": "chave",
      "direcao": "direcao",
      "codigo": "codigo",
      "tipo de monta": "tipoDeMonta",
      "monta": "monta",
      "condicao": "condicao",
    };

    return aliases[label] ?? label.replace(/\s+([a-z0-9])/g, (_, char) => String(char).toUpperCase());
  }

  function uniqueTexts(values) {
    const seen = new Set();
    const output = [];

    for (const value of values) {
      const text = normalizeText(value);
      const key = normalizeForMatch(text ?? "");
      if (!text || seen.has(key)) continue;

      seen.add(key);
      output.push(text);
    }

    return output;
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function extractCurrentVehicleDetail() {
    const containers = getElements([
      ".vehicle-detail-container",
      ".current-vehicle-container",
      "colibri-auctions-g2-bidding-tool-vehicle-detail",
    ]).slice(0, 6);
    const rowValues = {};

    for (const container of containers) {
      const values = extractDetailRows(container);
      Object.assign(rowValues, values);
    }

    // A página individual também pode usar uma tabela HTML em vez do widget
    // da sala. Leia somente a tabela identificada pelo código da URL.
    const pageCode = findCopartLotCodeFromUrl();
    if (pageCode) {
      for (const table of getElements(["table"])) {
        const values = extractDetailRows(table);
        if (normalizeText(values.code) === pageCode) Object.assign(rowValues, values);
      }
    }

    const essentialKeys = ["description", "code", "brand", "model", "category", "yard", "consignor"];
    if (essentialKeys.every((key) => rowValues[key]) && rowValues.fipeRaw) return rowValues;

    const detailMarkup = getVehicleDetailMarkup();
    const fallbackValues = {
      ...extractDetailFromText(getSearchText()),
      ...extractDetailFromText(htmlToText(detailMarkup) ?? ""),
      ...extractDetailFromMarkup(detailMarkup),
    };

    return { ...fallbackValues, ...rowValues };
  }

  function extractDetailRows(container) {
    const values = {};

    for (const root of getReadableRoots(container)) {
      for (const row of safeQueryAll(root, ".data-container, tr")) {
        const label = normalizeLabel(row.querySelector(".data-title, th, td:first-child")?.textContent);
        const valueElement = row.querySelector(".data-value, td:last-child");
        const value = normalizeText(valueElement?.innerText) ?? normalizeText(valueElement?.textContent);

        if (!label || !value) continue;

        if (label === "leilao lote") values.auctionLotRaw = value;
        if (label === "lote vaga") {
          const parsedLot = parseCopartLotVaga(value);
          values.lot = normalizeCopartLotCandidate(parsedLot ? parsedLot.lot : value);
        }
        if (label === "codigo") values.code = value;
        if (label === "descricao") values.description = value;
        if (label === "versao") values.version = value;
        if (label === "fabricacao modelo") values.yearModel = normalizeYearModel(value);
        if (label === "marca") values.brand = value;
        if (label === "modelo") values.model = value;
        if (label === "categoria") values.category = value;
        if (label === "fipe" || label === "valor fipe") values.fipeRaw = extractMoneyText(value) ?? value;
        if (label === "tipo de monta") values.damage = value;
        if (label === "condicao") values.condition = value;
        if (label === "patio") values.yard = value;
        if (label === "comitente") values.consignor = value;
        if (label === "chassi" || label === "numero do chassi") values.chassisRaw = value;
      }
    }

    return values;
  }

  function extractDetailFromMarkup(rawMarkup) {
    const markup = typeof rawMarkup === "string" ? rawMarkup : "";
    const fipeRaw = readDataValueFromMarkup(markup, "(?:Valor\\s+)?FIPE\\s*:?");

    return removeEmptyValues({
      auctionLotRaw: readDataValueFromMarkup(markup, "Leil[aã]o\\s*\\/\\s*Lote:"),
      lot: normalizeCopartLotCandidate(parseCopartLotVaga(readDataValueFromMarkup(markup, "Lote\\s*\\/\\s*Vaga:"))?.lot),
      code: readDataValueFromMarkup(markup, "C[oó]digo:"),
      description: readDataValueFromMarkup(markup, "Descri[cç][aã]o:"),
      version: readDataValueFromMarkup(markup, "Vers[aã]o:"),
      yearModel: normalizeYearModel(readDataValueFromMarkup(markup, "Fabrica[cç][aã]o\\s*\\/\\s*Modelo:")),
      brand: readDataValueFromMarkup(markup, "Marca:"),
      model: readDataValueFromMarkup(markup, "Modelo:"),
      category: readDataValueFromMarkup(markup, "Categoria:"),
      fipeRaw: extractMoneyText(fipeRaw) ?? fipeRaw,
      damage: readDataValueFromMarkup(markup, "Tipo de Monta:"),
      condition: readDataValueFromMarkup(markup, "Condi[cç][aã]o:"),
      yard: readDataValueFromMarkup(markup, "P[aá]tio:"),
      consignor: readDataValueFromMarkup(markup, "Comitente:"),
      chassisRaw: readDataValueFromMarkup(markup, "(?:N[uú]mero\s+do\s+)?Chassi:"),
    });
  }

  function extractDetailFromText(rawText) {
    const text = normalizeText(rawText) ?? "";

    return removeEmptyValues({
      auctionLotRaw: findTextValue(text, /Leil[aã]o\s*\/\s*Lote:\s*([A-Za-z0-9.-]+\s*\/\s*[A-Za-z0-9.-]+)/i),
      lot: normalizeCopartLotCandidate(
        findTextValue(text, /Lote\s*\/\s*Vaga:\s*([A-Za-z0-9.-]+)\s*\/\s*[A-Za-z0-9.-]+/i)
          ?? findTextValue(text, /\bLote\s*(?:ao vivo|atual)?:\s*([A-Za-z0-9.-]+)/i),
      ),
      code: findTextValue(text, /C[oó]digo(?:\s+Copart)?:\s*([A-Za-z0-9.-]+)/i),
      description: findTextValue(text, /Descri[cç][aã]o:\s*(.*?)\s+Vers[aã]o:/i),
      version: findTextValue(text, /Vers[aã]o:\s*(.*?)(?=\s+(?:Fabrica[cç][aã]o\s*\/\s*Modelo|Ano\s+de\s+Fabrica[cç][aã]o):|$)/i),
      yearModel: normalizeYearModel(
        findTextValue(text, /Fabrica[cç][aã]o\s*\/\s*Modelo:\s*(\d{4}\s*\/\s*\d{4}|\d{4}\/\d{4})/i)
          ?? findTextValue(text, /Ano\s+de\s+Fabrica[cç][aã]o:\s*\d{4}\s+Ano\s+Modelo:\s*(\d{4})/i),
      ),
      brand: findTextValue(text, /Marca:\s*(.*?)\s+Modelo:/i),
      model: findTextValue(text, /Marca:\s*.*?\s+Modelo:\s*(.*?)(?=\s+(?:Vers[aã]o|Ano\s+de\s+Fabrica[cç][aã]o|Categoria):|$)/i),
      category: findTextValue(text, /Categoria:\s*(.*?)(?=\s+(?:Condi[cç][aã]o\s+de\s+Func\.?|Final\s+de\s+Placa|Combust[ií]vel|Chave|Complemento|Notas):|$)/i),
      fipeRaw: extractMoneyText(findTextValue(text, /\b(?:Valor\s+)?FIPE\s*:?\s*(R\$\s*[\d.,]+)/i) ?? ""),
      damage: findTextValue(text, /Tipo de Monta:\s*(.*?)(?=\s+(?:Condi[cç][aã]o|Valor\s+FIPE|FIPE|Tipo de Chassi):|$)/i),
      condition: findTextValue(text, /Condi[cç][aã]o:\s*(.*?)(?=\s+(?:Condi[cç][aã]o\s+Func\.|Valor\s+FIPE|FIPE|Chassi|Tipo de Chassi|P[aá]tio|Comitente):|$)/i),
      yard: findTextValue(text, /P[aá]tio\s+ve[ií]culo\s*:\s*(.*?)(?=\s+(?:Lote\s*\/\s*Vaga|Data\s+da|Comitente):|$)/i)
        ?? findTextValue(text, /P[aá]tio(?:\s+do\s+(?:leil[aã]o|lote))?\s*:\s*(.*?)(?=\s+(?:P[aá]tio|Comitente|Lote\s*\/\s*Vaga|Data\s+da):|$)/i),
      consignor: findTextValue(text, /Comitente:\s*(.*?)(?=\s+(?:Tipo\s+de\s+Monta|Condi[cç][aã]o|Valor\s+FIPE|FIPE|P[aá]tio|Categoria|Oferta|Lance|Status|Leil[aã]o\s*\/\s*Lote):|$)/i),
      chassisRaw: findTextValue(text, /(?:N[uú]mero\s+do\s+)?Chassi:\s*([A-Z0-9*.-]{5,30})/i),
    });
  }

  function readDataValueFromMarkup(markup, labelPattern) {
    const titleClass = String.raw`(?:^|\s)data-title(?:\s|$)`;
    const valueClass = String.raw`(?:^|\s)data-value(?:\s|$)`;
    const quotedClass = String.raw`(?:"([^"]*)"|'([^']*)'|([^\s>]+))`;
    const regex = new RegExp(
      String.raw`<label\b(?=[^>]*\bclass=${quotedClass})[^>]*>\s*${labelPattern}\s*<\/label>\s*<label\b(?=[^>]*\bclass=${quotedClass})[^>]*>([\s\S]*?)<\/label>`,
      "i",
    );
    const match = regex.exec(markup);

    if (!match) return null;

    const titleClassValue = normalizeText(match[1] ?? match[2] ?? match[3]);
    const valueClassValue = normalizeText(match[4] ?? match[5] ?? match[6]);
    if (!classListMatches(titleClassValue, titleClass) || !classListMatches(valueClassValue, valueClass)) return null;

    return htmlToText(match[7]);
  }

  function extractChatState(currentLot) {
    // Ordem real e sem deduplicar texto: um "Próximo lote 41" repetido depois
    // do resultado indica reabertura e não pode ser descartado como duplicado.
    const orderedMessages = getChatAuditMessageElements()
      .map(element => normalizeText(element.textContent))
      .filter(isSystemAuctionMessage);
    const messages = orderedMessages.length ? orderedMessages : getSystemMessages();
    let latestForCurrentLot = null;
    let latestAnyFinal = null;
    let latestBidAfterCurrentLot = null;
    let currentLotSeen = currentLot == null;

    for (const message of messages) {
      const nextLot = message.match(/\bPr[oó]ximo lote\s+([A-Za-z0-9.-]+)/i)?.[1] ?? null;
      if (nextLot && currentLot != null) {
        // Lances só pertencem ao lote atual enquanto ele é o anunciado; uma
        // nova chamada do próprio lote invalida o resultado anterior dele.
        currentLotSeen = normalizeText(nextLot) === normalizeText(currentLot);
        if (currentLotSeen) {
          latestForCurrentLot = null;
          latestBidAfterCurrentLot = null;
        }
      }

      const bid = parseBidMessage(message);
      if (bid && currentLotSeen) latestBidAfterCurrentLot = bid;

      const final = parseFinalMessage(message);
      if (!final) continue;

      latestAnyFinal = final;
      if (currentLot && normalizeText(final.lot) === normalizeText(currentLot)) latestForCurrentLot = final;
    }

    const finalForCurrentLot = latestForCurrentLot ?? (!currentLot ? latestAnyFinal : null);
    // Com o lote atual conhecido, o resultado de outro lote nunca serve de
    // status/lance: na abertura do lote o painel ainda não tem status e o
    // "Lote anterior não foi vendido" encerrava o lote novo antes do primeiro lance.
    return {
      ...(finalForCurrentLot ?? latestBidAfterCurrentLot ?? (!currentLot ? latestAnyFinal : null) ?? {}),
      finalForCurrentLot,
    };
  }

  function getSystemMessages() {
    const messages = getChatAuditMessageElements()
      .map(element => normalizeText(element.textContent))
      .filter(isSystemAuctionMessage);

    if (messages.length === 0) {
      messages.push(...extractSystemMessagesFromMarkup(getPageMarkup()));
    }

    return uniqueTexts(messages);
  }

  function extractSystemMessagesFromMarkup(markup) {
    const messages = [];
    const regex = /<label\b[^>]*>\s*(Sistema:[\s\S]*?)<\/label>/gi;
    let match = regex.exec(markup);

    while (match) {
      const message = htmlToText(match[1]);
      if (message) messages.push(message);
      match = regex.exec(markup);
    }

    return messages;
  }

  function parseFinalMessage(message) {
    message = normalizeText(message);
    if (!message) return null;
    const conditional = message.match(/\bVenda condicional para o lote\s+([A-Za-z0-9.-]+)\s+por\s+(R\$\s*[\d.,]+)/i);
    if (conditional) return { lot: conditional[1], bidRaw: normalizeText(conditional[2]), message };

    const sold = message.match(/\bLote\s+([A-Za-z0-9.-]+)\s+vendido\s+por\s+(R\$\s*[\d.,]+)/i);
    if (sold) return { lot: sold[1], bidRaw: normalizeText(sold[2]), message };

    const notSold = message.match(/\bLote\s+([A-Za-z0-9.-]+)\s+n[aã]o foi vendido\b/i);
    if (notSold) return { lot: notSold[1], bidRaw: null, message };

    const closed = message.match(/\bOs lances para o lote\s+([A-Za-z0-9.-]+)\s+foram encerrados\b/i);
    if (closed) return { lot: closed[1], bidRaw: null, message };

    return null;
  }

  function parseBidMessage(message) {
    if (!/\b(Novo lance|Lance inicial)\b/i.test(message)) return null;

    return {
      lot: null,
      bidRaw: extractMoneyText(message),
      message,
    };
  }

  function findCurrentBidRaw() {
    const labeledSelectors = [
      "#evo-oferta-valoratual",
      ".main-bid-container",
      ".current-bid",
      "[data-bind*='oferta']",
    ];
    for (const container of getElements(labeledSelectors).filter(isVisibleElement)) {
      const text = normalizeText(container.textContent);
      if (!text) continue;

      const money = findBidRawFromText(text);
      if (money) return money;
    }

    // Algumas versões da página renderizam somente o valor no elemento de
    // lance atual, sem incluir o rótulo "Oferta atual" no mesmo nó.
    const directSelectors = [
      "#evo-oferta-valoratual",
      "[id*='oferta-valoratual' i]",
      "[id*='lance-atual' i]",
      ".current-bid",
      "[class*='current-bid' i]",
      "[class*='lance-atual' i]",
    ];
    for (const container of getElements(directSelectors).filter(isVisibleElement)) {
      const money = findSingleMoneyText(container.textContent);
      if (money) return money;
    }

    for (const root of getScopedRoots([
      ".bid-container",
      "colibri-auctions-g2-bidding-tool-bid-button",
    ])) {
      if (!isVisibleElement(root)) continue;

      for (const container of safeQueryAll(root, ".main-bid-container, .title-container")) {
        if (!isVisibleElement(container)) continue;
        const text = normalizeText(container.textContent);
        if (!text || !normalizeForMatch(text).includes("OFERTA ATUAL")) continue;

        const money = findBidRawFromText(text);
        if (money) return money;

        const directMoney = findSingleMoneyText(text);
        if (directMoney) return directMoney;
      }
    }

    return findBidRawFromMarkup(getPageMarkup()) ?? findBidRawFromText(getSearchText());
  }

  function findBidRawFromMarkup(markup) {
    const snippet = getLastSnippetAround(markup, "Oferta atual", 0, 2500);

    return findBidRawFromText(htmlToText(snippet ?? "") ?? "");
  }

  function findBidRawFromText(text) {
    return extractMoneyText(findTextValue(text, /(?:Oferta atual|Lance atual|Maior lance):?\s*(R\$\s*[\d.,]+)/i) ?? "");
  }

  function findSingleMoneyText(text) {
    const normalized = normalizeText(text);
    if (!normalized) return null;

    const matches = normalized.match(/R\$\s*\d{1,3}(?:\.\d{3})*(?:,\d{2})?|R\$\s*\d+(?:,\d{2})?/gi);
    return matches?.length === 1 ? extractMoneyText(matches[0]) : null;
  }

  function findVisibleStatusText() {
    for (const root of getScopedRoots([
      ".bid-container",
      "colibri-auctions-g2-bidding-tool-bid-button",
    ])) {
      for (const element of safeQueryAll(root, ".winning-loss")) {
        if (!isVisibleElement(element)) continue;
        const text = normalizeText(element.textContent);
        if (text) return text;
      }
    }

    const status = findStatusFromMarkup(getPageMarkup());
    if (status) return status;

    return findStatusFromText(getSearchText());
  }

  function findStatusFromMarkup(markup) {
    const snippet = getLastSnippetAround(markup, "winning-loss", 0, 2500) ?? markup;
    const text = htmlToText(snippet) ?? "";

    return findTextValue(text, /\b(Maior lance\s*-\s*[A-Z]{2}|Condicional\s*-\s*[A-Z]{2}|Vendido\s*-\s*[A-Z]{0,2}|Venda\s+finalizada|Leil[aã]o\s+finalizado|Resultado\s+da\s+condicional\s*:\s*Finalizad[oa]|Dar\s+lance\s+agora|Repasse)\b/i);
  }

  function findStatusFromText(text) {
    const bidSnippet = getLastSnippetAround(text, "Oferta atual", 500, 1200) ?? text;

    return findTextValue(bidSnippet, /\b(Maior lance\s*-\s*[A-Z]{2}|Condicional\s*-\s*[A-Z]{2}|Vendido\s*-\s*[A-Z]{0,2}|Venda\s+finalizada|Leil[aã]o\s+finalizado|Resultado\s+da\s+condicional\s*:\s*Finalizad[oa]|Dar\s+lance\s+agora|Repasse)\b/i);
  }

  function getCaptureAuctionRoomUrl(event) {
    if (event?.source !== "copart") return normalizeText(event?.auctionUrl);
    try {
      const url = new URL(normalizeText(event?.auctionUrl) || location.href);
      const id = url.searchParams.get("auctionId");
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password
        || url.hostname.replace(/^www\./, "") !== "copart.com.br"
        || !/^\/auctionDashboard\/?$/i.test(url.pathname) || !/^\d+$/.test(id || "")
        || (event.auctionId && String(event.auctionId) !== id)) return null;
      url.hash = "";
      return url.href;
    }
    catch { return null; }
  }

  function findAuctionId() {
    try {
      return new URL(location.href).searchParams.get("auctionId");
    }
    catch {
      return null;
    }
  }

  function findCopartLotCodeFromUrl() {
    try {
      const url = new URL(location.href);
      if (!isCopartHref(url.href)) return null;
      return normalizeText(url.pathname.match(/\/lot\/(\d+)/i)?.[1] ?? null);
    }
    catch {
      return null;
    }
  }

  function isCopartLotPage() {
    return getActiveAdapter().id === "copart" && findCopartLotCodeFromUrl() != null;
  }

  function isVisibleElement(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) return true;

    try {
      if (element.hidden || element.getAttribute("aria-hidden") === "true") return false;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    catch {
      return true;
    }
  }

  function getImagesBelongingToOtherCopartLots(currentCode) {
    const blocked = new Set();
    const current = normalizeText(currentCode);
    if (!current) return blocked;

    for (const item of readLocalCaptureItems()) {
      const storedEvent = isRecord(item.lastEvent) ? item.lastEvent : item;
      const itemCode = normalizeText(item.code ?? storedEvent.code);
      if (!itemCode || itemCode === current) continue;

      const imageUrl = normalizeImageUrl(item.imageUrl ?? storedEvent.imageUrl);
      if (imageUrl) blocked.add(getImageIdentity(imageUrl));
    }

    return blocked;
  }

  function getImageIdentity(value) {
    try {
      const url = new URL(value);
      return `${url.origin}${url.pathname}`.toUpperCase();
    }
    catch {
      return String(value ?? "").toUpperCase();
    }
  }

  function findImageUrl(blockedIdentities = new Set()) {
    // A página individual mantém imagens antigas no DOM durante a troca do
    // lote. Ela precisa de uma leitura mais conservadora; o coletor do leilão
    // ao vivo continua usando o fluxo amplo que já era estável.
    if (isCopartLotPage()) return findCopartLotPageImageUrl(blockedIdentities);

    return findLiveImageUrl();
  }

  function findLiveImageUrl() {
    const currentImageCandidates = [];

    // Na sala ao vivo, a Copart identifica a foto principal como
    // `img.main-image#img0`. Essa imagem deve vencer antes de qualquer foto
    // dos painéis de próximos veículos, que também ficam visíveis no DOM.
    for (const image of getElements([
      "img.main-image#img0",
      "img#img0.main-image",
      "img.main-image",
      "#img0",
    ]).filter(isVisibleElement)) {
      collectImageCandidatesFromElement(image, currentImageCandidates, 100);
    }

    const currentImageUrl = pickBestImageCandidate(currentImageCandidates);
    if (currentImageUrl) return currentImageUrl;

    const candidates = [];

    // Fluxo original da sala ao vivo: as imagens visíveis da página são uma
    // fonte importante porque algumas versões da Copart não usam classe fixa.
    for (const image of getElements(["img"]).filter(isVisibleElement)) {
      collectImageCandidatesFromElement(image, candidates, scoreImageElement(image) + 8);
    }

    for (const root of getScopedRoots([
      ".vehicle-pictures-container",
      ".current-vehicle-container",
      "colibri-auctions-g2-bidding-tool-vehicle-pictures",
      ".main-image",
      ".thumbnail",
      "[class*='picture']",
      "[class*='image']",
    ]).slice(0, 20)) {
      collectImageCandidatesFromRoot(root, candidates);
    }

    for (const meta of getElements([
      'meta[property="og:image"]',
      'meta[name="twitter:image"]',
    ])) {
      collectImageCandidatesFromText(meta.getAttribute("content"), candidates, 12);
    }

    if (candidates.length === 0) {
      for (const html of getSearchDocumentHtml()) {
        collectImageCandidatesFromText(getSnippetAround(html, "vehicle-pictures-container", 0, 32000) ?? "", candidates, 4);
        collectImageCandidatesFromText(getSnippetAround(html, "colibri-auctions-g2-bidding-tool-vehicle-pictures", 0, 32000) ?? "", candidates, 4);
        collectImageCandidatesFromText(getSnippetAround(html, "background-image", 4000, 12000) ?? "", candidates, 2);
        collectImageCandidatesFromText(getSnippetAround(html, "thumbnail", 4000, 12000) ?? "", candidates, 2);
      }
    }

    return pickBestImageCandidate(candidates);
  }

  function findCopartLotPageImageUrl(blockedIdentities = new Set()) {
    const candidates = [];

    // Somente sinais de imagem principal/ativa são aceitos na página /lot/.
    // Não usamos uma imagem aleatória do documento como fallback.
    for (const element of getElements([
      "img.main-image#img0",
      "img#img0.main-image",
      "img.main-image",
      ".vehicle-pictures-container .active img",
      ".vehicle-pictures-container .current img",
      ".vehicle-pictures-container .selected img",
      ".vehicle-pictures-container [aria-current='true'] img",
      ".current-vehicle-container img",
      ".main-image img",
      "[data-current-image] img",
      "[data-active-image] img",
      "img[class*='active']",
      "img[class*='current']",
      "img[class*='selected']",
    ])) {
      collectImageCandidatesFromElement(element, candidates, scoreImageElement(element) + 40);
    }

    for (const root of getScopedRoots([
      ".vehicle-pictures-container",
      ".current-vehicle-container",
      "colibri-auctions-g2-bidding-tool-vehicle-pictures",
      ".main-image",
      "[data-current-image]",
      "[data-active-image]",
      "[class*='vehicle-picture']",
      "[class*='vehicle-image']",
      "[class*='main-image']",
      "[class*='current-image']",
    ]).slice(0, 12)) {
      collectImageCandidatesFromRoot(root, candidates);
    }

    // O metadata da página individual é uma fonte identificada pelo próprio
    // documento e pode ser usada quando o componente ainda não expôs a foto.
    for (const meta of getElements([
      'meta[property="og:image"]',
      'meta[name="twitter:image"]',
    ])) {
      collectImageCandidatesFromText(meta.getAttribute("content"), candidates, 20);
    }

    return pickBestImageCandidate(candidates, blockedIdentities);
  }

  function collectImageCandidatesFromRoot(root, candidates) {
    if (!root) return;

    if (root.nodeType === Node.ELEMENT_NODE) {
      collectImageCandidatesFromElement(root, candidates, 3);
    }

    for (const element of safeQueryAll(root, [
      "img",
      "source",
      "[style]",
      "[srcset]",
      "[data-srcset]",
      "[data-src]",
      "[data-original]",
      "[data-lazy]",
      "[data-url]",
      "[ng-src]",
    ].join(","))) {
      collectImageCandidatesFromElement(element, candidates, scoreImageElement(element));
    }
  }

  function collectImageCandidatesFromElement(element, candidates, baseScore) {
    const attrs = [
      "currentSrc",
      "src",
      "srcset",
      "data-srcset",
      "data-src",
      "data-original",
      "data-lazy",
      "data-url",
      "ng-src",
      "style",
    ];

    for (const attr of attrs) {
      const raw = attr === "currentSrc" ? element.currentSrc : element.getAttribute?.(attr);
      collectImageCandidatesFromText(raw, candidates, baseScore);
    }

    try {
      const style = getComputedStyle(element);
      collectImageCandidatesFromText(style.backgroundImage, candidates, baseScore + 2);

      for (let index = 0; index < style.length; index += 1) {
        const property = style[index];
        if (!property || !property.startsWith("--")) continue;

        collectImageCandidatesFromText(style.getPropertyValue(property), candidates, baseScore + 1);
      }
    }
    catch {
      // Alguns roots de iframe/shadow podem negar computed style.
    }
  }

  function collectImageCandidatesFromText(raw, candidates, baseScore) {
    const text = typeof raw === "string" ? decodeHtml(raw) : "";
    if (!text) return;

    const srcsetParts = text.includes(",") ? text.split(",").map((part) => part.trim().split(/\s+/)[0]).filter(Boolean) : [];
    for (const part of srcsetParts) pushImageCandidate(candidates, part, baseScore + 1);

    const urlRegex = /url\((['"]?)(.*?)\1\)|(?:https?:)?\/\/[^\s"'<>),]+/gi;
    let match = urlRegex.exec(text);

    while (match) {
      pushImageCandidate(candidates, match[2] ?? match[0], baseScore);
      match = urlRegex.exec(text);
    }

    pushImageCandidate(candidates, text, baseScore);
  }

  function pushImageCandidate(candidates, raw, baseScore) {
    const url = normalizeImageUrl(raw);
    if (!url) return;

    candidates.push({
      url,
      score: baseScore + scoreImageUrl(url),
    });
  }

  function pickBestImageCandidate(candidates, blockedIdentities = new Set()) {
    const byUrl = new Map();

    for (const candidate of candidates) {
      const current = byUrl.get(candidate.url);
      if (!current || candidate.score > current.score) byUrl.set(candidate.url, candidate);
    }

    return Array.from(byUrl.values())
      .filter((candidate) => !blockedIdentities.has(getImageIdentity(candidate.url)))
      .filter((candidate) => candidate.score > -5)
      .sort((a, b) => b.score - a.score)[0]?.url ?? null;
  }

  function scoreImageElement(element) {
    const className = normalizeForMatch(element.className ?? "");
    const width = Number(element.naturalWidth ?? element.clientWidth ?? element.width ?? 0);
    const height = Number(element.naturalHeight ?? element.clientHeight ?? element.height ?? 0);
    let score = 0;

    if (className.includes("THUMB")) score += 4;
    if (className.includes("MAIN") || className.includes("VEHICLE") || className.includes("PICTURE")) score += 3;
    if (width >= 120 && height >= 80) score += 4;
    if (Number(element.naturalWidth ?? 0) > 0 && Number(element.naturalHeight ?? 0) > 0) score += 16;
    if ((width > 0 && width < 48) || (height > 0 && height < 48)) score -= 6;

    return score;
  }

  function scoreImageUrl(url) {
    const text = normalizeForMatch(url);
    let score = 0;

    if (text.includes("COPART")) score += 4;
    if (text.includes("THUMB") || text.includes("IMAGE") || text.includes("PHOTO") || text.includes("PIX")) score += 3;
    if (text.includes("LOT")) score += 2;
    if (/\.(JPE?G|PNG|WEBP)(\?|#|$)/i.test(url)) score += 2;
    if (/LOGO|ICON|SPRITE|PLACEHOLDER|NO-IMAGE|FACEBOOK|INSTAGRAM|YOUTUBE|LINKEDIN/i.test(url)) score -= 12;
    if (/\.SVG(\?|#|$)/i.test(url)) score -= 12;

    return score;
  }

  function isUsableImageUrl(value) {
    return Boolean(normalizeImageUrl(value));
  }

  function normalizeImageUrl(raw) {
    const text = normalizeText(raw);
    if (!text) return null;

    const cleaned = text
      .replace(/^url\((['"]?)(.*?)\1\)$/i, "$2")
      .replace(/^['"]|['"]$/g, "")
      .trim();

    if (!cleaned || /^(data|blob|chrome-extension):/i.test(cleaned)) return null;
    if (/^var\(/i.test(cleaned)) return null;

    const url = absolutizeUrl(cleaned.startsWith("//") ? `${location.protocol}${cleaned}` : cleaned);
    if (!url || !/^https?:\/\//i.test(url)) return null;
    if (!isLikelyVehicleImageUrl(url)) return null;

    return url;
  }

  function isLikelyVehicleImageUrl(url) {
    const text = normalizeForMatch(url);

    if (/LOGO|ICON|SPRITE|PLACEHOLDER|NO-IMAGE|FACEBOOK|INSTAGRAM|YOUTUBE|LINKEDIN|TWITTER|COOKIE/i.test(url)) return false;
    if (/\.SVG(\?|#|$)/i.test(url)) return false;

    return (
      /\.(JPE?G|PNG|WEBP)(\?|#|$)/i.test(url) ||
      /BRIMAGES|REPOSITORY[\\/]FOTOS|IMAGETYPE=|IMAGE|PHOTO|THUMB|PIX/i.test(url)
    );
  }

  function getElements(selectors) {
    const elements = [];
    const seen = new Set();

    for (const root of getSearchRoots()) {
      for (const selector of selectors) {
        for (const element of safeQueryAll(root, selector)) {
          if (seen.has(element) || element.closest?.(".clp-root")) continue;
          seen.add(element);
          elements.push(element);
        }
      }
    }

    return elements;
  }

  function getScopedRoots(selectors) {
    const roots = [];
    const seen = new Set();

    for (const element of getElements(selectors)) {
      collectRoot(element, roots, seen);
    }

    return roots;
  }

  function getReadableRoots(root) {
    const roots = [];
    const seen = new Set();

    collectRoot(root, roots, seen);
    return roots;
  }

  function collectRoot(root, roots, seen) {
    if (!root || seen.has(root)) return;

    seen.add(root);
    roots.push(root);

    for (const element of safeQueryAll(root, "*")) {
      if (state.root && element.closest?.(".clp-root")) continue;
      if (element.shadowRoot) collectRoot(element.shadowRoot, roots, seen);
      if (element.tagName === "TEMPLATE" && element.content) collectRoot(element.content, roots, seen);
    }
  }

  function safeQueryAll(root, selector) {
    if (!root || typeof root.querySelectorAll !== "function") return [];

    try {
      return Array.from(root.querySelectorAll(selector));
    }
    catch {
      return [];
    }
  }

  function getPageMarkup() {
    if (state.markupCache != null) return state.markupCache;

    const parts = [];

    for (const root of getScopedRoots([
      ".vehicle-detail-container",
      ".chat-bidding-container",
      ".bid-container",
      "colibri-auctions-g2-bidding-tool-vehicle-detail",
      "colibri-auctions-g2-bidding-tool-chat",
      "colibri-auctions-g2-bidding-tool-bid-button",
    ]).slice(0, 24)) {
      const markup = readRootMarkup(root);
      if (markup) parts.push(markup);
    }

    for (const html of getSearchDocumentHtml()) {
      appendSnippet(parts, getBlockById(html, "chatMessageContainer"));
      appendSnippet(parts, getSnippetAround(html, "vehicle-detail-container", 0, 26000));
      appendSnippet(parts, getSnippetAround(html, "Leilao / Lote:", 2500, 12000));
      appendSnippet(parts, getLastSnippetAround(html, "Oferta atual", 4000, 8000));
      appendSnippet(parts, getLastSnippetAround(html, "winning-loss", 4000, 8000));
    }

    state.markupCache = parts.join(" ");
    return state.markupCache;
  }

  function getVehicleDetailMarkup() {
    const parts = [];

    for (const root of getScopedRoots([
      ".vehicle-detail-container",
      ".current-vehicle-container",
      "colibri-auctions-g2-bidding-tool-vehicle-detail",
    ]).slice(0, 16)) {
      const markup = readRootMarkup(root);
      if (markup) parts.push(markup);
    }

    for (const html of getSearchDocumentHtml()) {
      appendSnippet(parts, getSnippetAround(html, "vehicle-detail-container", 0, 26000));
      appendSnippet(parts, getSnippetAround(html, "Leilao / Lote:", 2500, 14000));
      appendSnippet(parts, getSnippetAround(html, "Leilão / Lote:", 2500, 14000));
      appendSnippet(parts, getSnippetAround(html, "Descrição:", 3500, 14000));
      appendSnippet(parts, getSnippetAround(html, "C&oacute;digo:", 2500, 14000));
      appendSnippet(parts, getSnippetAround(html, "Código:", 2500, 14000));
    }

    return parts.join(" ");
  }

  function getSearchDocumentHtml() {
    return getSearchRoots()
      .map(readRootMarkup)
      .filter(Boolean);
  }

  function getSearchText() {
    if (state.textCache != null) return state.textCache;

    const parts = [];

    for (const root of getSearchRoots()) {
      const text = normalizeText(root.body?.innerText ?? root.body?.textContent ?? root.textContent ?? "");
      if (text) parts.push(text.slice(0, 120000));
    }

    state.textCache = parts.join(" ");
    return state.textCache;
  }

  function getSearchRoots() {
    if (state.searchRootsCache != null) return state.searchRootsCache;

    const roots = [];
    const seen = new Set();

    for (const doc of getSearchDocuments()) {
      collectSearchRoot(doc, roots, seen);
    }

    state.searchRootsCache = roots;
    return state.searchRootsCache;
  }

  function getSearchRootsFromRoot(root) {
    const roots = [];
    const seen = new Set();

    collectSearchRoot(root, roots, seen);
    return roots;
  }

  function collectSearchRoot(root, roots, seen) {
    if (!root || seen.has(root) || roots.length >= 80) return;

    seen.add(root);
    roots.push(root);

    for (const element of safeQueryAll(root, "*")) {
      if (state.root && element.closest?.(".clp-root")) continue;
      if (element.shadowRoot) collectSearchRoot(element.shadowRoot, roots, seen);
      if (element.tagName === "TEMPLATE" && element.content) collectSearchRoot(element.content, roots, seen);
      if (roots.length >= 80) return;
    }
  }

  function getSearchDocuments() {
    if (state.searchDocumentsCache != null) return state.searchDocumentsCache;

    const docs = [];
    const seen = new Set();

    collectSearchDocument(getRootDocument(), docs, seen);
    state.searchDocumentsCache = docs;
    return state.searchDocumentsCache;
  }

  function collectSearchDocument(doc, docs, seen) {
    if (!doc || seen.has(doc)) return;

    seen.add(doc);
    docs.push(doc);

    for (const frame of safeQueryAll(doc, "iframe")) {
      const frameDoc = getFrameDocument(frame);
      if (frameDoc) collectSearchDocument(frameDoc, docs, seen);
    }
  }

  function getFrameDocument(frame) {
    try {
      return frame.contentDocument ?? frame.contentWindow?.document ?? null;
    }
    catch {
      return null;
    }
  }

  function getRootDocument() {
    try {
      return window.top?.document ?? document;
    }
    catch {
      return document;
    }
  }

  function waitForFrameDocuments() {
    const frames = safeQueryAll(getRootDocument(), "iframe");
    const pendingFrames = frames.filter((frame) => {
      const frameDoc = getFrameDocument(frame);
      if (!frameDoc) return false;

      return frameDoc.readyState === "loading" || !normalizeText(frameDoc.body?.innerText ?? frameDoc.body?.textContent ?? "");
    });

    if (pendingFrames.length === 0) return Promise.resolve();

    return new Promise((resolve) => {
      let resolved = false;

      const done = () => {
        if (resolved) return;
        resolved = true;
        resolve();
      };

      window.setTimeout(done, 450);

      for (const frame of pendingFrames) {
        frame.addEventListener("load", done, { once: true });
      }
    });
  }

  function readRootMarkup(root) {
    if (!root) return null;

    if (root.nodeType === Node.DOCUMENT_NODE) {
      return root.documentElement?.innerHTML ?? null;
    }

    if (root.nodeType === Node.ELEMENT_NODE) {
      if (state.root && root.closest?.(".clp-root")) return null;
      return root.outerHTML ?? root.innerHTML ?? null;
    }

    if ("innerHTML" in root && typeof root.innerHTML === "string") {
      return root.innerHTML;
    }

    if (root.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
      return Array.from(root.childNodes).map(serializeNode).join(" ");
    }

    return null;
  }

  function appendSnippet(parts, snippet) {
    const text = normalizeText(snippet);
    if (text) parts.push(text);
  }

  function getBlockById(html, id) {
    const start = html.indexOf(`id=${id}`);
    const quotedStart = start >= 0 ? start : html.indexOf(`id="${id}"`);
    const singleQuotedStart = quotedStart >= 0 ? quotedStart : html.indexOf(`id='${id}'`);
    if (singleQuotedStart < 0) return null;

    const blockStart = html.lastIndexOf("<div", singleQuotedStart);
    if (blockStart < 0) return getSnippetAt(html, singleQuotedStart, 0, 70000);

    const blockEnd = html.indexOf("</div>", singleQuotedStart);
    if (blockEnd < 0) return getSnippetAt(html, blockStart, 0, 70000);

    return html.slice(blockStart, Math.min(html.length, blockEnd + 6));
  }

  function getSnippetAround(html, marker, before, after) {
    const index = html.indexOf(marker);
    if (index < 0) return null;

    return getSnippetAt(html, index, before, after);
  }

  function getLastSnippetAround(html, marker, before, after) {
    const index = html.lastIndexOf(marker);
    if (index < 0) return null;

    return getSnippetAt(html, index, before, after);
  }

  function getSnippetAt(html, index, before, after) {
    const start = Math.max(0, index - before);
    const end = Math.min(html.length, index + after);

    return html.slice(start, end);
  }

  function serializeNode(node) {
    if (node.nodeType === Node.ELEMENT_NODE) return node.outerHTML ?? "";
    return node.textContent ?? "";
  }

  function htmlToText(html) {
    if (typeof html !== "string") return null;

    const decoded = decodeHtml(html).replace(/&amp;nbsp;|&nbsp;|&#160;/gi, " ");
    const stripped = decodeHtml(decoded)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ");

    return normalizeText(stripped);
  }

  function decodeHtml(value) {
    const textarea = document.createElement("textarea");

    textarea.innerHTML = value;
    return textarea.value;
  }

  function parseAuctionAndLot(raw) {
    const text = normalizeText(raw);
    if (!text) return { auctionId: null, lot: null };

    const match = text.match(/([A-Za-z0-9.-]+)\s*\/\s*([A-Za-z0-9.-]+)/);
    if (!match) return { auctionId: null, lot: text };

    return {
      auctionId: match[1],
      lot: match[2],
    };
  }

  function parseCopartLotVaga(raw) {
    const text = normalizeText(raw);
    if (!text) return null;

    const labeledMatch = text.match(/Lote\s*\/\s*Vaga\s*:\s*([A-Za-z0-9.-]+)\s*\/\s*([A-Za-z0-9.-]+)/i);
    const directMatch = text.match(/^([A-Za-z0-9.-]+)\s*\/\s*([A-Za-z0-9.-]+)$/i);
    const match = labeledMatch ?? directMatch;
    if (!match) return null;

    return {
      lot: normalizeCopartLotCandidate(match[1]),
      vaga: normalizeText(match[2]),
    };
  }

  function normalizeCopartLotIdentity(value, code) {
    const lot = normalizeText(value);
    const vehicleCode = normalizeText(code);
    if (!lot || /^0+$/.test(lot)) return null;
    // Corrige exclusivamente lote + código conhecido concatenados pelo DOM.
    if (/^\d{6,}$/.test(vehicleCode ?? "") && /^\d+$/.test(lot) && lot.endsWith(vehicleCode)) {
      const prefix = lot.slice(0, -vehicleCode.length);
      if (/^\d{1,4}$/.test(prefix)) return prefix.replace(/^0+(?=\d)/, "");
    }
    return /^\d+$/.test(lot) ? lot.replace(/^0+(?=\d)/, "") : lot;
  }

  function normalizeCopartCaptureLot(event) {
    if (!isRecord(event) || event.source !== "copart") return event;
    return { ...event, lot: normalizeCopartLotIdentity(event.lot, event.code) };
  }

  function normalizeCopartLotCandidate(value) {
    const lot = normalizeText(value);
    if (!lot) return null;

    if (INVALID_COPART_LOT_CANDIDATES.has(normalizeForMatch(lot))) return null;

    return lot;
  }

  function inferSaleStatus(message) {
    const text = normalizeForMatch(message ?? "");

    if (text.includes("NAO VENDIDO") || text.includes("NAO FOI VENDIDO")) return "not_sold";
    if (text.includes("VENDIDO") || text.includes("ARREMATADO") || text.includes("VENDA FINALIZADA") || text.includes("LEILAO FINALIZADO") || (text.includes("RESULTADO DA CONDICIONAL") && text.includes("FINALIZ"))) return "sold";
    if (text.includes("CONDICIONAL")) return "conditional";
    if (text.includes("DAR LANCE") || text.includes("LANCE") || text.includes("OFERTA ATUAL") || text.includes("MAIOR LANCE")) return "open";

    return null;
  }

  function inferEventType(input) {
    const text = normalizeForMatch(input.message ?? "");

    if (input.saleStatus === "sold" || input.saleStatus === "conditional") return "sale";
    if (input.saleStatus === "not_sold") return "closed";
    if (text.includes("NAO FOI VENDIDO") || text.includes("ENCERRADO")) return "closed";
    if (input.bid != null || text.includes("LANCE")) return "bid";

    return "snapshot";
  }

  function parseMoney(raw) {
    const text = normalizeText(raw);
    if (!text) return null;

    const match = text.match(/(\d{1,3}(?:\.\d{3})+(?:,\d{2})?|\d+(?:,\d{2})?)/);
    if (!match) return null;

    const value = Number.parseFloat(match[1].replace(/\./g, "").replace(",", "."));
    return Number.isFinite(value) ? Math.round(value) : null;
  }

  function formatMoneyValue(value) {
    const number = numberOrNull(value);
    return number != null ? `R$ ${Math.round(number).toLocaleString("pt-BR")}` : "—";
  }

  function formatMoneyNumber(value) {
    const number = numberOrNull(value);
    return number != null ? Math.round(number).toLocaleString("pt-BR") : "—";
  }

  function formatPercentageValue(value) {
    const number = numberOrNull(value);
    if (number == null) return "—";
    return `${number.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  }

  function formatMarginValue(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    const amount = Math.abs(Math.round(value)).toLocaleString("pt-BR");
    return value < 0 ? `- R$ ${amount}` : `R$ ${amount}`;
  }

  function buildReactiveFeeEstimate(baseFeeEstimate, bid) {
    if (bid == null || bid <= 0 || !isRecord(baseFeeEstimate)) return null;

    if (usesPublishedFees(baseFeeEstimate.source)) {
      const rate = numberOrNull(baseFeeEstimate.commissionRate), expenses = numberOrNull(baseFeeEstimate.operationalExpenses);
      if (rate == null || rate > 1 || expenses == null) return null;
      const logistics = baseFeeEstimate.source === "freitas" ? numberOrNull(baseFeeEstimate.logistics) ?? 0 : 0;
      const commission = Math.round(bid * rate * 100) / 100;
      const feesTotal = Math.round((commission + expenses + logistics) * 100) / 100;
      return { ...baseFeeEstimate, basePrice: bid, commission, dsal: 0, fixedFees: 0, logistics, feesTotal, total: Math.round((bid + feesTotal) * 100) / 100 };
    }

    const fixedFees = numberOrNull(baseFeeEstimate.fixedFees) ?? 0;
    if (baseFeeEstimate.mode === "fixed") {
      return {
        ...baseFeeEstimate,
        basePrice: bid,
        feesTotal: fixedFees,
        total: bid + fixedFees,
      };
    }

    const commission = Math.round(bid * 0.05);
    const dsal = findReactiveDsalFee(bid);
    const logistics = numberOrNull(baseFeeEstimate.logistics) ?? 0;
    const feesTotal = commission + dsal + fixedFees + logistics;

    return {
      ...baseFeeEstimate,
      basePrice: bid,
      commission,
      dsal,
      feesTotal,
      total: bid + feesTotal,
    };
  }

  function findReactiveDsalFee(price) {
    if (price < 5000) return 600;
    if (price < 10000) return 900;
    if (price < 20000) return 1400;
    if (price < 30000) return 1900;
    if (price < 50000) return 2900;
    if (price < 75000) return 3500;
    return 4500;
  }

  function numberOrNull(value) {
    if (value == null || value === "") return null;
    const number = typeof value === "number" ? value : Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  }

  function calculatePercent(value, fipe) {
    const currentValue = numberOrNull(value);
    const currentFipe = numberOrNull(fipe);
    if (currentValue == null || currentFipe == null || currentFipe <= 0) return null;
    return Math.round((currentValue / currentFipe) * 100);
  }

  function calculateDecimalPercent(value, fipe) {
    const currentValue = numberOrNull(value);
    const currentFipe = numberOrNull(fipe);
    if (currentValue == null || currentFipe == null || currentFipe <= 0) return null;
    return Math.round((currentValue / currentFipe) * 1000) / 10;
  }

  function extractLatestYear(value) {
    const years = [...String(value ?? "").matchAll(/\b((?:19|20)\d{2})\b/g)]
      .map((match) => Number(match[1]))
      .filter(Number.isFinite);
    return years.length > 0 ? Math.max(...years) : null;
  }

  function getStatusPresentation(value) {
    if (value === "sold") return { key: "sold", label: "Vendido" };
    if (value === "conditional") return { key: "conditional", label: "Condicional" };
    if (value === "not_sold") return { key: "not-sold", label: "Não vendido" };
    if (value === "open") return { key: "open", label: "Em disputa" };
    return { key: "waiting", label: "Aguardando" };
  }

  function extractMoneyText(raw) {
    const text = normalizeText(raw);
    if (!text) return null;

    const match = text.match(/R\$\s*\d{1,3}(?:\.\d{3})*(?:,\d{2})?|R\$\s*\d+(?:,\d{2})?/i);
    return match ? normalizeText(match[0]) : null;
  }

  function findTextValue(text, regex) {
    const match = regex.exec(text);
    return normalizeText(match?.[1] ?? null);
  }

  function normalizeYearModel(value) {
    const text = normalizeText(value);
    return text ? text.replace(/\s*\/\s*/g, " / ") : null;
  }

  function normalizeLabel(value) {
    return normalizeForMatch(value ?? "")
      .replace(/:/g, "")
      .replace(/[^A-Z0-9]+/g, " ")
      .trim()
      .toLowerCase();
  }

  // Placeholders como "0"/"000" não identificam lote nem leilão; aceitá-los
  // juntava veículos diferentes no mesmo item local e na mesma URL do Bot.
  function normalizeLotCode(value) {
    const text = normalizeText(value);
    return text && !/^0+$/.test(text) ? text : null;
  }

  function normalizeText(value) {
    if (typeof value !== "string") return null;

    const text = value
      .replace(/&amp;nbsp;|&nbsp;|&#160;/gi, " ")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return text || null;
  }

  function normalizeForMatch(value) {
    return String(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function classListMatches(value, pattern) {
    if (!value) return false;

    return new RegExp(pattern).test(value);
  }

  function removeEmptyValues(value) {
    const output = {};

    for (const [key, item] of Object.entries(value)) {
      if (item != null) output[key] = item;
    }

    return output;
  }

  function isRecord(value) {
    return value != null && typeof value === "object" && !Array.isArray(value);
  }

  function coalesceText(...values) {
    for (const value of values) {
      const text = normalizeText(value);
      if (text) return text;
    }

    return null;
  }

  function absolutizeUrl(raw) {
    if (typeof raw !== "string" || !raw.trim()) return null;

    try {
      return new URL(raw.trim(), location.href).toString();
    }
    catch {
      return raw.trim();
    }
  }

  function buildCopartVehicleUrl(code) {
    const normalized = typeof code === "string" ? code.replace(/\D/g, "") : "";
    return normalized ? `https://www.copart.com.br/lot/${normalized}` : null;
  }

  function buildRecaptureRequestUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return rawUrl;

    try {
      const url = new URL(rawUrl, location.href);
      url.searchParams.set("picareta_recapture", "1");
      return url.toString();
    }
    catch {
      return rawUrl;
    }
  }

  function consumeRecaptureRequest() {
    try {
      const url = new URL(location.href);
      if (url.searchParams.get("picareta_recapture") !== "1") return false;
      url.searchParams.delete("picareta_recapture");
      window.history.replaceState(window.history.state, "", url.toString());
      return true;
    }
    catch {
      return false;
    }
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function isSupportedPage() {
    try {
      const url = new URL(location.href);

      if (url.protocol === "file:") {
        const path = decodeURIComponent(url.pathname)
          .replace(/\\/g, "/")
          .toLowerCase();

        return path.includes("/.extension/copart-live-collector/exemples/")
          || path.includes("/.extension/copart-live-collector/vip/")
          || path.includes("/.extension/sodre/")
          || /\/data\/\.aovivo-pestana\.html$/.test(path);
      }

      if (url.protocol === "about:" && window.top !== window) return true;

      if (url.protocol !== "http:" && url.protocol !== "https:") return false;

      return ADAPTERS.some((adapter) => adapterMatchesHref(adapter, url.href));
    }
    catch {
      return false;
    }
  }

  function getActiveAdapter() {
    const href = getCurrentHref();
    const adapter = ADAPTERS.find((item) => adapterMatchesHref(item, href));

    return adapter ?? state.adapter ?? COPART_ADAPTER;
  }

  function getAdapterForEvent(event) {
    if (event?.source === PESTANA_ADAPTER.source) return PESTANA_ADAPTER;
    if (event?.source === FREITAS_ADAPTER.source) return FREITAS_ADAPTER;
    if (event?.source === VIP_ADAPTER.source) return VIP_ADAPTER;
    if (event?.source === SODRE_ADAPTER.source) return SODRE_ADAPTER;
    if (event?.source === COPART_ADAPTER.source || event?.source === "copart-live") return COPART_ADAPTER;

    return getActiveAdapter();
  }

  function adapterMatchesHref(adapter, href) {
    if (adapter.id === "pestana") return isPestanaHref(href);
    if (adapter.id === "freitas") return isFreitasHref(href);
    if (adapter.id === "vipleiloes") return isVipHref(href);
    if (adapter.id === "sodre") return isSodreHref(href);
    return isCopartHref(href);
  }

  function isPestanaHref(href) {
    try {
      const url = new URL(href);
      if (url.protocol === "file:") return /\/data\/\.aovivo-pestana\.html$/i.test(decodeURIComponent(url.pathname));
      return url.protocol === "https:" && !url.username && !url.password
        && ["www.pestanaleiloes.com.br", "pestanaleiloes.com.br"].includes(url.hostname)
        && /^\/agenda-de-leiloes\/[1-9]\d*\/aovivo\/?$/i.test(url.pathname);
    } catch { return false; }
  }

  // Página pública do painel (embute o iframe) e o próprio pregão no Painel 4.0.
  // Player, galeria e demais rotas do painel4 não carregam o assistente.
  function isFreitasHref(href) {
    try {
      const url = new URL(href);
      if (url.protocol !== "https:" || url.username || url.password) return false;
      if (["www.freitasleiloeiro.com.br", "freitasleiloeiro.com.br"].includes(url.hostname)) {
        return /^\/Leiloes\/Painel\/?$/i.test(url.pathname) && /^[1-9]\d{0,9}$/.test(url.searchParams.get("leilaoId") ?? "");
      }
      return /^painel\d*\.freitasleiloeiro\.com\.br$/i.test(url.hostname) && /^\/Leiloes\/Pregao\/[1-9]\d{0,9}\/?$/i.test(url.pathname);
    } catch { return false; }
  }

  function isSodreHref(href) {
    try {
      const url = new URL(href);
      if (url.protocol === "file:") {
        return decodeURIComponent(url.pathname).replace(/\\/g, "/").toLowerCase().includes("/.extension/sodre/");
      }

      return (url.hostname === "sodresantoro.com.br" || url.hostname.endsWith(".sodresantoro.com.br"))
        && (/\/app\/telao\//i.test(url.pathname) || /^\/leilao\/[1-9]\d*\/lote\/[1-9]\d*\/?$/i.test(url.pathname));
    }
    catch {
      return false;
    }
  }

  function isVipHref(href) {
    try {
      const url = new URL(href);
      if (url.protocol === "file:") {
        return decodeURIComponent(url.pathname).replace(/\\/g, "/").toLowerCase().includes("/.extension/copart-live-collector/vip/");
      }

      return (url.hostname === "vipleiloes.com.br" || url.hostname.endsWith(".vipleiloes.com.br"))
        && /\/eventoonline\//i.test(url.pathname);
    }
    catch {
      return false;
    }
  }

  function isCopartHref(href) {
    try {
      const url = new URL(href);
      if (url.protocol === "file:") {
        return decodeURIComponent(url.pathname).replace(/\\/g, "/").toLowerCase().includes("/.extension/copart-live-collector/exemples/");
      }

      const host = url.hostname;
      return host === "copart.com.br" || host.endsWith(".copart.com.br") || host === "copart.com" || host.endsWith(".copart.com");
    }
    catch {
      return false;
    }
  }

  function getCurrentHref() {
    try {
      return location.href;
    }
    catch {
      return "";
    }
  }
})();
