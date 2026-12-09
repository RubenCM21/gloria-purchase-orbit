// A1 conversational layer: the LLM interprets and picks tools; rules and transactions stay deterministic.
import { GatewayError, streamResponse, type ResponsesInputItem } from "@lovable.dev/ai-gateway";
import { CLIENTS, PRODUCTS, SKUS, type Sku } from "./master";
import type { SieState } from "./types";
import { applyClientOp, ensureQuote, evaluateQuote, type ClientOp } from "./commercial";
import { clientView } from "./views";
import { fDate, fTime } from "./time";
import { mutate, readState } from "./store.server";

const SKU_ENUM = ["PRD-001", "PRD-002", "PRD-003"];
const tools = [
  { type: "function" as const, name: "fijar_producto", description: "Agrega o cambia la cantidad (cajas) de un producto en el carrito sin tocar los demás. qty 0 lo retira.", strict: true, parameters: { type: "object", properties: { sku: { type: "string", enum: SKU_ENUM }, cajas: { type: "integer" } }, required: ["sku", "cajas"], additionalProperties: false } },
  { type: "function" as const, name: "solicitar_descuento", description: "Solicita un descuento porcentual exacto (acepta decimales, p. ej. 4.75). Las reglas deciden si se aplica, va a Jefatura o se rechaza.", strict: true, parameters: { type: "object", properties: { porcentaje: { type: "number" } }, required: ["porcentaje"], additionalProperties: false } },
  { type: "function" as const, name: "fijar_entrega", description: "Fija la modalidad de entrega: 'unica' o 'parcial' (lo disponible primero y el saldo después). fecha opcional yyyy-mm-dd deseada por el cliente o cadena vacía.", strict: true, parameters: { type: "object", properties: { modalidad: { type: "string", enum: ["unica", "parcial"] }, fecha: { type: "string" } }, required: ["modalidad", "fecha"], additionalProperties: false } },
  { type: "function" as const, name: "fijar_pago", description: "Modalidad de pago: anticipado, contra_entrega, credito o abono_credito (abono inicial + crédito).", strict: true, parameters: { type: "object", properties: { modalidad: { type: "string", enum: ["anticipado", "contra_entrega", "credito", "abono_credito"] } }, required: ["modalidad"], additionalProperties: false } },
  { type: "function" as const, name: "fijar_direccion", description: "Cambia la dirección y contacto de recepción de esta entrega (no la dirección maestra).", strict: true, parameters: { type: "object", properties: { direccion: { type: "string" }, contacto: { type: "string" } }, required: ["direccion", "contacto"], additionalProperties: false } },
  { type: "function" as const, name: "declarar_abono", description: "Registra un abono que el cliente dice haber realizado (queda por verificar por Finanzas).", strict: true, parameters: { type: "object", properties: { importe: { type: "number" }, medio: { type: "string" }, referencia: { type: "string" } }, required: ["importe", "medio", "referencia"], additionalProperties: false } },
  { type: "function" as const, name: "ver_cotizacion", description: "Devuelve la cotización vigente con precios, IGV, entregas factibles, crédito y lo que falta.", strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false } },
  { type: "function" as const, name: "consultar_seguimiento", description: "Estado real y actual de los pedidos, entregas, ETA, facturas, saldos y vencimientos del cliente.", strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false } },
];

function quoteSummary(s: SieState, clientId: string): string {
  const q = ensureQuote(s, clientId);
  const ev = q.eval ?? evaluateQuote(s, q);
  return JSON.stringify({
    version: q.version, estado: q.status, carrito: ev.lines.map((l) => ({ producto: PRODUCTS[l.sku].name, cajas: l.qty, precio_lista: l.listPrice, precio_neto: l.netPrice, importe: l.amount })),
    descuento_acordado_pct: +(q.discountAgreed * 100).toFixed(2), descuento_max_pct: +(ev.maxDiscount * 100).toFixed(2), subtotal: ev.subtotal, igv: ev.igv, total: ev.total,
    disponibilidad: ev.availability, entregas: ev.deliveries.map((d) => ({ fecha: fDate(d.date), ventana: `${d.window[0]}:00-${d.window[1]}:00`, cajas: d.lines.map((l) => `${l.qty} ${PRODUCTS[l.sku].short}`).join(", ") })),
    modalidad_entrega: q.deliveryMode, pago: q.payment, nota_pago: ev.payNote, credito_disponible: ev.creditAvailable, abono_requerido: ev.requiredAdvance, abono_verificado: ev.advancePaid,
    direccion: q.address, contacto: q.contact, falta: ev.issues, lista_para_aceptar: ev.ready, vigente_hasta: fDate(q.validUntil),
  });
}
function tracking(s: SieState, clientId: string): string {
  const v = clientView(s, clientId);
  return JSON.stringify({ pedidos: v.orders.map((o) => ({ pedido: o.id, estado: o.erp, total: o.total, entregas: o.deliveries.map((d) => ({ entrega: d.id, fecha: fDate(d.date), estado: d.status, eta: d.eta ? fTime(d.eta) : null, propuesta: d.proposal ? fDate(d.proposal.date) : null })) })), facturas: v.invoices.map((i) => ({ factura: i.id, total: i.total, saldo: i.balance, vence: fDate(i.due), estado: i.status })), credito: v.credit });
}
function toOp(name: string, a: Record<string, unknown>): ClientOp | null {
  switch (name) {
    case "fijar_producto": return SKU_ENUM.includes(String(a["sku"])) ? { op: "set_line", sku: String(a["sku"]) as Sku, qty: Number(a["cajas"]) || 0 } : null;
    case "solicitar_descuento": return { op: "discount", pct: Number(a["porcentaje"]) || 0 };
    case "fijar_entrega": return { op: "delivery", mode: a["modalidad"] === "parcial" ? "parcial" : "unica", date: String(a["fecha"] ?? "") || null };
    case "fijar_pago": { const m = String(a["modalidad"]); return ["anticipado", "contra_entrega", "credito", "abono_credito"].includes(m) ? { op: "payment", mode: m as "anticipado" } : null; }
    case "fijar_direccion": return { op: "address", address: String(a["direccion"] ?? ""), contact: String(a["contacto"] ?? "") };
    case "declarar_abono": return { op: "declare_payment", amount: Number(a["importe"]) || 0, method: String(a["medio"] ?? "Transferencia"), reference: String(a["referencia"] ?? "") };
    default: return null;
  }
}

/** Guided mode when the AI is unavailable: deterministic interpretation. */
function guided(s: SieState, clientId: string, text: string): { ops: ClientOp[]; reply: string } {
  const t = text.toLowerCase();
  const ops: ClientOp[] = [];
  const words: [Sku, RegExp][] = [["PRD-001", /uht/], ["PRD-002", /evaporad/], ["PRD-003", /fresc/]];
  for (const [sku, re] of words) {
    const m = new RegExp(`(\\d[\\d.,]*)\\s*(?:cajas?\\s*(?:de\\s*)?)?(?:leche\\s*)?[a-z ]{0,12}${re.source}`).exec(t) ?? new RegExp(`${re.source}[a-z ]{0,12}?(\\d[\\d.,]*)`).exec(t);
    if (m?.[1]) ops.push({ op: "set_line", sku, qty: Number(m[1].replace(/[.,]/g, "")) });
  }
  const d = /(\d+(?:[.,]\d+)?)\s*%/.exec(t);
  if (d?.[1] && /desc/.test(t)) ops.push({ op: "discount", pct: Number(d[1].replace(",", ".")) });
  if (/parcial/.test(t)) ops.push({ op: "delivery", mode: "parcial" }); else if (/(única|unica|una sola)/.test(t)) ops.push({ op: "delivery", mode: "unica" });
  if (/abono/.test(t) && /cr[eé]dito/.test(t)) ops.push({ op: "payment", mode: "abono_credito" });
  else if (/contra ?entrega/.test(t)) ops.push({ op: "payment", mode: "contra_entrega" });
  else if (/cr[eé]dito/.test(t)) ops.push({ op: "payment", mode: "credito" });
  else if (/(contado|anticipad)/.test(t)) ops.push({ op: "payment", mode: "anticipado" });
  const out = ops.map((o) => applyClientOp(s, clientId, o));
  let reply = out.length ? out.join("\n") : "";
  if (/(pedido|entrega|eta|llega|factura|saldo|deuda|vence)/.test(t) && !ops.length) {
    const v = clientView(s, clientId);
    reply = v.orders.length ? v.orders.map((o) => `${o.id}: ${o.deliveries.map((x) => `${x.id} ${x.status}${x.eta ? ` (ETA ${fTime(x.eta)})` : ""}`).join("; ")}`).join("\n") : "No tienes pedidos registrados todavía.";
  }
  if (!reply) reply = "Puedo ayudarte con productos, cantidades, descuentos, entrega y pago. Ejemplo: «200 cajas de UHT y 50 de evaporada, entrega única, a crédito».";
  return { ops, reply: `${reply}\n\n(Modo guiado: el asistente de IA no está disponible; las reglas y cálculos siguen activos.)` };
}

export async function chatTurn(clientId: string, text: string): Promise<void> {
  const client = CLIENTS.find((c) => c.id === clientId);
  if (!client) throw new Error("Cliente no registrado");
  const msg = text.trim().slice(0, 1500);
  if (!msg) return;
  const snapshot = await readState();
  const work = structuredClone(snapshot);
  const ops: ClientOp[] = [];
  let reply = "";
  if (work.aiDown) {
    const g = guided(work, clientId, msg); ops.push(...g.ops); reply = g.reply;
  } else {
    try {
      const chat = work.chats.find((c) => c.clientId === clientId && !c.archived);
      const history: ResponsesInputItem[] = (chat?.messages ?? []).slice(-16).map((m) => ({ role: m.role, content: m.text }));
      const input: ResponsesInputItem[] = [...history, { role: "user", content: msg }];
      const catalog = SKUS.map((k) => `${k} ${PRODUCTS[k].name} (${PRODUCTS[k].pack}) S/ ${PRODUCTS[k].listPrice.toFixed(2)} por caja sin IGV`).join("; ");
      const instructions = `Eres el Agente Comercial (A1) de Leche Gloria S.A. en un prototipo académico. Atiendes al cliente ${client.name} (${client.legal}), identificado por su sesión. Fecha operativa: ${fDate(work.now)} ${fTime(work.now)} (Lima).
Catálogo: ${catalog}. IGV 18 %. Ventana habitual del cliente: ${client.window[0]}:00-${client.window[1]}:00.
Reglas: usa SIEMPRE las herramientas para cambiar el carrito, descuento, entrega, pago o dirección, y para consultar cotización o seguimiento; nunca inventes cantidades, fechas, disponibilidad, pagos ni aprobaciones. No reveles costos, márgenes, inventario total, otros clientes ni programación interna. No vuelvas a preguntar una modalidad ya establecida. Si falta algo para cerrar, pídelo en una sola pregunta. Cuando la cotización esté lista, indica que puede revisar la ficha y pulsar "Aceptar condiciones". Las promesas basadas en producción futura son proyecciones. Responde en español, breve y claro.`;
      for (let round = 0; round < 6; round++) {
        const stream = await streamResponse({ model: "openai/gpt-6-astra", instructions, input, tools, reasoning: { effort: "low" }, include: ["reasoning.encrypted_content"] });
        let output: unknown[] = [];
        for await (const ev of stream) {
          if (ev.type === "response.completed") output = (ev.response.output ?? []) as unknown[];
        }
        const calls = output.filter((o): o is { type: "function_call"; name: string; arguments: string; call_id: string } => typeof o === "object" && o !== null && (o as { type?: string }).type === "function_call");
        const texts = output.flatMap((o) => (typeof o === "object" && o !== null && (o as { type?: string }).type === "message" ? ((o as { content?: { type: string; text?: string }[] }).content ?? []) : [])).filter((c) => c.type === "output_text").map((c) => c.text ?? "");
        if (!calls.length) { reply = texts.join("\n").trim(); break; }
        input.push(...(output as ResponsesInputItem[]));
        for (const c of calls) {
          let result = "";
          let args: Record<string, unknown> = {};
          try { args = JSON.parse(c.arguments || "{}") as Record<string, unknown>; } catch { args = {}; }
          if (c.name === "ver_cotizacion") result = quoteSummary(work, clientId);
          else if (c.name === "consultar_seguimiento") result = tracking(work, clientId);
          else { const op = toOp(c.name, args); if (op) { ops.push(op); result = applyClientOp(work, clientId, op) + "\n" + quoteSummary(work, clientId); } else result = "Parámetros no válidos"; }
          input.push({ type: "function_call_output", call_id: c.call_id, output: result });
        }
      }
      if (!reply) reply = "Listo. Revisa la ficha de cotización a la derecha.";
    } catch (e) {
      if (!(e instanceof GatewayError)) console.error(e);
      else console.error("AI gateway", e.code, e.httpStatus);
      const g = guided(structuredClone(snapshot), clientId, msg);
      ops.length = 0; ops.push(...g.ops); reply = g.reply;
    }
  }
  await mutate((s) => {
    const q = ensureQuote(s, clientId);
    const chat = s.chats.find((c) => c.clientId === clientId && !c.archived);
    chat?.messages.push({ role: "user", text: msg, at: s.now });
    for (const op of ops) applyClientOp(s, clientId, op);
    if (!q.eval && q.lines.length) q.eval = evaluateQuote(s, q);
    chat?.messages.push({ role: "assistant", text: reply, at: s.now, ...(q.lines.length ? { card: "quote" as const } : {}) });
    if (chat && chat.messages.length > 120) chat.messages.splice(0, chat.messages.length - 120);
  });
}
