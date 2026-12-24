// The one RPC catalogue: every `<module>.<function>` the local service serves,
// declared once with what the rest of the app needs to know about it. The
// service binds a handler and an argument schema to each name (its tables are
// typed by RpcName, so a missing or extra one does not compile); the window's
// `api` is built from it; the agent policy reads its area and switches here.
import type { AgentArea } from "./agent-access";

/**
 * What a change announcement is about. `records`: business data changed, so
 * every read refreshes. `notifications`: only the notification center's own
 * rows. `agents`: an agent attached, called or left, or the connector turned.
 */
export type ChangeKind = "records" | "notifications" | "agents";

export interface RpcEntry {
  /** A write needs a clientMutationId, gets the write connection and announces a change. */
  kind: "read" | "write";
  /** false: no agent may call it, whatever its grant (deleting, imports, bulk changes, issuing documents, settings). */
  agent?: false;
  /** The grant area it needs, when not its module's. */
  area?: AgentArea;
  /** About money and nothing else: an agent needs See prices. */
  money?: true;
  /**
   * The read (same module) that gives back the record an agent's edit replaces: by its id, or among
   * the rows of a list. An edit of some fields keeps the rest from it, prices an agent cannot see included.
   */
  getter?: string;
  /**
   * Arguments only the window sends; left out, the save keeps what they set. An agent is never
   * offered them and they are dropped from its calls, so a save without them stays open to an
   * agent that cannot see prices (an item's supplier links carry costs).
   */
  windowOnly?: readonly string[];
  /** Arguments every agent's call carries, whatever it sends: a document an agent makes is always a draft. */
  agentSends?: Readonly<Record<string, unknown>>;
  /**
   * True on a create or action write whose `id` is a new id or names another record, never an
   * edit replacing stored prices, so an agent without See prices may run it without a getter.
   */
  action?: true;
}

interface RpcModuleEntry {
  /** The grant area of the module's RPCs; null: no agent reaches the module. */
  area: AgentArea | null;
  /** What the module's writes change, when not records. */
  change?: Exclude<ChangeKind, "records">;
  rpcs: Record<string, RpcEntry>;
}

const READ = { kind: "read" } as const;
const WRITE = { kind: "write" } as const;

export const RPC_CATALOGUE = {
  accountant: {
    area: "business",
    rpcs: {
      getExport: { kind: "read", money: true },
    },
  },
  activity: {
    area: "business",
    rpcs: {
      findBulkChanges: { kind: "read", agent: false },
      list: READ,
      listBulkItems: { kind: "read", agent: false },
      reverse: { kind: "write", agent: false },
      reverseAnalyze: { kind: "read", agent: false },
    },
  },
  agentGrants: {
    area: null,
    rpcs: {
      createGrant: WRITE,
      listGrants: READ,
      revokeGrant: WRITE,
      updateGrant: WRITE,
    },
  },
  bookings: {
    area: "stays",
    rpcs: {
      deleteBooking: { kind: "write", agent: false },
      getBooking: READ,
      listBookings: READ,
      upsertBooking: { kind: "write", getter: "getBooking" },
    },
  },
  businessProfile: {
    area: "business",
    rpcs: {
      getBusinessProfile: READ,
      saveBusinessProfile: { kind: "write", agent: false },
    },
  },
  calendar: {
    area: "schedule",
    rpcs: {
      deleteCalendar: { kind: "write", agent: false },
      deleteCalendarEvent: { kind: "write", agent: false },
      getCalendarEvent: READ,
      listCalendarPageData: READ,
      upsertCalendar: WRITE,
      upsertCalendarEvent: { kind: "write", getter: "getCalendarEvent" },
    },
  },
  catalog: {
    area: "stock",
    rpcs: {
      deleteCatalogItem: { kind: "write", agent: false },
      getCatalogItem: READ,
      getImportPreview: { kind: "read", agent: false },
      importCatalogItems: { kind: "write", agent: false },
      listCatalogItems: READ,
      listTemplates: READ,
      updateCatalogItems: { kind: "write", agent: false },
      upsertCatalogItem: { kind: "write", getter: "getCatalogItem", windowOnly: ["suppliers"] },
    },
  },
  checkInLog: {
    area: "workshop",
    rpcs: {
      addEntry: WRITE,
      closeEntry: WRITE,
      deleteEntry: { kind: "write", agent: false },
      listEntries: READ,
    },
  },
  crm: {
    area: "sales",
    rpcs: {
      addActivity: WRITE,
      convertLead: WRITE,
      deleteLead: { kind: "write", agent: false },
      getLead: READ,
      listActivities: READ,
      listDueFollowUps: READ,
      listLeads: READ,
      updateLeadStage: WRITE,
      upsertLead: { kind: "write", getter: "getLead" },
    },
  },
  customerSales: {
    area: "sales",
    rpcs: {
      deleteCustomerSale: { kind: "write", agent: false },
      deletePayment: { kind: "write", agent: false },
      deleteReturn: { kind: "write", agent: false },
      // The stock behind a product: the sale and the refusals tell an agent what it needs.
      getReturnOptions: { kind: "read", agent: false },
      listCustomerSales: READ,
      recordPayment: { kind: "write", money: true },
      recordReturn: { kind: "write", money: true },
      upsertCustomerSale: { kind: "write", getter: "listCustomerSales" },
    },
  },
  customers: {
    area: "sales",
    rpcs: {
      deleteCustomer: { kind: "write", agent: false },
      getCreditStatus: { kind: "read", money: true },
      getCustomer: READ,
      getImportPreview: { kind: "read", agent: false },
      importCustomers: { kind: "write", agent: false },
      listCustomers: READ,
      updateCustomerAvatar: { kind: "write", agent: false },
      upsertCustomer: { kind: "write", getter: "getCustomer" },
    },
  },
  entities: {
    area: null,
    rpcs: {
      deleteAnalyze: READ,
    },
  },
  files: {
    area: null,
    rpcs: {
      addRecordFile: WRITE,
      deleteRecordFile: WRITE,
      getFile: READ,
      listRecordFiles: READ,
    },
  },
  fiscalDocuments: {
    area: "sales",
    rpcs: {
      deleteFiscalDocument: { kind: "write", agent: false },
      listFiscalDocuments: READ,
      upsertFiscalDocument: { kind: "write", agent: false },
    },
  },
  inventory: {
    area: "stock",
    rpcs: {
      createStockMovement: { kind: "write", action: true },
      deleteInventoryCategory: { kind: "write", agent: false },
      deleteInventoryItem: { kind: "write", agent: false },
      getInventoryItem: READ,
      getOpeningStockImportPreview: { kind: "read", agent: false },
      importOpeningStock: { kind: "write", agent: false },
      listCountDueItems: READ,
      listInventoryCategories: READ,
      listInventoryItems: READ,
      listLowStockItems: READ,
      listStockCounts: READ,
      listSupplierPrices: { kind: "read", money: true },
      listStockMovements: READ,
      reconcileStockCount: WRITE,
      transferStock: WRITE,
      updateInventoryItems: { kind: "write", agent: false },
      upsertInventoryCategory: { kind: "write", getter: "listInventoryCategories" },
      upsertInventoryItem: { kind: "write", getter: "getInventoryItem", windowOnly: ["suppliers"] },
    },
  },
  invoices: {
    area: "sales",
    rpcs: {
      createCreditNote: { kind: "write", agent: false },
      // An agent leaves a sale's, a repair's, a rental's or a sold vehicle's document as a draft: only the person issues it.
      createCustomerSaleInvoice: { kind: "write", action: true, agentSends: { draft: true } },
      createDeliveryNote: { kind: "write", agent: false },
      // An agent invoices a repair, closes a rental or sells a listing the one way the window does: with its document.
      createRepairOrderInvoice: { kind: "write", area: "workshop", action: true, agentSends: { draft: true } },
      createVehicleRentalInvoice: { kind: "write", area: "workshop", action: true, agentSends: { draft: true } },
      createVehicleSaleInvoice: { kind: "write", area: "workshop", action: true, agentSends: { draft: true } },
      deleteInvoice: { kind: "write", agent: false },
      getInvoice: READ,
      issueInvoice: { kind: "write", agent: false },
      listInvoices: READ,
      updateDeliveryStatus: { kind: "write", agent: false },
      updateInvoiceLanguage: { kind: "write", agent: false },
    },
  },
  locations: {
    area: "business",
    rpcs: {
      deleteLocation: { kind: "write", agent: false },
      getLocation: READ,
      listLocations: READ,
      upsertLocation: { kind: "write", getter: "getLocation" },
    },
  },
  notifications: {
    area: null,
    change: "notifications",
    rpcs: {
      clear: WRITE,
      dismiss: WRITE,
      list: READ,
      markRead: WRITE,
      record: WRITE,
      syncAttention: WRITE,
      unreadCount: READ,
    },
  },
  pageData: {
    area: null,
    rpcs: {
      getAccommodationPageData: READ,
      getAppointmentsPageData: READ,
      getDashboardPageData: READ,
      getExpensesPageData: READ,
      getProcurementPageData: READ,
      getPersonnelPageData: READ,
      getRegisterClosurePageData: READ,
      getReportsPageData: READ,
      getVehiclesPageData: READ,
      getVehicleDetailPageData: READ,
      searchRecords: READ,
    },
  },
  personnel: {
    area: "business",
    rpcs: {
      deletePersonnel: { kind: "write", agent: false },
      getPersonnel: READ,
      listPersonnel: READ,
      upsertPersonnel: { kind: "write", getter: "getPersonnel", windowOnly: ["bookableServiceOverrides"] },
    },
  },
  priceLists: {
    area: "sales",
    rpcs: {
      deletePriceList: { kind: "write", agent: false },
      getResolvedPrices: { kind: "read", money: true },
      listPriceLists: { kind: "read", money: true },
      upsertPriceList: { kind: "write", money: true, getter: "listPriceLists" },
    },
  },
  productBundles: {
    area: "stock",
    rpcs: {
      deleteBundleComponent: { kind: "write", agent: false },
      listBundleComponents: READ,
      upsertBundleComponent: WRITE,
    },
  },
  productComponents: {
    area: "stock",
    rpcs: {
      deleteProductComponent: { kind: "write", agent: false },
      listProductComponents: READ,
      upsertProductComponent: { kind: "write", money: true },
    },
  },
  productSuppliers: {
    area: "stock",
    rpcs: {
      listProductSuppliers: READ,
      listSupplierProducts: READ,
      upsertProductSupplier: { kind: "write", money: true },
    },
  },
  purchaseOrders: {
    area: "purchasing",
    rpcs: {
      approvePurchaseOrder: WRITE,
      createReplenishmentDraft: WRITE,
      deletePayment: { kind: "write", agent: false },
      deletePurchaseOrder: { kind: "write", agent: false },
      getPurchaseOrder: READ,
      listPurchaseOrders: READ,
      receivePurchaseOrder: WRITE,
      recordPayment: { kind: "write", money: true },
      updatePurchaseOrderStatus: WRITE,
      upsertPurchaseOrder: { kind: "write", getter: "getPurchaseOrder" },
    },
  },
  quotes: {
    area: "sales",
    rpcs: {
      convertToSale: WRITE,
      deleteQuote: { kind: "write", agent: false },
      getQuote: READ,
      listQuotes: READ,
      updateQuoteStatus: WRITE,
      upsertQuote: { kind: "write", getter: "getQuote" },
    },
  },
  receivables: {
    area: "sales",
    rpcs: {
      getAging: { kind: "read", money: true },
      getReminder: { kind: "read", money: true },
      getStatement: { kind: "read", money: true },
    },
  },
  recurringExpenses: {
    area: "purchasing",
    rpcs: {
      deleteRecurringExpense: { kind: "write", agent: false },
      generateRecurringExpenseBill: WRITE,
      getRecurringExpense: READ,
      listRecurringExpenses: READ,
      upsertRecurringExpense: { kind: "write", getter: "getRecurringExpense" },
    },
  },
  recurringSales: {
    area: "sales",
    rpcs: {
      deleteRecurringSale: { kind: "write", agent: false },
      generateSale: WRITE,
      getRecurringSale: READ,
      listRecurringSales: READ,
      upsertRecurringSale: { kind: "write", getter: "getRecurringSale" },
    },
  },
  registerClosures: {
    area: "sales",
    rpcs: {
      deleteRegisterClosure: { kind: "write", agent: false },
      listRegisterClosures: { kind: "read", money: true },
      upsertRegisterClosure: { kind: "write", money: true, getter: "listRegisterClosures" },
    },
  },
  reminders: {
    area: "sales",
    rpcs: {
      listReminders: READ,
    },
  },
  rentalAgreements: {
    area: "workshop",
    rpcs: {
      deleteRentalAgreement: { kind: "write", agent: false },
      getRentalAgreement: READ,
      listRentalAgreements: READ,
      updateRentalAgreementStatus: WRITE,
      upsertRentalAgreement: { kind: "write", getter: "getRentalAgreement" },
    },
  },
  repairOrders: {
    area: "workshop",
    rpcs: {
      completeRepairOrder: WRITE,
      deleteJobHours: { kind: "write", agent: false },
      deleteRepairOrder: { kind: "write", agent: false },
      getRepairOrder: READ,
      listJobHours: READ,
      listRepairOrders: READ,
      updateRepairOrderStatus: WRITE,
      upsertJobHours: { kind: "write", getter: "listJobHours" },
      upsertRepairOrder: { kind: "write", getter: "getRepairOrder" },
    },
  },
  reports: {
    area: "business",
    rpcs: {
      deleteReport: { kind: "write", agent: false },
      getFilterOptions: READ,
      getReport: READ,
      getProfit: { kind: "read", money: true },
      getReportData: { kind: "read", money: true },
      getReportSchema: READ,
      listReports: READ,
      saveReport: { kind: "write", getter: "getReport" },
    },
  },
  serviceAppointments: {
    area: "schedule",
    rpcs: {
      convertAppointmentToRepairOrder: WRITE,
      deleteServiceAppointment: { kind: "write", agent: false },
      getAvailableSlots: READ,
      getServiceAppointment: READ,
      listServiceAppointments: READ,
      updateServiceAppointmentStatus: WRITE,
      upsertServiceAppointment: { kind: "write", getter: "getServiceAppointment" },
    },
  },
  settings: {
    area: "business",
    rpcs: {
      getSettings: READ,
      saveDocumentSeries: { kind: "write", agent: false },
      saveTaxCode: { kind: "write", agent: false },
      saveTaxGroup: { kind: "write", agent: false },
      updateCountrySettings: { kind: "write", agent: false },
      updatePaymentSettings: { kind: "write", agent: false },
      updateProcurementSettings: { kind: "write", agent: false },
      updateScheduleSettings: { kind: "write", agent: false },
      updateSettings: { kind: "write", agent: false },
      updateTimeZone: { kind: "write", agent: false },
      updateDocumentFormat: { kind: "write", agent: false },
    },
  },
  staffAvailability: {
    area: "schedule",
    rpcs: {
      deleteStaffAvailability: { kind: "write", agent: false },
      listStaffAvailability: READ,
      listOverlappingAppointments: READ,
      upsertStaffAvailability: { kind: "write", agent: false },
    },
  },
  shifts: {
    area: "business",
    rpcs: {
      deleteShift: { kind: "write", agent: false },
      listShifts: READ,
      upsertShift: WRITE,
    },
  },
  suppliers: {
    area: "purchasing",
    rpcs: {
      deleteSupplier: { kind: "write", agent: false },
      getImportPreview: { kind: "read", agent: false },
      getSupplier: READ,
      importSuppliers: { kind: "write", agent: false },
      listSuppliers: READ,
      updateSupplierAvatar: { kind: "write", agent: false },
      upsertSupplier: { kind: "write", getter: "getSupplier" },
    },
  },
  tracking: {
    area: "stock",
    rpcs: {
      listLots: READ,
      listSerials: READ,
      lookupSerial: READ,
      updateSerial: WRITE,
    },
  },
  vehicleSalesListings: {
    area: "workshop",
    rpcs: {
      deleteVehicleSalesListing: { kind: "write", agent: false },
      getVehicleSalesListing: READ,
      listVehicleSalesListings: READ,
      updateVehicleSalesListingStatus: WRITE,
      upsertVehicleSalesListing: { kind: "write", getter: "getVehicleSalesListing" },
    },
  },
  vehicles: {
    area: "workshop",
    rpcs: {
      deleteVehicle: { kind: "write", agent: false },
      getVehicle: READ,
      listVehicles: READ,
      upsertVehicle: { kind: "write", getter: "getVehicle" },
    },
  },
} as const satisfies Record<string, RpcModuleEntry>;

type Catalogue = typeof RPC_CATALOGUE;
export type RpcModule = keyof Catalogue;
export type RpcFunction<M extends RpcModule> = keyof Catalogue[M]["rpcs"] & string;
/** Every RPC name, `<module>.<function>`. */
export type RpcName = { [M in RpcModule]: `${M}.${RpcFunction<M>}` }[RpcModule];

/** A module's share of what each RPC is bound to (handler or argument schema): only catalogue names fit. */
export type RpcTable<T> = { [Name in RpcName]?: T };

const MODULES: Record<string, RpcModuleEntry> = RPC_CATALOGUE;

/** The catalogue entry and module of `name`, or null when no such RPC exists. */
export function rpcEntry(name: string): { module: RpcModuleEntry; entry: RpcEntry } | null {
  const dot = name.indexOf(".");
  const module = Object.prototype.hasOwnProperty.call(MODULES, name.slice(0, dot)) ? MODULES[name.slice(0, dot)] : undefined;
  const fn = name.slice(dot + 1);
  const entry = module && Object.prototype.hasOwnProperty.call(module.rpcs, fn) ? module.rpcs[fn] : undefined;
  return module && entry ? { module, entry } : null;
}

export const isRpcName = (name: string): name is RpcName => rpcEntry(name) !== null;
export const isWriteRpc = (name: string): boolean => rpcEntry(name)?.entry.kind === "write";

/** What a committed write of `name` changed. */
export const changeKindOf = (name: string): ChangeKind => rpcEntry(name)?.module.change ?? "records";

export const RPC_NAMES = Object.entries(MODULES).flatMap(([module, { rpcs }]) =>
  Object.keys(rpcs).map((fn) => `${module}.${fn}` as RpcName),
);
