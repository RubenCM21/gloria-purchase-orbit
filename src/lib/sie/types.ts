import type { Severity, Sku } from "./master";

export type Agent = "A0" | "A1" | "A2" | "A3" | "A4" | "A5" | "A6" | "PM" | "QMS" | "BI" | "ERP" | "Reloj" | "Cliente" | "Usuario";

export interface Commit { orderId: string; deliveryId: string; qty: number }

export type Quality = "inspeccion" | "lista_decision" | "retenido" | "liberado" | "rechazado";
export interface Lot {
  id: string; sku: Sku; qty: number; initialQty: number; mfg: number; expiry: number;
  quality: Quality; releaseDue: number; zone: string; origin: string; commits: Commit[];
  note?: string;
}

export type OpStatus = "planificada" | "liberada" | "en_ejecucion" | "interrumpida" | "esperando" | "terminada" | "cancelada";
export interface Op {
  id: string; sku: Sku; qty: number; expectedGood: number; produced: number; status: OpStatus;
  day: number; shift: 0 | 1; start: number; end: number; runFrom: number | null; remainingH: number;
  commits: Commit[]; protectedQty: number; lotId: string | null; reason: string; token: number;
  stdCost: number; realCost: number; origin: "plan" | "ctp" | "tercero"; scrap: number;
}

export interface Machine {
  id: string; status: "operativa" | "averiada" | "mantenimiento" | "esperando_acreditacion" | "esperando_sanitaria";
  condition: number; hours: number; nextPm: number; otId: string | null; failures: number; repairHours: number;
  downSince: number | null; availableAgain: number | null;
}
export interface WorkOrder {
  id: string; machineId: string; kind: "preventivo" | "correctivo" | "condicion"; severity?: Severity;
  start: number; estEnd: number; status: "programada" | "en_ejecucion" | "esperando_acreditacion" | "esperando_sanitaria" | "cerrada";
  cost: number; incidentId?: string; sanitaryMin: number; note: string; token: number;
  sanitaryDue?: number;
}

export interface MaterialStock { id: string; qty: number; inInspection: number }
export interface MilkBatch { id: string; liters: number; received: number; center: string; quality: "inspeccion" | "conforme" | "retenido" | "rechazado" }
export interface Transfer { id: string; lotId: string; vehicleId: string; depart: number; arrive: number; status: "programado" | "en_transito" | "recibido"; cost: number }
export interface PurchaseOrder {
  id: string; materialId: string; supplierId: string; qty: number; price: number; total: number;
  created: number; eta: number; status: "esperando_decision" | "emitida" | "recibida" | "en_inspeccion" | "retenida" | "conforme" | "rechazada";
  reason: string; token: number;
}

export interface Line { sku: Sku; qty: number }
export interface PricedLine extends Line { listPrice: number; discount: number; netPrice: number; amount: number; margin: number }
export type PayMode = "anticipado" | "contra_entrega" | "credito" | "abono_credito";
export interface PlanDelivery { date: number; window: [number, number]; lines: Line[]; source: string }
export interface QuoteEval {
  lines: PricedLine[]; subtotal: number; igv: number; total: number;
  maxDiscount: number; marginOk: boolean;
  deliveries: PlanDelivery[]; earliestFull: number | null; availability: string;
  creditAvailable: number; requiredAdvance: number; advancePaid: number; payOk: boolean; payNote: string;
  issues: string[]; ready: boolean; computedAt: number;
}
export interface Quote {
  id: string; clientId: string; version: number;
  status: "negociacion" | "pendiente" | "aceptada" | "vencida" | "cancelada";
  lines: Line[]; discountRequested: number; discountAgreed: number;
  approvalId: string | null;
  deliveryMode: "unica" | "parcial" | null; requestedDate: number | null;
  address: string; contact: string; payment: PayMode | null;
  createdAt: number; validUntil: number; eval: QuoteEval | null; orderId: string | null;
}
export interface DiscountApproval {
  id: string; quoteId: string; clientId: string; requested: number; status: "pendiente" | "aprobada" | "rechazada" | "contraoferta" | "cancelada";
  resolved: number | null; created: number; decidedAt: number | null; quoteVersion: number;
}

export interface Delivery {
  id: string; orderId: string; clientId: string; seq: number; date: number; window: [number, number];
  originalDate: number; lines: Line[]; prep: "pendiente" | "picking" | "packing" | "staging" | "cargado" | "despachado";
  transport: "planificado" | "despachado" | "en_transito" | "en_destino" | "con_incidencia" | "entregado" | "no_realizada";
  state: "pendiente" | "parcial" | "completa" | "no_realizada";
  tripId: string | null; pickStart: number | null; pickEnd: number | null; packEnd: number | null; loadEnd: number | null;
  picks: { lotId: string; sku: Sku; qty: number }[]; delivered: Line[]; pod: Pod | null;
  risk: string | null; proposal: { date: number; reason: string } | null; kg: number; m3: number; pallets: number;
  eta: number | null; arrivedAt: number | null; invoiceId: string | null; hold: string | null;
}
export interface Pod { receiver: string; at: number; lines: Line[]; notes: string; signed: boolean; payMethod?: string; payAmount?: number; payRef?: string }
export interface Order {
  id: string; clientId: string; quoteId: string; quoteVersion: number; created: number;
  lines: PricedLine[]; subtotal: number; igv: number; total: number;
  payment: PayMode; termDays: number; advance: number; financed: number;
  address: string; contact: string; deliveryIds: string[];
  erp: "confirmado" | "en_ejecucion" | "completado" | "cancelado";
  availability: "stock" | "suministro_futuro" | "capacidad_adicional" | "en_riesgo";
  idempotencyKey: string;
}

export interface Leg { from: string; to: string; edgeId: string; start: number; end: number; km: number }
export interface Stop { deliveryId: string; node: string; arrive: number; leave: number; done: boolean }
export interface Trip {
  id: string; vehicleId: string; driverId: string; date: number; depart: number; returnAt: number;
  stops: Stop[]; legs: Leg[]; status: "planificado" | "en_ruta" | "finalizado" | "cancelado";
  token: number; kg: number; m3: number; pallets: number; km: number; cost: number; cold: boolean; note: string;
}
export interface Vehicle { id: string; status: "operativo" | "averiado" | "fuera_servicio"; until: number | null; temp: number | null }
export interface Driver { id: string; available: boolean; until: number | null }
export interface RoadIncident { id: string; edgeId: string; factor: number; closed: boolean; until: number; label: string }

export interface Invoice {
  id: string; clientId: string; orderId: string; deliveryId: string | null; kind: "anticipo" | "venta";
  issued: number; net: number; igv: number; total: number; advanceApplied: number; balance: number; due: number;
  status: "pendiente" | "parcial" | "pagada" | "vencida";
}
export interface Payment {
  id: string; clientId: string; orderId: string | null; quoteId: string | null; invoiceId: string | null;
  amount: number; method: string; reference: string; at: number; status: "por_verificar" | "verificado" | "aplicado" | "rechazado" | "saldo_a_favor";
  applied: number; note: string;
}
export interface Payable { id: string; supplier: string; source: string; amount: number; due: number; status: "programada" | "pagada" | "bloqueada"; created: number }
export interface Entry { id: string; at: number; memo: string; lines: { account: string; debit: number; credit: number }[] }
export interface BudgetLine { id: string; name: string; amount: number; committed: number; executed: number }
export interface ExtraCost { id: string; at: number; origin: string; concept: string; amount: number; center: string; incidentId?: string }

export interface Incident {
  id: string; area: string; type: string; label: string; resource: string; description: string;
  severity: Severity | null; durationH: number; magnitude: number; cost: number;
  activation: "inmediata" | "programada"; at: number; status: "programada" | "activa" | "en_tratamiento" | "resuelta";
  agents: Agent[]; impact: string[]; alternatives: string[]; solution: string; justification: string;
  activatedAt: number | null; respondedAt: number | null; resolvedAt: number | null; economic: number;
}

export interface SieEvent {
  id: number; at: number; real: number; type: string; origin: Agent; entity: string; summary: string;
  rule?: string; decision?: string; next?: string; correlation?: string;
}
export interface Notice { id: number; clientId: string; at: number; text: string; read: boolean }
export interface ChatMsg { role: "user" | "assistant"; text: string; at: number; card?: "quote" }
export interface ChatSession { id: string; clientId: string; messages: ChatMsg[]; quoteId: string | null; archived: boolean; started: number }

export interface AgendaItem { id: number; at: number; type: string; ref: string; token?: number }

export type ModulePath = "/interno" | "/interno/comercial" | "/interno/planeamiento" | "/interno/produccion" | "/interno/activos" | "/interno/abastecimiento" | "/interno/calidad" | "/interno/almacenes" | "/interno/transporte" | "/interno/finanzas" | "/interno/bi" | "/interno/simulacion" | "/interno/configuracion" | "/interno/auditoria";
export interface Decision { id: string; kind: string; title: string; detail: string; owner: string; ref: ModulePath; created: number }

export interface SieState {
  schema: 6; seq: number; now: number;
  clock: { simAt: number; realAt: number; speed: number; running: boolean };
  aiDown: boolean;
  transfers: Transfer[];
  lots: Lot[]; ops: Op[]; machines: Machine[]; workOrders: WorkOrder[];
  crewsOut: { crew: string; qty: number; until: number; incidentId: string }[];
  materials: MaterialStock[]; milk: MilkBatch[]; purchases: PurchaseOrder[];
  acopioCut: Record<string, { liters: number; until: number }>;
  supplierDelay: Record<string, number>;
  quotes: Quote[]; approvals: DiscountApproval[]; orders: Order[]; deliveries: Delivery[];
  trips: Trip[]; vehicles: Vehicle[]; drivers: Driver[]; roads: RoadIncident[]; forkliftDownUntil: number;
  invoices: Invoice[]; payments: Payment[]; payables: Payable[]; ledger: Entry[]; balances: Record<string, number>; budget: BudgetLine[]; extras: ExtraCost[];
  demandHistory: Record<Sku, { day: number; qty: number; forecast: number | null }[]>;
  incidents: Incident[]; events: SieEvent[]; notices: Notice[]; chats: ChatSession[];
  demandBoost: Record<string, { factor: number; until: number }>;
  agenda: AgendaItem[]; pendingAdjust: { id: string; lotId: string; diff: number; cost: number; created: number }[];
  stats: { autoActs: number; humanActs: number; totalEvents: number };
}
