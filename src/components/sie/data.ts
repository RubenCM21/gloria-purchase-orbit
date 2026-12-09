import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { clientAction, getClientPortal, getInternal, internalAction } from "@/lib/sie.functions";

export const internalQuery = queryOptions({ queryKey: ["sie", "internal"], queryFn: () => getInternal(), refetchInterval: 2500, staleTime: 1000 });
export const clientQuery = (clientId: string) => queryOptions({ queryKey: ["sie", "client", clientId], queryFn: () => getClientPortal({ data: { clientId } }), refetchInterval: 3000, staleTime: 1000 });

export function useInternalAct() {
  const fn = useServerFn(internalAction);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (op: Record<string, unknown>) => fn({ data: { op } }),
    onSuccess: (r) => { if (r.message && r.message !== "ok") toast(r.message); void qc.invalidateQueries({ queryKey: ["sie"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo completar"),
  });
}
export function useClientAct(clientId: string) {
  const fn = useServerFn(clientAction);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (op: Record<string, unknown>) => fn({ data: { clientId, op } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["sie"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo completar"),
  });
}
