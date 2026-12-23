"""Consulta a rota autenticada de sincronização. Decisões manuais ficam no app."""
import os
from pathlib import Path
import subprocess
import sys
import time
from uuid import UUID

import jwt


HOST = "moneylog.vcldev.com.br"


def sync():
    owner = str(UUID(os.environ["PLUGGY_SCHEDULED_FOR"]))
    credentials = Path(os.environ["CREDENTIALS_DIRECTORY"]) / "rest.env"
    secret = next(line.split("=", 1)[1] for line in credentials.read_text().splitlines()
                  if line.startswith("PGRST_JWT_SECRET="))
    if not secret:
        sys.exit("Chave de autenticação ausente.")
    now = int(time.time())
    # Mesma autenticação e RLS do titular, sem sessão persistente nem service_role.
    token = jwt.encode({
        "iss": f"https://{HOST}/auth/v1", "sub": owner, "role": "authenticated",
        "aud": "authenticated", "iat": now, "exp": now + 60,
    }, secret, algorithm="HS256")
    # TLS verificado pelo Nginx local, sem proxies, redirecionamentos ou token no argv.
    result = subprocess.run([
        "/usr/bin/curl", "-q", "--silent", "--noproxy", "*", "--max-time", "55",
        "--resolve", f"{HOST}:443:127.0.0.1", "--request", "POST",
        "--header", "X-Money-Log: 1", "--header", "Prefer: return=minimal",
        "--header", "@-", "--output", "/dev/null", "--write-out", "%{http_code}",
        f"https://{HOST}/api/open-finance/sync",
    ], input="Authorization: Bearer " + token + "\n", text=True, capture_output=True)
    if result.returncode:
        sys.exit("Não foi possível confirmar a consulta pelo HTTPS local.")
    if result.stdout == "204":
        print("Conta e cartão C6 consultados. Revise as sugestões em Contas.")
    elif result.stdout == "207":
        sys.exit("Conta atualizada, cartão C6 não confirmado. Confira o cartão em Contas e no Passport.")
    elif result.stdout == "429":
        print("O extrato já foi consultado no último minuto.")
    else:
        sys.exit(f"Consulta do C6 não confirmada (HTTP {result.stdout}). Confira Contas no app.")


if __name__ == "__main__":
    try:
        sync()
    except (KeyError, ValueError, OSError, StopIteration, jwt.PyJWTError):
        sys.exit("Confira o titular e a configuração local do agendamento.")
