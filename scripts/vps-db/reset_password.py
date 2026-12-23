"""Redefine a senha de uma conta do Money Log Plus no Auth local da VPS."""
import argparse
import getpass
import http.client
import json
import sys
import time
import warnings
from pathlib import Path
from urllib.parse import urlencode
from uuid import UUID

import jwt


def auth_config():
    with Path("/etc/money-log-plus/auth.env").open() as env:
        config = dict(line.rstrip("\n").split("=", 1) for line in env
                      if line.startswith(("GOTRUE_API_", "GOTRUE_JWT_", "GOTRUE_SITE_URL=")))
    if (config["GOTRUE_API_HOST"] != "127.0.0.1" or config["GOTRUE_API_PORT"] != "9956"
            or config["GOTRUE_SITE_URL"] != "https://moneylog.vcldev.com.br"
            or not config["GOTRUE_JWT_SECRET"]):
        sys.exit("Configuração do Auth diferente da instalação esperada. Operação cancelada.")
    return config


def admin(config, path, payload=None):
    # Credencial de serviço efêmera, restrita ao processo. Sem proxy ou redirecionamento.
    now = int(time.time())
    token = jwt.encode({
        "iss": config["GOTRUE_JWT_ISSUER"], "aud": config["GOTRUE_JWT_AUD"],
        "role": "service_role", "iat": now, "exp": now + 30,
    }, config["GOTRUE_JWT_SECRET"], algorithm="HS256")
    conn = http.client.HTTPConnection("127.0.0.1", 9956, timeout=10)
    try:
        body = None if payload is None else json.dumps(payload).encode()
        conn.request("GET" if body is None else "PUT", "/admin/users" + path, body, {
            "Authorization": "Bearer " + token, "Content-Type": "application/json",
        })
        response = conn.getresponse()
        if response.status != 200:
            if payload is not None and response.status in (400, 422):
                sys.exit("O Auth recusou a senha. Escolha outra senha e tente novamente.")
            sys.exit(f"O Auth local respondeu HTTP {response.status}. Alteração não confirmada.")
        return json.load(response)
    finally:
        conn.close()


def find_user(config, email):
    query = urlencode({"filter": email, "page": 1, "per_page": 100})
    users = admin(config, "?" + query)["users"]
    matches = [user for user in users if (user.get("email") or "").lower() == email]
    if len(users) >= 100 or len(matches) != 1:
        sys.exit("Não encontrei uma única conta com esse e-mail. Nenhuma alteração feita.")
    return str(UUID(matches[0]["id"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("email", help="E-mail de login do Money Log Plus")
    email = parser.parse_args().email.strip().lower()
    if not sys.stdin.isatty() or not sys.stderr.isatty():
        sys.exit("Use um terminal interativo. No SSH, use a opção -t.")
    if email.count("@") != 1 or not email.isprintable() or " " in email:
        sys.exit("Informe o e-mail de login da conta.")
    config = auth_config()
    user_id = find_user(config, email)
    print(f"Money Log Plus • {email}\nA troca encerra as sessões dessa conta.")
    warnings.simplefilter("error", getpass.GetPassWarning)
    password = getpass.getpass("Nova senha: ")
    if not password or len(password.encode()) > 72:
        sys.exit("A senha precisa ter conteúdo e ocupar até 72 bytes.")
    if password != getpass.getpass("Confirme a nova senha: "):
        sys.exit("As senhas não coincidem. Nenhuma alteração feita.")

    # Verifique a identidade novamente após a pausa para digitação.
    path = "/" + user_id
    user = admin(config, path)
    if (user.get("id") != user_id or (user.get("email") or "").lower() != email
            or user.get("deleted_at") or user.get("is_anonymous")):
        sys.exit("Conta não confirmada. Nenhuma alteração feita.")
    updated = admin(config, path, {"password": password})
    if updated.get("id") != user_id or (updated.get("email") or "").lower() != email:
        sys.exit("Resposta inesperada. Verifique o login antes de repetir a operação.")
    print("Senha alterada. Entre novamente em https://moneylog.vcldev.com.br/login")


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError, getpass.GetPassWarning):
        sys.exit("\nOperação interrompida.")
    except PermissionError:
        sys.exit("Sem acesso à configuração do Auth. Execute com sudo.")
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError):
        sys.exit("Não foi possível confirmar a alteração. Verifique o Auth local e o login.")
