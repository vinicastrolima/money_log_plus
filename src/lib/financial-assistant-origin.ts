import "server-only";

export function isAssistantOriginAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  const configured = process.env.MONEY_LOG_ORIGIN?.trim();

  // No proxy da VPS, request.url pode apontar para a porta interna do Next.
  // Valide a origem pública configurada sem consultar cabeçalhos encaminhados.
  if (configured) {
    if (!/^https?:\/\/[^\s/?#@\\]+\/?$/i.test(configured) || !URL.canParse(configured)) {
      return false;
    }
    return origin === null || origin === new URL(configured).origin;
  }
  return origin === null || origin === new URL(request.url).origin;
}
