import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CLIENTS } from "./sie/master";

const clientId = z.string().refine((v) => CLIENTS.some((c) => c.id === v), "Cliente no registrado");

export const getClientPortal = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ clientId }).parse(d))
  .handler(async ({ data }) => {
    const { readState } = await import("./sie/store.server");
    const { clientView } = await import("./sie/views");
    const s = await readState();
    return clientView(s, data.clientId);
  });

export const clientAction = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ clientId, op: z.record(z.string(), z.unknown()) }).parse(d))
  .handler(async ({ data }) => {
    const { mutate } = await import("./sie/store.server");
    const { applyClientOp } = await import("./sie/commercial");
    const allowed = ["set_line", "remove_line", "discount", "delivery", "payment", "address", "declare_payment", "accept", "accept_date", "reset_chat", "read_notices"];
    if (!allowed.includes(String(data.op["op"]))) throw new Error("Operación no permitida");
    const { result } = await mutate((s) => {
      const r = applyClientOp(s, data.clientId, data.op as never);
      if (data.op["op"] === "accept") {
        const chat = s.chats.find((c) => c.clientId === data.clientId && !c.archived);
        chat?.messages.push({ role: "assistant", text: r, at: s.now, card: "quote" });
      }
      return r;
    });
    return { message: result };
  });

export const sendChat = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ clientId, text: z.string().min(1).max(1500) }).parse(d))
  .handler(async ({ data }) => {
    const { chatTurn } = await import("./sie/chat.server");
    await chatTurn(data.clientId, data.text);
    return { ok: true };
  });

export const getInternal = createServerFn({ method: "GET" }).handler(async () => {
  const { readState } = await import("./sie/store.server");
  const { internalView } = await import("./sie/views");
  return internalView(await readState());
});

export const internalAction = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ op: z.record(z.string(), z.unknown()) }).parse(d))
  .handler(async ({ data }) => {
    const { mutate } = await import("./sie/store.server");
    const { applyInternalOp } = await import("./sie/actions");
    const { result } = await mutate((s, real) => applyInternalOp(s, data.op as never, real));
    return { message: result };
  });

export const snapshots = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ action: z.enum(["list", "save", "restore", "reset", "export"]), name: z.string().max(80).optional(), id: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data }) => {
    const st = await import("./sie/store.server");
    if (data.action === "save") { await st.saveSnapshot(data.name ?? ""); return { list: await st.listSnapshots(), message: "Punto guardado", export: null }; }
    if (data.action === "restore" && data.id) { const ok = await st.restoreSnapshot(data.id); return { list: await st.listSnapshots(), message: ok ? "Punto restaurado (reloj en pausa)" : "No encontrado", export: null }; }
    if (data.action === "reset") { await st.resetSystem(); return { list: await st.listSnapshots(), message: "Sistema reiniciado", export: null }; }
    if (data.action === "export") {
      const s = await st.readState();
      return { list: [], message: "ok", export: JSON.stringify({ exportado: new Date().toISOString(), fechaOperativa: s.now, pedidos: s.orders, entregas: s.deliveries, facturas: s.invoices, pagos: s.payments, incidencias: s.incidents, eventos: s.events }, null, 1) };
    }
    return { list: await st.listSnapshots(), message: "", export: null };
  });
