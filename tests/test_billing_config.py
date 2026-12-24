import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from ops.billing_config import prepare, template, unique_keys, validate


class BillingDraftTests(unittest.TestCase):
    def test_independent_files_and_no_overwrite(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            for country, currency in [("ET", "ETB"), ("SO", "USD")]:
                self.assertEqual(prepare("init", country, root)["currency"], currency)
                self.assertEqual(prepare("check", country, root), template(country))
                with self.assertRaises(FileExistsError):
                    prepare("init", country, root)
            with self.assertRaises(ValueError):
                validate(template("ET"), "SO")

    def test_reject_activation_and_unsafe_edits(self):
        for section, key, value in [
            ("ebirr", "enabled", True), ("annual_prepayment", "enabled", True),
            ("grouped_payments", "enabled", True), ("ebirr", "environment", "live"),
            ("ebirr", "credentials_env", "wrong"), ("ebirr", "password", "unexpected"),
            ("annual_prepayment", "discount_basis_points", True),
            ("annual_prepayment", "discount_basis_points", 10001),
            ("grouped_payments", "same_business", False),
            ("grouped_payments", "same_currency", False),
        ]:
            data = template("ET")
            data[section][key] = value
            with self.subTest(section=section, key=key), self.assertRaises(ValueError):
                validate(data, "ET")
        with self.assertRaises(ValueError):
            json.loads('{"enabled":true,"enabled":false}', object_pairs_hook=unique_keys)

    def test_draft_decisions(self):
        data = template("SO")
        data["annual_prepayment"].update(discount_basis_points=500, early_exit_policy="manual_review")
        data["grouped_payments"]["partial_allocations"] = "reject"
        data["ebirr"]["provider_review"] = "sandbox_requested"
        validate(data, "SO")
