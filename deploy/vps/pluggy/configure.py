"""Completa a configuração privada da Pluggy sem imprimir os valores."""
from getpass import getpass, GetPassWarning
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile
from uuid import UUID
import warnings


ENV = Path("/etc/money-log-plus.env")
SCHEDULE = Path("/etc/money-log-plus/pluggy-schedule.env")
OWNER = "PLUGGY_OWNER_USER_ID"
LABELS = {
    "PLUGGY_CLIENT_ID": "Client ID",
    "PLUGGY_CLIENT_SECRET": "Client Secret",
    "PLUGGY_ITEM_ID": "itemId da conexão do C6",
}


def prompt(label, hidden=False):
    # Uma conexão SSH perdida pode deixar o terminal aberto e impedir outra ativação.
    def expired(*_):
        raise TimeoutError

    previous = signal.signal(signal.SIGALRM, expired)
    signal.alarm(600)
    try:
        read = getpass if hidden else input
        value = read(label).strip()
    except TimeoutError:
        sys.exit("Tempo de preenchimento esgotado. Execute novamente com --c6.")
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, previous)
    if not value:
        sys.exit(2)
    return value


def replace(path, content):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as tmp:
        try:
            tmp.write(content)
            tmp.flush()
            os.fsync(tmp.fileno())
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def lookup_owner(owner):
    if owner:
        value = str(UUID(owner))
        condition = "id = :'login'::uuid"
    else:
        value = prompt("E-mail de login do titular no Money Log Plus (Enter para adiar): ")
        condition = "lower(email) = lower(:'login')"
    query = f"""\\getenv login ML_LOGIN
select id from auth.users where {condition}
and deleted_at is null and is_anonymous is false and email_confirmed_at is not null
and (banned_until is null or banned_until < now());
"""
    result = subprocess.run([
        "/usr/sbin/runuser", "-u", "money-log-db", "--", "/usr/lib/postgresql/16/bin/psql",
        "-XqAtw", "-v", "ON_ERROR_STOP=1", "-h", "/run/money-log-db",
        "-p", "5487", "-U", "postgres", "-d", "money_log_plus",
    ], cwd="/", env={"ML_LOGIN": value, "PATH": "/usr/bin:/bin"}, input=query, text=True,
       capture_output=True, check=True, timeout=10)
    if len(result.stdout.splitlines()) != 1:
        sys.exit("Não foi possível confirmar um único titular ativo no Money Log Plus.")
    return str(UUID(result.stdout.strip()))


def configure():
    raw = ENV.read_text()
    configured = {}
    for line in raw.splitlines():
        name, _, value = line.partition("=")
        name = name.strip()
        if name in (OWNER, *LABELS):
            if name in configured:
                sys.exit(f"Variável duplicada em {ENV}: {name}")
            configured[name] = value.strip().strip("\"'")
    missing = [key for key in (OWNER, *LABELS) if not configured.get(key)]
    if missing:
        print("Faltam " + ", ".join(missing) + ".")
        print("Use o acesso à API do Pluggy Passport. Nunca informe a senha do banco.")
        if not (sys.stdin.isatty() and sys.stderr.isatty()):
            sys.exit("Use um terminal interativo com ssh -t para configurar o C6.")
        print("Você tem 10 minutos por campo. Os dados só serão salvos no final. Enter em branco adia o C6.")
    owner = lookup_owner(configured.get(OWNER))
    added = {OWNER: owner} if OWNER in missing else {}
    for key, label in LABELS.items():
        if key in missing:
            value = prompt(f"{label} (oculto, Enter para adiar): ", hidden=True)
            if not re.fullmatch(r"[A-Za-z0-9._~+/=-]{1,512}", value):
                sys.exit(f"Formato não reconhecido. Confira {key} em {ENV}.")
            added[key] = value
    if added:
        lines = [line for line in raw.splitlines() if line.partition("=")[0].strip() not in added]
        lines.extend(f"{key}={value}" for key, value in added.items())
        replace(ENV, "\n".join(lines) + "\n")
    replace(SCHEDULE, f"PLUGGY_SCHEDULED_FOR={owner}\nPLUGGY_CARD_SYNC=true\n")
    print("Titular confirmado e configuração da Pluggy preenchida.")


if __name__ == "__main__":
    warnings.simplefilter("error", GetPassWarning)
    try:
        configure()
    except (EOFError, KeyboardInterrupt, GetPassWarning):
        sys.exit("Preenchimento interrompido. Execute novamente com --c6.")
    except (ValueError, OSError, subprocess.SubprocessError):
        sys.exit("Confira o UUID do titular, o banco local e os arquivos de configuração.")
