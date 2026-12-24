"""Prepare offline platform billing drafts. No application or provider connection."""

import argparse
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1] / ".local" / "billing"
DEFAULTS = {"ET": "ETB", "SO": "USD"}


def template(country):
    prefix = f"HMS_{country}_BILLING_EBIRR"
    return {
        "version": 1,
        "country": country,
        "currency": DEFAULTS[country],
        "scope": "platform_invoices",
        "ebirr": {
            "enabled": False,
            "environment": "sandbox",
            "merchant_id_env": prefix + "_MERCHANT_ID",
            "credentials_env": prefix + "_CREDENTIALS",
            "provider_review": "pending",
        },
        "annual_prepayment": {
            "enabled": False,
            "months": 12,
            "pricing": "fixed_only",
            "discount_basis_points": 0,
            "auto_renew": False,
            "early_exit_policy": "pending",
        },
        "grouped_payments": {
            "enabled": False,
            "same_business": True,
            "same_payer": True,
            "same_issuer": True,
            "same_currency": True,
            "allocation": "explicit_per_invoice",
            "allow_disputed": False,
            "allow_excess": False,
            "partial_allocations": "pending",
        },
    }


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate configuration key")
        result[key] = value
    return result


def validate(data, country):
    choices = {
        "currency": ("ETB", "USD"),
        "ebirr.provider_review": ("pending", "sandbox_requested", "sandbox_available"),
        "annual_prepayment.early_exit_policy": ("pending", "manual_review", "unused_full_months"),
        "grouped_payments.partial_allocations": ("pending", "allow", "reject"),
    }

    def check(value, expected, path):
        if type(value) is not type(expected):
            raise ValueError(f"Wrong type at {path or 'root'}")
        if isinstance(expected, dict):
            if value.keys() != expected.keys():
                raise ValueError(f"Missing or unexpected fields at {path or 'root'}")
            for key, item in expected.items():
                check(value[key], item, f"{path}.{key}" if path else key)
        elif path == "annual_prepayment.discount_basis_points":
            if not 0 <= value <= 10000:
                raise ValueError("Discount must be 0 to 10000 basis points")
        elif value not in choices.get(path, (expected,)):
            raise ValueError(f"Unsupported setting at {path}")

    check(data, template(country), "")


def prepare(action, country, directory):
    path = directory / f"{country}.json"
    if action == "init":
        directory.mkdir(parents=True, exist_ok=True)
        with path.open("x", encoding="utf-8") as stream:
            json.dump(template(country), stream, indent=2)
            stream.write("\n")
    data = json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=unique_keys)
    validate(data, country)
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("init", "check"))
    parser.add_argument("country", choices=DEFAULTS)
    args = parser.parse_args()
    try:
        data = prepare(args.action, args.country, ROOT)
    except FileExistsError:
        parser.error("Draft already exists. Use check to validate it.")
    except FileNotFoundError:
        parser.error("No draft found. Use init first.")
    except (OSError, ValueError) as error:
        parser.error(str(error))
    print(f"{args.country} {data['currency']} draft valid. All three features are disabled.")
    for section, field in (("ebirr", "provider_review"), ("annual_prepayment", "early_exit_policy"),
                           ("grouped_payments", "partial_allocations")):
        print(f"{section} / {field} = {data[section][field]}")


if __name__ == "__main__":
    main()
