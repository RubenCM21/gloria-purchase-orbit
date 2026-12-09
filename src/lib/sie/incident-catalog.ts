// Centralized simulation catalog (spec 40, 48). Client-safe.
export type ResourceKind = "machine" | "lot" | "milk" | "vehicle" | "driver" | "crew" | "material" | "po" | "center" | "edge" | "budget" | "sku" | "none";
export interface IncidentType { type: string; area: string; label: string; resource: ResourceKind; severity?: boolean; duration?: number; magnitude?: { label: string; def: number }; cost?: boolean }
export const INCIDENT_TYPES: IncidentType[] = [
  { type: "falla_maquina", area: "Mantenimiento", label: "Falla de máquina", resource: "machine", severity: true, duration: 0 },
  { type: "anomalia_condicion", area: "Mantenimiento", label: "Anomalía de condición", resource: "machine", magnitude: { label: "Nuevo índice de condición (0-100)", def: 50 } },
  { type: "ausencia_trabajadores", area: "Recursos humanos", label: "Ausencia de trabajadores", resource: "crew", duration: 8, magnitude: { label: "Trabajadores ausentes", def: 2 } },
  { type: "reduccion_rendimiento", area: "Producción", label: "Producción inferior / menor rendimiento", resource: "sku", duration: 48, magnitude: { label: "Reducción del rendimiento (%)", def: 20 } },
  { type: "incremento_demanda", area: "Planeamiento", label: "Incremento inesperado de demanda", resource: "sku", duration: 72, magnitude: { label: "Incremento (%)", def: 30 } },
  { type: "falta_material", area: "Abastecimiento", label: "Falta de insumos", resource: "material", magnitude: { label: "Cantidad perdida (und)", def: 1200 } },
  { type: "leche_rechazada", area: "Calidad", label: "Rechazo de leche cruda", resource: "milk" },
  { type: "leche_retenida", area: "Calidad", label: "Retención de leche cruda", resource: "milk", duration: 4 },
  { type: "insumos_rechazados", area: "Calidad", label: "Rechazo de insumos recibidos", resource: "po" },
  { type: "insumos_retenidos", area: "Calidad", label: "Retención de insumos recibidos", resource: "po", duration: 4 },
  { type: "proveedor_retrasado", area: "Abastecimiento", label: "Retraso de proveedor", resource: "po", magnitude: { label: "Días de retraso", def: 2 } },
  { type: "acopio_insuficiente", area: "Abastecimiento", label: "Reducción del suministro de leche", resource: "center", duration: 24, magnitude: { label: "Litros entregados", def: 500 } },
  { type: "lote_retenido", area: "Calidad", label: "Retención de lote", resource: "lot", duration: 72 },
  { type: "lote_rechazado", area: "Calidad", label: "Rechazo de lote (parcial o completo)", resource: "lot", magnitude: { label: "Cajas rechazadas (0 = todo)", def: 0 } },
  { type: "diferencia_inventario", area: "Almacenes", label: "Diferencia de inventario", resource: "lot", magnitude: { label: "Diferencia (cajas, negativo = faltante)", def: -2 } },
  { type: "producto_danado", area: "Almacenes", label: "Productos dañados", resource: "lot", magnitude: { label: "Cajas dañadas", def: 10 } },
  { type: "falla_montacargas", area: "Almacenes", label: "Falla de montacargas / picking lento", resource: "none", duration: 6 },
  { type: "averia_vehiculo", area: "Transporte", label: "Avería de vehículo", resource: "vehicle", duration: 24 },
  { type: "ausencia_conductor", area: "Transporte", label: "Ausencia de conductor", resource: "driver", duration: 24 },
  { type: "incidencia_vial", area: "Tránsito", label: "Accidente, tráfico, marcha o cierre de vía", resource: "edge", severity: true, duration: 3 },
  { type: "desviacion_termica", area: "Cadena de frío", label: "Temperatura fuera de rango", resource: "vehicle", magnitude: { label: "Temperatura registrada (°C)", def: 11 } },
  { type: "sobrecosto", area: "Finanzas", label: "Sobrecosto", resource: "budget", magnitude: { label: "Importe (S/)", def: 3500 } },
  { type: "presupuesto_insuficiente", area: "Finanzas", label: "Presupuesto insuficiente", resource: "budget", magnitude: { label: "Reducción del presupuesto (S/)", def: 5000 } },
  { type: "falla_api_ia", area: "Tecnología", label: "Falla de la API de IA", resource: "none", duration: 2 },
];
export const ROAD_SEVERITY: Record<string, { factor: number; closed: boolean; label: string }> = {
  leve: { factor: 1.3, closed: false, label: "Congestión leve ×1.3" },
  moderada: { factor: 1.8, closed: false, label: "Congestión moderada ×1.8" },
  grave: { factor: 3.0, closed: false, label: "Congestión grave ×3.0" },
  critica: { factor: 1, closed: true, label: "Cierre total" },
};
