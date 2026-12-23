"""Gere as chaves dentro do diretório privado da VPS na primeira preparação."""
import os
import secrets
import time
from pathlib import Path

import jwt

os.umask(0o077)
origin = "https://moneylog.vcldev.com.br"


def write(filename, values):
    with Path(filename).open("x") as output:
        for key, value in values.items():
            output.write(f"{key}={value}\n")


def url(role):
    return f"postgres://{role}:{secrets.token_hex(32)}@127.0.0.1:5487/money_log_plus?sslmode=disable"


secret = secrets.token_hex(48)
now = int(time.time())
anon = jwt.encode({"iss": origin + "/auth/v1", "role": "anon", "iat": now,
                   "exp": now + 5 * 365 * 86400}, secret, algorithm="HS256")
write("auth.env", {
    "GOTRUE_API_HOST": "127.0.0.1", "GOTRUE_API_PORT": 9956,
    "API_EXTERNAL_URL": origin + "/auth/v1",
    "GOTRUE_SITE_URL": origin, "GOTRUE_URI_ALLOW_LIST": origin + "/",
    "GOTRUE_DB_DRIVER": "postgres", "GOTRUE_DB_NAMESPACE": "auth",
    "GOTRUE_DB_DATABASE_URL": url("supabase_auth_admin"),
    "GOTRUE_DB_MAX_POOL_SIZE": 6, "GOTRUE_DB_MAX_IDLE_POOL_SIZE": 3,
    "GOTRUE_JWT_SECRET": secret, "GOTRUE_JWT_EXP": 3600,
    "GOTRUE_JWT_ISSUER": origin + "/auth/v1", "GOTRUE_JWT_AUD": "authenticated",
    "GOTRUE_JWT_DEFAULT_GROUP_NAME": "authenticated", "GOTRUE_JWT_ADMIN_ROLES": "service_role",
    "GOTRUE_EXTERNAL_EMAIL_ENABLED": "true", "GOTRUE_EXTERNAL_PHONE_ENABLED": "false",
    "GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED": "false",
    "GOTRUE_MAILER_AUTOCONFIRM": "true", "GOTRUE_DISABLE_SIGNUP": "false",
    "GOTRUE_LOG_LEVEL": "warn",
})
write("rest.env", {
    "PGRST_DB_URI": url("authenticator"), "PGRST_DB_SCHEMAS": "public",
    "PGRST_DB_ANON_ROLE": "anon", "PGRST_DB_EXTRA_SEARCH_PATH": "public",
    "PGRST_DB_POOL": 6, "PGRST_DB_MAX_ROWS": 1000, "PGRST_DB_PLAN_ENABLED": "false",
    "PGRST_SERVER_HOST": "127.0.0.1", "PGRST_SERVER_PORT": 3247,
    "PGRST_JWT_SECRET": secret, "PGRST_OPENAPI_MODE": "disabled", "PGRST_LOG_LEVEL": "warn",
})
write("build.env", {"NEXT_PUBLIC_SUPABASE_URL": origin, "NEXT_PUBLIC_SUPABASE_ANON_KEY": anon})
with Path("app.env").open("x") as dest:
    dest.write(Path("build.env").read_text())
    dest.write(f"MONEY_LOG_ORIGIN={origin}\n")
    for line in Path("../runtime.env").read_text().splitlines():
        if line.startswith(("OPENAI_", "PLUGGY_", "TZ=", "FINANCIAL_ASSISTANT_")):
            dest.write(line + "\n")
