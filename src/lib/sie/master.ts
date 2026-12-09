// Master data (spec v6.0, Parte I). Academic parameters, not Gloria's internal data.
export type Sku = "PRD-001" | "PRD-002" | "PRD-003";
export const SKUS: Sku[] = ["PRD-001", "PRD-002", "PRD-003"];

export interface Product {
  sku: Sku;
  name: string;
  short: string;
  unit: string;
  pack: string;
  listPrice: number;
  stdCost: number;
  minMargin: number;
  kg: number;
  m3: number;
  shelfDays: number;
  minLifePct: number;
  cold: boolean;
  perPallet: number;
  dailyDemand: number;
  safety: number;
  rate: number; // effective boxes/h (bottleneck)
  minLot: number;
  inspectionH: number;
  crew: number;
  machines: string[];
  milkL: number;
  image: string;
}
export const IGV = 0.18;
export const PRODUCTS: Record<Sku, Product> = {
  "PRD-001": {
    sku: "PRD-001", name: "Leche UHT entera", short: "UHT", unit: "1 L", pack: "Caja de 12 unidades",
    listPrice: 60, stdCost: 45, minMargin: 0.15, kg: 13, m3: 0.018, shelfDays: 180, minLifePct: 0.5,
    cold: false, perPallet: 60, dailyDemand: 600, safety: 300, rate: 150, minLot: 150, inspectionH: 7 * 24,
    crew: 5, machines: ["M-01", "M-02", "M-03", "M-04", "M-05", "M-06", "M-16", "M-17"], milkL: 12.4,
    image: "uht",
  },
  "PRD-002": {
    sku: "PRD-002", name: "Leche evaporada entera", short: "Evaporada", unit: "400 g", pack: "Caja de 48 unidades",
    listPrice: 168, stdCost: 128, minMargin: 0.15, kg: 22, m3: 0.026, shelfDays: 270, minLifePct: 0.5,
    cold: false, perPallet: 48, dailyDemand: 900, safety: 450, rate: 300, minLot: 300, inspectionH: 15 * 24,
    crew: 6, machines: ["M-01", "M-02", "M-07", "M-08", "M-09", "M-10", "M-11", "M-16", "M-17"], milkL: 40,
    image: "evaporada",
  },
  "PRD-003": {
    sku: "PRD-003", name: "Leche fresca pasteurizada", short: "Fresca", unit: "1 L", pack: "Caja de 12 unidades",
    listPrice: 54, stdCost: 35, minMargin: 0.25, kg: 13, m3: 0.018, shelfDays: 21, minLifePct: 0.7,
    cold: true, perPallet: 60, dailyDemand: 300, safety: 100, rate: 100, minLot: 100, inspectionH: 4,
    crew: 5, machines: ["M-01", "M-02", "M-03", "M-12", "M-13", "M-14", "M-15", "M-16", "M-17", "M-18"],
    milkL: 12.4, image: "fresca",
  },
};
export const SHIFT_EFFECTIVE_H = 7; // 8 h shift minus CIP / set-up
export const SHIFTS = [6, 14] as const; // 06:00-14:00 base, 14:00-22:00 additional

export interface ClientMaster {
  id: string; name: string; legal: string; ruc: string; credit: number; termDays: number;
  window: [number, number]; node: string; district: string; address: string; contact: string; phone: string;
}
export const CLIENTS: ClientMaster[] = [
  { id: "CLI-LA-001", name: "ALAMEDA", legal: "Comercial La Alameda S.A.C.", ruc: "20999000011 (académico)", credit: 30000, termDays: 30, window: [8, 12], node: "ATE", district: "Ate", address: "Av. Nicolás Ayllón 4820, Ate (sintética)", contact: "Rosa Quispe", phone: "900 000 101" },
  { id: "CLI-SM-002", name: "SANTA MARÍA", legal: "Distribuidora Santa María E.I.R.L.", ruc: "20999000022 (académico)", credit: 0, termDays: 0, window: [9, 13], node: "SJL", district: "San Juan de Lurigancho", address: "Av. Próceres de la Independencia 2150, SJL (sintética)", contact: "Luis Huamán", phone: "900 000 202" },
  { id: "CLI-NC-003", name: "NORTE CENTRO", legal: "Mayorista Norte Centro S.A.", ruc: "20999000033 (académico)", credit: 8000, termDays: 15, window: [8, 12], node: "OLI", district: "Los Olivos", address: "Av. Carlos Izaguirre 990, Los Olivos (sintética)", contact: "Carmen Rojas", phone: "900 000 303" },
];
export const COMMERCIAL = { autoMax: 0.05, chiefMax: 0.1, quoteDays: 7, codMax: 15000 };

export interface MachineMaster { id: string; name: string; products: string; capacity: string; pmDays: number; pmHours: number }
export const MACHINES: MachineMaster[] = [
  { id: "M-01", name: "Recepción y filtración", products: "Los tres", capacity: "16,000 L/h", pmDays: 30, pmHours: 2 },
  { id: "M-02", name: "Estandarización y almacenamiento intermedio", products: "Los tres", capacity: "16,000 L/h", pmDays: 30, pmHours: 2 },
  { id: "M-03", name: "Homogeneizador UHT/fresca", products: "UHT y fresca", capacity: "4,000 L/h", pmDays: 60, pmHours: 3 },
  { id: "M-04", name: "Tratamiento UHT", products: "UHT", capacity: "200 cajas/h", pmDays: 30, pmHours: 4 },
  { id: "M-05", name: "Envasadora aséptica", products: "UHT", capacity: "150 cajas/h", pmDays: 30, pmHours: 2 },
  { id: "M-06", name: "Empaquetadora UHT", products: "UHT", capacity: "200 cajas/h", pmDays: 30, pmHours: 2 },
  { id: "M-07", name: "Evaporador", products: "Evaporada", capacity: "350 cajas/h", pmDays: 45, pmHours: 6 },
  { id: "M-08", name: "Homogeneizador de evaporada", products: "Evaporada", capacity: "350 cajas/h", pmDays: 60, pmHours: 3 },
  { id: "M-09", name: "Llenadora y cerradora de latas", products: "Evaporada", capacity: "300 cajas/h", pmDays: 30, pmHours: 4 },
  { id: "M-10", name: "Esterilizador", products: "Evaporada", capacity: "300 cajas/ciclo 1 h", pmDays: 45, pmHours: 4 },
  { id: "M-11", name: "Enfriamiento y empaquetado", products: "Evaporada", capacity: "350 cajas/h", pmDays: 30, pmHours: 2 },
  { id: "M-12", name: "Pasteurizador", products: "Fresca", capacity: "150 cajas/h", pmDays: 30, pmHours: 2 },
  { id: "M-13", name: "Enfriador", products: "Fresca", capacity: "150 cajas/h", pmDays: 30, pmHours: 2 },
  { id: "M-14", name: "Envasadora refrigerada", products: "Fresca", capacity: "100 cajas/h", pmDays: 30, pmHours: 2 },
  { id: "M-15", name: "Empaquetadora fresca", products: "Fresca", capacity: "150 cajas/h", pmDays: 30, pmHours: 2 },
  { id: "M-16", name: "Sistema CIP", products: "Los tres", capacity: "1 circuito simultáneo", pmDays: 30, pmHours: 2 },
  { id: "M-17", name: "Servicios de vapor y energía", products: "Los tres", capacity: "Compartido", pmDays: 30, pmHours: 4 },
  { id: "M-18", name: "Sistema de refrigeración", products: "Fresca y leche cruda", capacity: "Compartido", pmDays: 30, pmHours: 3 },
];
export const REPAIR_H = { leve: 0.5, moderada: 2, grave: 6, critica: 12 } as const;
export type Severity = keyof typeof REPAIR_H;
export const SANITARY_MIN = { leve: 30, moderada: 90, grave: 90, critica: 90 } as const;

export const CREWS: { id: string; name: string; perShift: number }[] = [
  { id: "REC", name: "Recepción y estandarización", perShift: 3 },
  { id: "PRD-001", name: "Línea UHT", perShift: 5 },
  { id: "PRD-002", name: "Línea evaporada", perShift: 6 },
  { id: "PRD-003", name: "Línea fresca", perShift: 5 },
  { id: "MAN", name: "Mantenimiento (técnicos)", perShift: 4 },
  { id: "CAL", name: "Calidad (analistas)", perShift: 3 },
  { id: "ALM", name: "Almacenes (operarios)", perShift: 10 },
];

export interface MaterialMaster { id: string; name: string; unit: string; price: number; safety: number; minLot: number; leadDays: number; per: Partial<Record<Sku, number>> }
export const MATERIALS: MaterialMaster[] = [
  { id: "MAT-LECHE", name: "Leche cruda", unit: "L", price: 1.7, safety: 0, minLot: 0, leadDays: 0, per: { "PRD-001": 12.4, "PRD-002": 40, "PRD-003": 12.4 } },
  { id: "MAT-ENV-UHT", name: "Envase UHT 1 L", unit: "und", price: 0.4, safety: 14400, minLot: 12000, leadDays: 4, per: { "PRD-001": 12 } },
  { id: "MAT-LATA", name: "Cuerpo de lata 400 g", unit: "und", price: 0.45, safety: 86400, minLot: 48000, leadDays: 5, per: { "PRD-002": 48 } },
  { id: "MAT-TAPA", name: "Tapa de lata", unit: "und", price: 0.1, safety: 86400, minLot: 48000, leadDays: 5, per: { "PRD-002": 48 } },
  { id: "MAT-ENV-FRE", name: "Envase leche fresca 1 L", unit: "und", price: 0.3, safety: 7200, minLot: 8000, leadDays: 3, per: { "PRD-003": 12 } },
  { id: "MAT-EMB-UHT", name: "Embalaje UHT", unit: "und", price: 1.2, safety: 1200, minLot: 1000, leadDays: 3, per: { "PRD-001": 1 } },
  { id: "MAT-EMB-EVA", name: "Embalaje evaporada", unit: "und", price: 1.8, safety: 1800, minLot: 1000, leadDays: 3, per: { "PRD-002": 1 } },
  { id: "MAT-EMB-FRE", name: "Embalaje fresca", unit: "und", price: 1.0, safety: 600, minLot: 1000, leadDays: 3, per: { "PRD-003": 1 } },
  { id: "MAT-ETQ", name: "Identificación logística", unit: "und", price: 0.1, safety: 3600, minLot: 5000, leadDays: 2, per: { "PRD-001": 1, "PRD-002": 1, "PRD-003": 1 } },
];
export const ACOPIO = [
  { id: "ACO-01", name: "Norte Chico", cap: 18000, hour: 3 },
  { id: "ACO-02", name: "Huaral", cap: 16000, hour: 3 },
  { id: "ACO-03", name: "Valle de Lima", cap: 18000, hour: 4 },
  { id: "ACO-04", name: "Respaldo regional", cap: 12000, hour: 4 },
];
export const SUPPLIERS = [
  { id: "PRV-01", name: "Envases Andinos S.A. (sintético)", family: "Envases y tapas", primary: true, surcharge: 0, extraLead: 0 },
  { id: "PRV-02", name: "Pack Lima S.A.C. (sintético)", family: "Envases y tapas", primary: false, surcharge: 0.1, extraLead: 1 },
  { id: "PRV-03", name: "Cartones del Pacífico (sintético)", family: "Embalaje e identificación", primary: true, surcharge: 0, extraLead: 0 },
  { id: "PRV-04", name: "Corrugados Rímac (sintético)", family: "Embalaje e identificación", primary: false, surcharge: 0.1, extraLead: 1 },
];
export const EXTERNAL = [
  { id: "EXT-TEC-01", cover: "Reparación mecánica y eléctrica", mobH: 2, rate: "S/ 160/h" },
  { id: "EXT-TEC-02", cover: "Automatización y envasado", mobH: 3, rate: "S/ 220/h" },
  { id: "EXT-CAP-01", cover: "Procesamiento y envasado UHT", mobH: 8, rate: "S/ 60/caja", sku: "PRD-001" as Sku, perBox: 60, maxDay: 600 },
  { id: "EXT-CAP-02", cover: "Procesamiento de evaporada", mobH: 12, rate: "S/ 150/caja", sku: "PRD-002" as Sku, perBox: 150, maxDay: 900 },
  { id: "EXT-CAP-03", cover: "Pasteurización y envasado refrigerado", mobH: 6, rate: "S/ 45/caja", sku: "PRD-003" as Sku, perBox: 45, maxDay: 300 },
];

export const ZONES = [
  { id: "Z-REC", name: "Recepción PT", cap: 30 },
  { id: "Z-QMS-S", name: "Inspección secos", cap: 500 },
  { id: "Z-QMS-F", name: "Inspección refrigerada", cap: 20 },
  { id: "Z-SEC", name: "Liberados secos", cap: 400 },
  { id: "Z-FRI", name: "Liberados refrigerados", cap: 40 },
  { id: "Z-BLO", name: "Bloqueados / rechazados", cap: 80 },
  { id: "Z-STG", name: "Predespacho seco", cap: 30 },
  { id: "Z-STF", name: "Predespacho refrigerado", cap: 15 },
];
export const WMS_RATES = { pickDry: 120, pickCold: 90, pack: 160, loadPallets: 12, dockMin: 10, pickers: 4, packStations: 3 };

export interface VehicleMaster { id: string; plate: string; type: string; kg: number; m3: number; pallets: number; cold: boolean; mixed: boolean; perKm: number }
export const VEHICLES: VehicleMaster[] = [
  { id: "VEH-01", plate: "ABC-101", type: "Camión seco ligero", kg: 3000, m3: 14, pallets: 6, cold: false, mixed: false, perKm: 1.5 },
  { id: "VEH-02", plate: "ABC-202", type: "Camión seco pesado", kg: 8000, m3: 32, pallets: 14, cold: false, mixed: false, perKm: 2.5 },
  { id: "VEH-03", plate: "ABC-303", type: "Camión frigorífico ligero", kg: 3000, m3: 14, pallets: 6, cold: true, mixed: false, perKm: 2.0 },
  { id: "VEH-04", plate: "ABC-404", type: "Camión frigorífico pesado (compartimentado)", kg: 8000, m3: 32, pallets: 14, cold: true, mixed: true, perKm: 3.2 },
];
export const TANKERS = [
  { id: "CIS-01", liters: 20000 }, { id: "CIS-02", liters: 20000 }, { id: "CIS-03", liters: 20000 }, { id: "CIS-04", liters: 15000 },
];
export const DRIVERS = [
  { id: "CON-01", name: "Jorge Salas", shift: [6, 16] as [number, number] },
  { id: "CON-02", name: "Miguel Torres", shift: [6, 16] as [number, number] },
  { id: "CON-03", name: "Ana Paredes", shift: [7, 17] as [number, number] },
  { id: "CON-04", name: "Pedro Cárdenas", shift: [8, 18] as [number, number] },
];
export const TRANSPORT = { driverHour: 15, coldHour: 8, unloadBaseMin: 10, unloadPerPalletMin: 1, vehiclePrepMin: 15, marginMin: 15 };

// Synthetic georeferenced road network (x,y in an abstract 0-100 grid).
export const NODES: Record<string, { name: string; x: number; y: number }> = {
  PLANTA: { name: "Planta Huachipa", x: 82, y: 52 },
  J_PN: { name: "Puente Nuevo", x: 62, y: 50 },
  J_ZA: { name: "Zárate", x: 58, y: 34 },
  J_PA: { name: "Panamericana Norte", x: 38, y: 30 },
  J_JP: { name: "Javier Prado Este", x: 66, y: 68 },
  ATE: { name: "Ate (ALAMEDA)", x: 60, y: 74 },
  SJL: { name: "San Juan de Lurigancho (SANTA MARÍA)", x: 64, y: 22 },
  OLI: { name: "Los Olivos (NORTE CENTRO)", x: 22, y: 20 },
};
export interface EdgeMaster { id: string; a: string; b: string; km: number; min: number; name: string; toll: number }
export const EDGES: EdgeMaster[] = [
  { id: "T-01", a: "PLANTA", b: "J_PN", km: 7, min: 20, name: "Carretera Central", toll: 0 },
  { id: "T-02", a: "PLANTA", b: "J_JP", km: 9, min: 26, name: "Av. Las Torres", toll: 0 },
  { id: "T-03", a: "J_JP", b: "ATE", km: 6, min: 30, name: "Av. Nicolás Ayllón", toll: 0 },
  { id: "T-04", a: "J_PN", b: "ATE", km: 9, min: 38, name: "Vía Evitamiento Sur", toll: 0 },
  { id: "T-05", a: "J_PN", b: "J_ZA", km: 4, min: 14, name: "Av. Lurigancho", toll: 0 },
  { id: "T-06", a: "J_ZA", b: "SJL", km: 6, min: 30, name: "Av. Próceres", toll: 0 },
  { id: "T-07", a: "PLANTA", b: "SJL", km: 15, min: 55, name: "Av. Ramiro Prialé", toll: 6 },
  { id: "T-08", a: "J_ZA", b: "J_PA", km: 9, min: 20, name: "Vía de Evitamiento Norte", toll: 0 },
  { id: "T-09", a: "J_PA", b: "OLI", km: 6, min: 18, name: "Panamericana Norte", toll: 6 },
  { id: "T-10", a: "J_PN", b: "J_PA", km: 12, min: 30, name: "Av. Morales Duárez", toll: 0 },
  { id: "T-11", a: "SJL", b: "OLI", km: 13, min: 42, name: "Av. Tomás Valle", toll: 0 },
  { id: "T-12", a: "ATE", b: "J_ZA", km: 10, min: 36, name: "Av. Circunvalación", toll: 0 },
];
/** Synthetic traffic profile by hour of day. */
export function trafficFactor(hour: number): number {
  if (hour >= 7 && hour < 10) return 1.25;
  if (hour >= 17 && hour < 20) return 1.3;
  return 1.0;
}

export const BUDGET_CENTERS = [
  { id: "PRO", name: "Producción y materiales directos", amount: 4300000 },
  { id: "MAN", name: "Mantenimiento", amount: 150000 },
  { id: "CAL", name: "Calidad", amount: 100000 },
  { id: "ABA", name: "Abastecimiento y logística de entrada", amount: 100000 },
  { id: "ALM", name: "Almacenes", amount: 90000 },
  { id: "TRA", name: "Transporte y distribución", amount: 250000 },
  { id: "COM", name: "Comercial", amount: 60000 },
  { id: "ADM", name: "Administración", amount: 100000 },
  { id: "CON", name: "Contingencias", amount: 150000 },
];
export const FACULTIES = { purchase: 20000, outsourcing: 10000, corrective: 5000, invAdjBoxes: 2, invAdjCost: 300 };
export const LABOR = { hour: 15, extraHour: 25, maintHour: 35 };
export const CONVERSION_PER_BOX: Record<Sku, number> = { "PRD-001": 17.82, "PRD-002": 31.7, "PRD-003": 9.22 };
