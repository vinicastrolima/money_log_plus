import { isUuid } from "@/lib/api/http";

// Recria apenas os destinos locais reconhecidos ao voltar da autenticação.
export function notificationDestination(params: URLSearchParams) {
  for (const key of ["compra", "pix"]) {
    const id = params.get(key);
    if (id && isUuid(id)) return `/contas?${key}=${id}`;
  }
  return "/";
}
