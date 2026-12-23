#!/usr/bin/env python3
"""JSON descriptografado em stdin. Encaminhe stdout diretamente ao psql -X."""
import base64
import json
import sys
from pathlib import Path


def unique_keys(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("chaves repetidas")
    return result


def validate(raw):
    doc = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_keys)
    tables = doc["data"]
    fields = {name: set() for name in tables}
    for column in doc["columns"]:
        name = column["table_schema"] + "." + column["table_name"]
        key = column["column_name"]
        if not isinstance(key, str) or not key or key in fields[name]:
            raise ValueError("coluna inválida")
        fields[name].add(key)
    for name, rows in tables.items():
        if not fields[name] or not isinstance(rows, list):
            raise ValueError("tabela inválida")
        if any(not isinstance(row, dict) or row.keys() != fields[name] for row in rows):
            raise ValueError("registro incompleto")
    if not {"id", "email", "encrypted_password"} <= fields["auth.users"]:
        raise ValueError("usuários incompletos")
    if not {"id", "user_id", "identity_data", "provider"} <= fields["auth.identities"]:
        raise ValueError("identidades incompletas")
    seq, = doc["sequences"]
    if (seq["schemaname"], seq["sequencename"], seq["increment_by"]) != (
        "public", "financial_assistant_requests_id_seq", 1
    ):
        raise ValueError("sequência desconhecida")
    if seq["last_value"] is not None and type(seq["last_value"]) is not int:
        raise ValueError("sequência inválida")


def main():
    if sys.stdout.isatty():
        sys.exit("A saída contém dados privados. Use um pipe para psql -X.")
    raw = sys.stdin.buffer.read()
    try:
        validate(raw)
    except (ValueError, KeyError, TypeError, RecursionError):
        sys.exit("Backup inválido ou incompleto. Nenhum SQL foi enviado.")
    # Os bytes originais conservam a precisão dos valores decimais. A linha em
    # base64 nunca contém uma quebra de linha nem comandos de barra do psql.
    sql = Path(__file__).with_suffix(".sql").read_bytes()
    prefix, suffix = sql.split(b"-- PAYLOAD")
    sys.stdout.buffer.write(prefix)
    sys.stdout.buffer.write(base64.b64encode(raw))
    sys.stdout.buffer.write(suffix)


if __name__ == "__main__":
    main()
