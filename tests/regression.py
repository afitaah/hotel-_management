"""Run API regression scenarios against a disposable HotelHub demo database."""

import argparse
import csv
import io
import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from decimal import Decimal
from functools import cached_property
from pathlib import Path
from time import perf_counter
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]


def find_row(rows, key, value):
    for row in rows:
        if row[key] == value:
            return row
    raise AssertionError(f"Expected a row with {key}={value!r}")


class Demo:
    def __init__(self, url, password):
        self.api_url = url.rstrip("/") + "/api/"
        self.password = password
        self.tag = uuid4().hex[:10]
        self.fixture_password = f"Regression!{self.tag}"

    def call(self, path, token=None, scope=None, payload=None, *, expected=200, management=None, language=None):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = "Bearer " + token
        if scope:
            headers["X-Tenant"], headers["X-Hotel"] = scope
        if management:
            headers["X-Management-Session"] = management
        if language:
            headers["Accept-Language"] = language
        data = None if payload is None else json.dumps(payload).encode()
        request = Request(self.api_url + path, data=data, headers=headers)
        label = f"{request.get_method()} /api/{path}"
        try:
            response = urlopen(request, timeout=30)
        except HTTPError as error:
            response = error
        except (URLError, TimeoutError) as error:
            raise AssertionError(f"{label} failed: {error}") from error

        with response:
            status = response.code
            try:
                result = json.load(response)
            except ValueError as error:
                raise AssertionError(f"{label} returned HTTP {status} without JSON") from error
        allowed = expected if isinstance(expected, tuple) else (expected,)
        if status not in allowed:
            message = result.get("error") if isinstance(result, dict) else None
            detail = f": {message}" if message else ""
            raise AssertionError(f"{label}: expected HTTP {expected}, got {status}{detail}")
        return result

    def login(self, email, password):
        result = self.call("login", payload={"email": email, "password": password})
        return result["token"]

    @cached_property
    def owner(self):
        return self.login("owner@demo.local", self.password)

    @cached_property
    def desk(self):
        return self.login("desk@demo.local", self.password)

    @cached_property
    def platform(self):
        return self.login("platform@demo.local", self.password)

    @cached_property
    def hotels(self):
        tenants = self.call("workspaces", self.owner)["tenants"]
        royal = find_row(tenants, "name", "Royal Hotel Group")
        return {hotel["code"]: (royal["id"], hotel["id"]) for hotel in royal["hotels"]}

    @property
    def jigjiga(self):
        return self.hotels["JIG"]

    @cached_property
    def monitoring_workspace(self):
        email = f"owner-{self.tag}@demo.local"
        name = f"Regression {self.tag}"
        self.call(
            "platform/tenants",
            self.platform,
            payload={
                "tenant_name": name,
                "code": f"SMOKE_{self.tag.upper()}",
                "hotel_name": "Test hotel",
                "name": "Test owner",
                "email": email,
                "password": self.fixture_password,
            },
        )
        token = self.login(email, self.fixture_password)
        tenant = find_row(self.call("workspaces", token)["tenants"], "name", name)
        return token, (tenant["id"], tenant["hotels"][0]["id"])

    def settings(self):
        return self.call("hms/settings", self.owner, self.jigjiga)

    def member(self, slug, name):
        email = f"{slug}-{self.tag}@demo.local"
        self.call(
            "hms/member",
            self.owner,
            self.jigjiga,
            {"name": name, "email": email, "password": self.fixture_password},
        )
        return find_row(self.settings()["members"], "email", email)["id"], email

    def role(self, title, *permissions):
        role = self.call(
            "hms/role",
            self.owner,
            self.jigjiga,
            {"title": f"{title} {self.tag}", "permissions": permissions},
        )
        return role["id"]

    def assign(self, user_id, role_id, hotel_id=""):
        return self.manage_access("assignment", {"user_id": user_id, "role_id": role_id, "hotel_id": hotel_id})

    @cached_property
    def access_manager(self):
        tenant, hotel = self.jigjiga
        return self.call("platform/enter-workspace", self.platform, payload={
            "tenant_id": tenant, "hotel_id": hotel, "reason": "Regression: manage user access",
        })["management_token"]

    def manage_access(self, op, payload, *, expected=200):
        return self.call(f"hms/{op}", self.platform, self.jigjiga, payload,
                         expected=expected, management=self.access_manager)

    def permit(self, delegate, recipient, permission, hotel, action="grant"):
        return self.manage_access("user-delegation", {
            "delegate_user_id": delegate, "recipient_user_id": recipient,
            "permission_code": permission, "hotel_id": hotel, "action": action,
            "reason": "Regression: delegate scoped access",
        })

    def sql(self, statement):
        """Run SQL against the disposable demo database (legacy fixture setup)."""
        result = subprocess.run(
            ["docker", "compose", "exec", "-T", "db", "psql", "-U", "hms_owner", "-d", "hms", "-v", "ON_ERROR_STOP=1", "-c", statement],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        if result.returncode != 0:
            raise AssertionError(f"sql failed: {result.stderr or result.stdout}")


def check_monitoring_owner(demo):
    call = demo.call
    call("hms/rooms", expected=401)
    call("hms/settings", demo.desk, demo.jigjiga, expected=403)
    call("hms/rooms", demo.desk, demo.hotels["ADD"], expected=403)
    call("hms/dashboard", demo.platform, demo.jigjiga, expected=403)
    token, scope = demo.monitoring_workspace
    call("hms/rooms", token, demo.jigjiga, expected=403)
    call("hms/rooms", demo.owner, scope, expected=403)
    assert call("hms/rooms", token, scope) == []
    permissions = call("hms/context", token, scope)["permissions"]
    monitoring = {
        "dashboard.view", "rooms.view", "room_types.view", "rates.view",
        "reservations.view", "folios.view", "housekeeping.view", "audit.view",
    }
    writes = {
        "rooms.create", "room_types.create", "guests.create", "payments.collect",
        "payments.refund", "night_audit.close", "admin.manage", "hotels.create", "roles.create",
        "rates.create", "rates.update", "rates.import",
    }
    actual = {code for code, enabled in permissions.items() if enabled}
    assert monitoring <= actual, monitoring - actual
    assert writes.isdisjoint(actual), writes & actual
    call("hms/dashboard", token, scope)
    call("hms/room-types", token, scope, {"name": "Blocked type", "rate": "10", "capacity": 1}, expected=403)
    call("hms/rooms", token, scope, {"number": "999", "type_id": str(uuid4()), "floor": "9"}, expected=403)
    call("hms/guests", token, scope, {"name": "Blocked guest"}, expected=403)
    call("hms/settings", token, scope, expected=403)
    call("hms/night-audit", token, scope, {"date": "2000-01-01"}, expected=403)
    call("hms/refund-credit", token, scope, {"id": str(uuid4()), "description": "Blocked refund"}, expected=403)


def check_hotel_scope(demo):
    call = demo.call
    scope = demo.jigjiga
    addis = demo.hotels["ADD"]
    property_admin, email = demo.member("property", "Property admin")
    local_settings = demo.role("Hotel settings", "hotels.view", "hotels.update", "dashboard.view")
    demo.assign(property_admin, local_settings, scope[1])
    token = demo.login(email, demo.fixture_password)
    hotels = call("hms/settings", token, scope)["hotels"]
    assert [hotel["id"] for hotel in hotels] == [scope[1]]
    current_tax = str(hotels[0]["tax_rate"])
    call("hms/hotel", token, scope, {"id": addis[1], "tax_rate": "11"}, expected=403)
    call("hms/hotel", token, scope, {"id": scope[1], "tax_rate": current_tax})

    guest = call("hms/guests", demo.owner, addis, {
        "name": f"Addis guest {demo.tag}",
        "phone": "09" + str(int(demo.tag, 16)).zfill(8)[-8:],
        "id_number": f"ID-ADD-{demo.tag}",
    })
    date_info = call("hms/context", demo.desk, scope)["info"]["business_date"]
    arriving = (date.fromisoformat(date_info) + timedelta(days=8)).isoformat()
    departing = (date.fromisoformat(arriving) + timedelta(days=1)).isoformat()
    room = find_row(call("hms/rooms", demo.desk, scope), "number", "101")["id"]
    call("hms/reservations", demo.desk, scope, {
        "room_id": room, "guest_id": guest["id"], "arrival": arriving, "departure": departing,
    }, expected=400)
    assert all(row["id"] != guest["id"] for row in call("hms/guests", demo.desk, scope))
    guest_operator, email = demo.member("guestop", "Guest operator")
    demo.assign(guest_operator, demo.role("Jigjiga guests", "guests.view", "guests.create", "dashboard.view"), scope[1])
    token = demo.login(email, demo.fixture_password)
    assert all(row["id"] != guest["id"] for row in call("hms/guests", token, scope))
    # Business-wide guest read plus hotel-only write must not edit sibling-hotel guests.
    wide_reader, wide_email = demo.member("guestwide", "Guest wide reader")
    demo.assign(wide_reader, demo.role("Wide guest view", "guests.view", "dashboard.view"))
    demo.assign(wide_reader, demo.role("Jig guest write", "guests.create", "guests.view", "dashboard.view"), scope[1])
    wide_token = demo.login(wide_email, demo.fixture_password)
    assert any(row["id"] == guest["id"] for row in call("hms/guests", wide_token, scope))
    call("hms/guests", wide_token, scope, {"id": guest["id"], "name": "Should fail"}, expected=403)

    # Legacy guests (NULL hotel_id) need business-wide guests.create; hotel-scoped admin.manage is not enough.
    legacy = call("hms/guests", demo.owner, scope, {
        "name": f"Legacy guest {demo.tag}",
        "phone": "08" + str(int(demo.tag, 16)).zfill(8)[-8:],
        "id_number": f"ID-LEG-{demo.tag}",
    })
    demo.sql(f"UPDATE guests SET hotel_id=NULL WHERE tenant_id='{scope[0]}'::uuid AND id='{legacy['id']}'::uuid")
    hotel_admin, hotel_admin_email = demo.member("legadmin", "Legacy hotel admin")
    demo.assign(hotel_admin, demo.role("Hotel admin manage", "admin.manage", "guests.view", "dashboard.view"), scope[1])
    hotel_admin_token = demo.login(hotel_admin_email, demo.fixture_password)
    call("hms/guests", hotel_admin_token, scope, {"id": legacy["id"], "name": "Blocked legacy"}, expected=403)
    wide_writer, wide_writer_email = demo.member("legwrite", "Legacy wide writer")
    demo.assign(wide_writer, demo.role("Wide guest write", "guests.create", "guests.view", "dashboard.view"))
    wide_writer_token = demo.login(wide_writer_email, demo.fixture_password)
    saved = call("hms/guests", wide_writer_token, scope, {"id": legacy["id"], "name": f"Legacy guest fixed {demo.tag}"})
    assert saved["name"] == f"Legacy guest fixed {demo.tag}"

    call("hms/member", demo.owner, scope, {"id": guest_operator, "name": "Guest operator local"})
    assert find_row(demo.settings()["members"], "id", guest_operator)["name"] == "Guest operator local"

    mixed, email = demo.member("mixed", "Mixed scope admin")
    demo.assign(mixed, demo.role("Business dashboard", "dashboard.view"))
    demo.assign(mixed, local_settings, scope[1])
    token = demo.login(email, demo.fixture_password)
    assert call("hms/context", token, scope)["permissions"].get("hotels.update")
    assert not call("hms/context", token, addis)["permissions"].get("hotels.update")
    call("hms/hotel", token, scope, {"id": addis[1], "tax_rate": "12"}, expected=403)
    call("hms/hotel", token, scope, {"id": scope[1], "tax_rate": current_tax})
    return property_admin, mixed


def check_role_delegation(demo, target_user, sibling_member):
    call = demo.call
    scope = demo.jigjiga
    jigjiga, addis = scope[1], demo.hotels["ADD"][1]
    reads = ("rooms.view", "dashboard.view")
    narrow = demo.role("Room viewer", *reads)
    elevated = demo.role("Room creator", "rooms.create", *reads)

    # Hotel Owners assign and revoke without a platform-issued delegation rule.
    owner_member, _ = demo.member("ownerassignee", "Owner assignee")
    owner_assignment = call("hms/assignment", demo.owner, scope, {
        "user_id": owner_member, "role_id": narrow, "hotel_id": jigjiga,
    })
    call("hms/assignment", demo.owner, scope, {
        "user_id": find_row(demo.settings()["members"], "email", "owner@demo.local")["id"],
        "role_id": narrow, "hotel_id": jigjiga,
    }, expected=403)
    call("hms/revoke", demo.owner, scope, {"id": owner_assignment["id"]})

    assigner, email = demo.member("assigner", "Hotel role assigner")
    demo.assign(assigner, demo.role(
        "Hotel role assignment", "roles.assign", "members.view", "members.deactivate", *reads,
    ), jigjiga)
    assigner_token = demo.login(email, demo.fixture_password)
    member = find_row(call("hms/settings", assigner_token, scope)["members"], "id", target_user)
    assert member["active"] and not member["can_change_status"]
    call("hms/member", assigner_token, scope, {"id": target_user, "active": False}, expected=403)
    assignment = {"user_id": target_user, "role_id": elevated, "hotel_id": jigjiga}
    call("hms/assignment", assigner_token, scope, assignment, expected=400)
    assignment["role_id"] = narrow
    call("hms/assignment", assigner_token, scope, assignment, expected=403)
    demo.permit(assigner, target_user, reads[0], jigjiga)
    call("hms/assignment", assigner_token, scope, assignment, expected=403)
    demo.permit(assigner, target_user, reads[1], jigjiga)
    call("hms/assignment", assigner_token, scope, assignment)
    call("hms/assignment", assigner_token, scope, {**assignment, "user_id": sibling_member}, expected=403)
    call("hms/assignment", assigner_token, scope, {**assignment, "user_id": assigner}, expected=403)
    call("hms/assignment", assigner_token, scope, {**assignment, "hotel_id": ""}, expected=400)

    legacy, email = demo.member("legacyadmin", "Legacy admin")
    demo.assign(legacy, demo.role("Legacy admin", "admin.manage", "roles.assign", *reads))
    legacy_token = demo.login(email, demo.fixture_password)
    assert call("hms/context", legacy_token, scope)["permissions"].get("admin.manage")
    call("hms/assignment", legacy_token, scope, {**assignment, "role_id": elevated}, expected=400)

    editor, email = demo.member("editor", "Role editor")
    demo.assign(editor, demo.role("Business role assignment", "roles.assign", *reads))
    demo.assign(editor, demo.role("Jigjiga role editing", "roles.update", *reads), jigjiga)
    demo.assign(editor, elevated, jigjiga)
    editor_token = demo.login(email, demo.fixture_password)
    assignment["role_id"] = elevated
    call("hms/assignment", editor_token, scope, {**assignment, "hotel_id": addis}, expected=400)
    for code in (*reads, "rooms.create"):
        demo.permit(editor, target_user, code, jigjiga)
    call("hms/assignment", editor_token, scope, assignment)

    local_role = demo.role("Local role edit", *reads)
    sibling_role = demo.role("Sibling role edit", *reads)
    demo.assign(target_user, local_role, jigjiga)
    demo.assign(sibling_member, local_role, jigjiga)
    demo.assign(sibling_member, sibling_role, addis)
    edit = {"id": local_role, "title": f"Edited local role {demo.tag}", "permissions": reads}
    call("hms/role", editor_token, scope, {**edit, "id": sibling_role}, expected=400)
    call("hms/role", editor_token, scope, edit)
    elevated_edit = {**edit, "permissions": (*reads, "rooms.create")}
    call("hms/role", editor_token, scope, elevated_edit, expected=403)
    demo.permit(editor, sibling_member, "rooms.create", jigjiga)
    call("hms/role", editor_token, scope, elevated_edit)
    call("hms/role", editor_token, scope, edit, expected=403)
    for member in (target_user, sibling_member):
        demo.permit(editor, member, "rooms.create", jigjiga, "revoke")
    call("hms/role", editor_token, scope, edit)

    revoker, email = demo.member("revoker", "Hotel role revoker")
    demo.assign(revoker, demo.role("Jigjiga role revocation", "roles.revoke", "roles.assign", *reads), jigjiga)
    revoker_token = demo.login(email, demo.fixture_password)
    sibling_assignment = find_row(demo.settings()["assignments"], "role_id", sibling_role)
    call("hms/revoke", revoker_token, scope, {"id": sibling_assignment["id"]}, expected=403)
    local_assignment = find_row(demo.settings()["assignments"], "role_id", narrow)
    revoke = {"id": local_assignment["id"]}
    call("hms/revoke", revoker_token, scope, revoke, expected=403)
    for code in reads:
        demo.permit(revoker, target_user, code, jigjiga, "revoke")
    call("hms/revoke", revoker_token, scope, revoke)
    return assigner_token


def check_grant_reset(demo, member, member_token, delegate, delegate_token):
    call = demo.call
    scope = demo.jigjiga
    addis = demo.hotels["ADD"]
    detail_path = f"hms/user-access?user_id={member}"

    def grant(code, hotel):
        return demo.manage_access("user-grant", {
            "user_id": member, "hotel_id": hotel, "permission_code": code,
            "reason": "Regression: prepare scoped reset",
        })

    first = grant("rates.update", scope[1])
    payload = {
        "user_id": member, "hotel_id": scope[1], "reason": "Regression: reset hotel grants",
        "expected_versions": {first["id"]: first["version"]},
    }
    second = grant("rates.view", scope[1])
    other_hotel = grant("rates.update", addis[1])
    demo.manage_access("user-grant-reset", payload, expected=409)
    payload["expected_versions"][second["id"]] = second["version"]
    call("hms/user-grant-reset", delegate_token, scope, payload, expected=403)
    retained = call(detail_path, demo.owner, scope)["grants"]
    assert set(payload["expected_versions"]) <= {row["id"] for row in retained}

    demo.permit(delegate, member, "rates.view", scope[1], "revoke")
    with ThreadPoolExecutor(max_workers=2) as executor:
        attempts = [executor.submit(
            call, "hms/user-grant-reset", delegate_token, scope, payload, expected=(200, 409),
        ) for _ in range(2)]
        outcomes = [attempt.result() for attempt in attempts]
    assert [row["revoked_count"] for row in outcomes if row.get("ok")] == [2]

    remaining = call(detail_path, demo.owner, scope)
    assert all(grant["hotel_id"] is None for grant in remaining["grants"])
    assert "dashboard.view" in remaining["effective_codes"]
    assert "rates.update" not in remaining["effective_codes"]
    assert "rates.view" in remaining["effective_codes"]
    event = find_row(call("hms/audit", demo.owner, scope), "action", "user-grant-reset")
    assert event["actor"] == "Grant delegate" and event["hotel_id"] == scope[1]
    assert event["detail"]["after"]["user_id"] == member
    assert event["detail"]["after"]["reason"] == payload["reason"]
    assert {row["id"]: row["version"] for row in event["detail"]["before"]["active_grants"]} == payload["expected_versions"]
    assert {row["id"]: row["version"] for row in event["detail"]["after"]["revoked_grants"]} == {
        grant_id: version + 1 for grant_id, version in payload["expected_versions"].items()
    }

    business_payload = {
        **payload, "hotel_id": "ALL", "reason": "Regression: reset business-wide grants",
        "expected_versions": {row["id"]: row["version"] for row in remaining["grants"]},
    }
    call("hms/rates", member_token, scope)
    demo.manage_access("user-grant-reset", business_payload)
    call("hms/rates", member_token, scope, expected=403)
    other_detail = call(f"{detail_path}&hotel_id={addis[1]}", demo.owner, scope)
    assert [row["id"] for row in other_detail["grants"]] == [other_hotel["id"]]
    assert call("hms/context", member_token, addis)["permissions"].get("rates.update")
    audit = find_row(call("hms/audit", demo.owner, scope), "action", "mgmt:user-grant-reset")
    assert audit["hotel_id"] is None and audit["detail"]["after"]["reason"] == business_payload["reason"]


def check_user_grants(demo, assigner_token, sibling_member):
    call = demo.call
    scope = demo.jigjiga
    roles = demo.settings()["roles"]
    owner_role = find_row(roles, "code", "HOTEL_OWNER")["id"]
    second_owner, email = demo.member("owner2", "Second Owner")
    call("hms/assignment", demo.owner, scope, {"user_id": second_owner, "role_id": owner_role}, expected=403)
    second_assignment = demo.assign(second_owner, owner_role)
    token = demo.login(email, demo.fixture_password)
    assert call("hms/context", token, scope)["permissions"].get("dashboard.view")
    assert "dashboard.view" in call(f"hms/user-access?user_id={second_owner}", demo.owner, scope)["effective_codes"]
    scoped_detail = call(f"hms/user-access?user_id={sibling_member}", assigner_token, scope)
    assert all(a["hotel_id"] in (None, scope[1]) for a in scoped_detail["assignments"])
    addis = demo.hotels["ADD"]
    call(f"hms/user-access?user_id={sibling_member}&hotel_id={addis[1]}", assigner_token, scope, expected=403)

    finance = demo.role("Finance Director", "folios.view", "payments.collect", "dashboard.view")
    supervisor = demo.role("Supervisor", "rooms.view", "reservations.view", "dashboard.view")
    manager, email = demo.member("manager", "Multi-role manager")
    demo.assign(manager, finance, scope[1])
    demo.assign(manager, supervisor, scope[1])
    permissions = call("hms/context", demo.login(email, demo.fixture_password), scope)["permissions"]
    assert permissions.get("folios.view") and permissions.get("rooms.view")
    demo.manage_access("user-grant", {
        "user_id": manager, "hotel_id": "ALL", "permission_code": "rates.view",
        "reason": "Regression: preview workspace eligibility",
    })
    preview = call(f"hms/user-access?user_id={manager}&hotel_id={addis[1]}", demo.owner, scope)
    assert find_row(preview["grants"], "permission_code", "rates.view")
    assert preview["workspace_block"] and not preview["effective_codes"]
    assert all(row["status"] == "denied" for row in preview["preview_menus"])
    assert all(not row["allowed"] for row in preview["preview_ops"])
    assert "rates.view" in call(f"hms/user-access?user_id={manager}", demo.owner, scope)["effective_codes"]

    viewer, email = demo.member("viewer", "Rates viewer")
    demo.assign(viewer, demo.role("Viewer", "dashboard.view"))
    viewer_token = demo.login(email, demo.fixture_password)
    assert not call("hms/context", viewer_token, scope)["permissions"].get("rates.update")

    management = demo.access_manager
    delegate, email = demo.member("grantdelegate", "Grant delegate")
    demo.assign(delegate, demo.role("Grant delegate assignment", "roles.assign", "roles.revoke", "dashboard.view"))
    demo.assign(delegate, demo.role("Local tariffs", "rates.update", "rates.view"), scope[1])
    delegate_token = demo.login(email, demo.fixture_password)
    grant = {
        "user_id": viewer, "hotel_id": scope[1], "permission_code": "rates.update",
        "reason": "Regression: scoped tariffs",
    }
    owner_grant = call("hms/user-grant", demo.owner, scope, grant)
    call("hms/user-grant-revoke", demo.owner, scope, {
        "id": owner_grant["id"], "reason": "Regression: clear owner grant",
        "expected_version": owner_grant["version"],
    })
    call("hms/user-grant", delegate_token, scope, grant, expected=403)
    rule = {
        "delegate_user_id": delegate, "recipient_user_id": viewer, "permission_code": "rates.update",
        "hotel_id": scope[1], "action": "grant", "reason": "Regression: allow scoped tariff grants",
    }
    call("hms/user-delegation", demo.owner, scope, rule, expected=403)
    delegation = call("hms/user-delegation", demo.platform, scope, rule, management=management)
    allowed = call(f"hms/user-access?user_id={viewer}", delegate_token, scope)["allowed_delegations"]
    assert find_row(allowed, "id", delegation["id"])["action"] == "grant"
    call("hms/user-grant", delegate_token, scope, {**grant, "hotel_id": "ALL"}, expected=403)
    call("hms/user-grant", delegate_token, scope, {**grant, "user_id": delegate}, expected=403)
    call("hms/user-grant", delegate_token, scope, grant)

    all_hotels = {**grant, "hotel_id": "ALL", "permission_code": "rates.view"}
    call("hms/user-grant", demo.platform, scope, all_hotels, management=management)
    call("hms/user-grant", demo.platform, scope, all_hotels, management=management, expected=409)
    assert call("hms/context", viewer_token, scope)["permissions"].get("rates.update")
    addis_context = call("hms/context", viewer_token, addis)
    assert not addis_context["permissions"].get("rates.update")
    assert addis_context["permissions"].get("rates.view")
    grants = call(f"hms/user-access?user_id={viewer}", demo.owner, scope)["grants"]
    granted = find_row(grants, "permission_code", "rates.update")
    revoke = {
        "id": granted["id"], "reason": "Regression: revoke tariffs", "expected_version": granted["version"],
    }
    call("hms/user-grant-revoke", delegate_token, scope, revoke, expected=403)
    call("hms/user-delegation", demo.platform, scope, {**rule, "action": "revoke"}, management=management)
    call("hms/user-grant-revoke", delegate_token, scope, {**revoke, "expected_version": ""}, expected=400)
    call("hms/user-grant-revoke", delegate_token, scope, {**revoke, "expected_version": "bad"}, expected=400)
    call("hms/user-grant-revoke", delegate_token, scope, {**revoke, "expected_version": granted["version"] + 1}, expected=409)
    with ThreadPoolExecutor(max_workers=2) as executor:
        attempts = [executor.submit(
            call, "hms/user-grant-revoke", delegate_token, scope, revoke, expected=(200, 409),
        ) for _ in range(2)]
        assert sum(attempt.result().get("ok", False) for attempt in attempts) == 1
    call("hms/user-grant-revoke", delegate_token, scope, revoke, expected=409)
    assert not call("hms/context", viewer_token, scope)["permissions"].get("rates.update")
    assert call("hms/context", viewer_token, scope)["permissions"].get("rates.view")
    audit = find_row(call("hms/audit", demo.owner, scope), "action", "user-grant-revoke")
    assert audit["actor"] == "Grant delegate"
    assert audit["detail"]["after"]["reason"] == revoke["reason"]
    assert audit["detail"]["after"]["user_id"] == viewer
    call("hms/user-delegation", demo.platform, scope, {
        "id": delegation["id"], "reason": "Regression: remove grant authority",
    }, management=management)
    call("hms/user-grant", delegate_token, scope, grant, expected=403)
    check_grant_reset(demo, viewer, viewer_token, delegate, delegate_token)

    primary_owner = find_row(demo.settings()["members"], "email", "owner@demo.local")["id"]
    primary_assignment = find_row(
        (row for row in demo.settings()["assignments"] if row["user_id"] == primary_owner),
        "role_id", owner_role,
    )
    call("hms/member", demo.owner, scope, {"id": second_owner, "active": False})
    assert not find_row(demo.settings()["members"], "id", second_owner)["can_change_status"]
    call("hms/member", demo.owner, scope, {"id": second_owner, "active": True}, expected=403)
    demo.manage_access("member", {"id": second_owner, "active": True})
    staff_status = {"id": manager, "active": False}
    call("hms/member", demo.owner, scope, staff_status)
    assert find_row(demo.settings()["members"], "id", manager)["can_change_status"]
    call("hms/member", demo.owner, scope, {**staff_status, "active": True})

    hotel_code = f"OWNER_{demo.tag.upper()}"
    demo.manage_access("hotel", {"name": "Owner lifecycle hotel", "code": hotel_code})
    hotel = find_row(demo.settings()["hotels"], "code", hotel_code)["id"]
    scoped_owner = demo.assign(second_owner, owner_role, hotel)
    demo.manage_access("revoke", {"id": second_assignment["id"]})
    demo.manage_access("revoke", {"id": primary_assignment["id"]})
    retire_hotel = {"id": hotel, "active": False}
    demo.manage_access("hotel", retire_hotel, expected=403)
    retirement_scope = (scope[0], hotel)
    retirement_session = call("platform/enter-workspace", demo.platform, payload={
        "tenant_id": scope[0], "hotel_id": hotel, "reason": "Regression: owner coverage before hotel retirement",
    })["management_token"]
    call("hms/hotel", demo.platform, retirement_scope, retire_hotel, expected=409, management=retirement_session)

    primary_assignment = demo.assign(primary_owner, owner_role)
    call("hms/hotel", demo.platform, retirement_scope, retire_hotel, management=retirement_session)
    call("platform/exit-workspace", demo.platform, payload={"management_token": retirement_session})
    call("hms/member", demo.owner, scope, {"id": primary_owner, "active": False}, expected=409)
    call("hms/revoke", demo.owner, scope, {"id": primary_assignment["id"]}, expected=403)
    demo.manage_access("revoke", {"id": primary_assignment["id"]}, expected=409)
    demo.manage_access("revoke", {"id": scoped_owner["id"]})

    audit_rows = call("hms/audit", demo.owner, scope)
    for assignment, action, hotel_id in (
        (primary_assignment, "mgmt:assignment", None),
        (scoped_owner, "mgmt:revoke", hotel),
    ):
        events = (row for row in audit_rows if row["action"] == action)
        event = find_row(events, "target", assignment["id"])
        assert event["hotel_id"] == hotel_id
        assert event["detail"]["after"]["user_id"] == assignment["after"]["user_id"]


def access(demo):
    check_monitoring_owner(demo)
    target_user, sibling_member = check_hotel_scope(demo)
    assigner = check_role_delegation(demo, target_user, sibling_member)
    check_user_grants(demo, assigner, sibling_member)


def management(demo):
    call = demo.call
    owner, scope = demo.monitoring_workspace
    opened = call("platform/enter-workspace", demo.platform, payload={
        "tenant_id": scope[0], "hotel_id": scope[1], "reason": "Regression: business setup",
    })
    token = opened["management_token"]

    def managed(op, payload=None, *, expected=200):
        return call(f"hms/{op}", demo.platform, scope, payload, expected=expected, management=token)

    assert {"tenant_config.manage", "tenant_operations.manage"} <= set(opened["capabilities"])
    context = managed("context")
    assert {"payments.refund", "night_audit.close", "folios.reverse"}.isdisjoint(context["permissions"])
    codes = {role.get("code") or role.get("template_code") for role in managed("settings")["roles"]}
    assert {"HOTEL_MANAGER", "CASHIER", "HOUSEKEEPING", "NIGHT_AUDITOR"} <= codes
    managed("refund-credit", {"id": str(uuid4()), "description": "Blocked refund"}, expected=403)
    managed("night-audit", {"date": "2000-01-01"}, expected=403)
    managed("hotel", {"id": scope[1], "active": False}, expected=409)

    managed("room-types", {"name": "Management type", "rate": "900.00", "capacity": 2})
    room_type = find_row(managed("room-types"), "name", "Management type")["id"]
    managed("rooms", {"number": "701", "type_id": room_type, "floor": "7"})
    room = find_row(managed("rooms"), "number", "701")["id"]
    business_date = context["info"]["business_date"]
    managed("rates", {"type_id": room_type, "stay_date": business_date, "rate": "950.00", "reason": "Regression management rate"})
    managed("rooms", {"id": room, "number": "701", "type_id": room_type, "floor": "7A"})
    managed("rooms", {"id": room, "active": False})
    managed("room-types", {"id": room_type, "active": False})
    managed("rooms", {"id": room, "active": True}, expected=409)
    managed("room-types", {"id": room_type, "active": True})
    managed("rooms", {"id": room, "active": True})
    # Cannot move an active room onto a retired type.
    managed("room-types", {"name": "Retired type", "rate": "100.00", "capacity": 1})
    retired_type = find_row(managed("room-types"), "name", "Retired type")["id"]
    managed("room-types", {"id": retired_type, "active": False})
    managed("rooms", {"id": room, "number": "701", "type_id": retired_type, "floor": "7A"}, expected=409)

    guest = managed("guests", {"name": "Management guest"})["id"]
    departure = (date.fromisoformat(business_date) + timedelta(days=1)).isoformat()
    managed("reservations", {"room_id": room, "guest_id": guest, "arrival": business_date, "departure": departure})

    # Inactive hotels remain enterable for reactivation, but bookings are blocked.
    managed("hotel", {"name": "Second property", "code": f"P{demo.tag[:4].upper()}"})
    second = next(h for h in managed("settings")["hotels"] if h["code"].startswith("P"))
    second_scope = (scope[0], second["id"])
    opened_second = call("platform/enter-workspace", demo.platform, payload={
        "tenant_id": second_scope[0], "hotel_id": second_scope[1],
        "reason": "Regression: stock inactive-hotel property",
    })
    second_token = opened_second["management_token"]

    def managed_second(op, payload=None, *, expected=200):
        return call(f"hms/{op}", demo.platform, second_scope, payload, expected=expected, management=second_token)

    managed_second("room-types", {"name": "Inactive type", "rate": "500.00", "capacity": 2})
    second_type = find_row(managed_second("room-types"), "name", "Inactive type")["id"]
    managed_second("rooms", {"number": "801", "type_id": second_type, "floor": "8"})
    second_room = find_row(managed_second("rooms"), "number", "801")["id"]
    second_guest = managed_second("guests", {"name": "Inactive guest"})["id"]
    managed("hotel", {"id": second["id"], "name": "Out-of-scope rename"}, expected=403)
    assert all(row["id"] != second_guest for row in managed("guests"))
    managed("guests", {"id": second_guest, "name": "Out-of-scope edit"}, expected=403)
    second_date = managed_second("context")["info"]["business_date"]
    second_end = (date.fromisoformat(second_date) + timedelta(days=1)).isoformat()
    managed_second("hotel", {"id": second["id"], "active": False})
    assert managed_second("context")["info"]["hotel_active"] is False
    managed_second("settings")  # recovery reads remain available
    managed_second("guests", {"name": "Blocked while inactive"}, expected=403)
    managed_second("rooms", {"number": "802", "type_id": second_type, "floor": "8"}, expected=403)
    managed_second(
        "reservations",
        {"room_id": second_room, "guest_id": second_guest, "arrival": second_date, "departure": second_end},
        expected=403,
    )
    managed_second("hotel", {"id": second["id"], "name": "Still inactive"}, expected=403)
    # Recovery is bound to the selected hotel only.
    managed_second("hotel", {"name": "Blocked create", "code": f"X{demo.tag[:4].upper()}"}, expected=403)
    managed_second("hotel", {"id": scope[1], "active": True}, expected=403)
    managed_second("hotel", {"id": second["id"], "active": True})
    assert managed_second("context")["info"]["hotel_active"] is True
    call("platform/exit-workspace", demo.platform, payload={"management_token": second_token})
    audit_rows = managed("audit")
    assert audit_rows and all(row["hotel_id"] == scope[1] for row in audit_rows)
    entered = find_row(audit_rows, "action", "management.enter")
    assert entered["mode"] == "platform_management" and entered["result"] == "success"
    assert entered["reason"] == "Regression: business setup"
    assert entered["detail"]["management_session_id"] == opened["management_session"]
    assert len(entered["request_id"]) == 32
    audit_second_after_exit = call("hms/audit", owner, scope)
    exited = next(event for event in audit_second_after_exit if event["action"] == "management.exit"
                  and event["hotel_id"] == second["id"])
    assert exited["detail"]["after"]["status"] == "closed" and len(exited["request_id"]) == 32
    check_restricted_platform_audit(demo, scope)

    call("hms/room-types", owner, scope, {"name": "Still blocked", "rate": "1", "capacity": 1}, expected=403)

    call("platform/exit-workspace", demo.platform, payload={"management_token": token})
    managed("settings", expected=403)
    call("platform/status", demo.platform, payload={"id": scope[0], "active": False})
    assert call("workspaces", owner)["tenants"] == []
    call("platform/status", demo.platform, payload={"id": scope[0], "active": True})
    tenant = find_row(call("workspaces", owner)["tenants"], "id", scope[0])
    assert any(hotel["id"] == scope[1] for hotel in tenant["hotels"]), tenant["hotels"]


def check_restricted_platform_audit(demo, scope):
    actor, email = demo.member("platform-audit", "Limited platform support")
    demo.sql(f"UPDATE users SET platform_admin=true WHERE id='{actor}'::uuid; "
             "INSERT INTO platform_capabilities(user_id,capability) VALUES "
             f"('{actor}'::uuid,'tenant_workspace.enter'),('{actor}'::uuid,'tenant_config.manage')")
    token = demo.login(email, demo.fixture_password)
    scope_payload = {"tenant_id": scope[0], "hotel_id": scope[1], "reason": "Regression: scoped audit"}
    restricted = demo.call("platform/enter-workspace", token, payload=scope_payload)["management_token"]
    demo.call("hms/audit", token, scope, expected=403, management=restricted)
    demo.call("platform/purge-smoke", token, payload={}, expected=404)
    demo.call("platform/exit-workspace", token, payload={"management_token": restricted})

    demo.sql(f"DELETE FROM platform_capabilities WHERE user_id='{actor}'::uuid "
             "AND capability='tenant_config.manage'; "
             f"INSERT INTO platform_capabilities(user_id,capability) VALUES ('{actor}'::uuid,'audit.view')")
    auditor = demo.call("platform/enter-workspace", token, payload=scope_payload)["management_token"]
    rows = demo.call("hms/audit", token, scope, management=auditor)
    assert rows and all(row["hotel_id"] == scope[1] for row in rows)
    demo.call("hms/rooms", token, scope, {"number": "Blocked"}, expected=403, management=auditor)
    demo.call("platform/exit-workspace", token, payload={"management_token": auditor})


def stays(demo):
    call = demo.call
    owner, scope = demo.owner, demo.jigjiga
    context = call("hms/context", owner, scope)
    assert context["permissions"].get("payments.refund")
    assert context["permissions"].get("rooms.create")
    assert not call("hms/context", demo.desk, scope)["permissions"].get("payments.refund")
    arrival = context["info"]["business_date"]
    departure = (date.fromisoformat(arrival) + timedelta(days=1)).isoformat()
    room_number = f"9{demo.tag}"
    type_name = f"Regression type {demo.tag}"
    call("hms/room-types", owner, scope, {"name": type_name, "rate": "1250.50", "capacity": 2})
    room_type = find_row(call("hms/room-types", owner, scope), "name", type_name)["id"]
    call("hms/rooms", owner, scope, {"number": room_number, "type_id": room_type, "floor": "9"})
    room = find_row(call("hms/rooms", owner, scope), "number", room_number)["id"]
    guest = call("hms/guests", owner, scope, {"name": f"Stay guest {demo.tag}"})["id"]

    availability = f"hms/available-rooms?arrival={arrival}&departure={departure}"
    assert any(row["id"] == room for row in call(availability, owner, scope))
    booking = {"room_id": room, "guest_id": guest, "arrival": arrival, "departure": departure}
    reservation = call("hms/reservations", owner, scope, booking)["id"]
    call("hms/reservations", owner, scope, booking, expected=409)
    assert all(row["id"] != room for row in call(availability, owner, scope))
    folio = find_row(call("hms/reservations", owner, scope), "id", reservation)["folio_id"]
    check_settlement(demo, reservation, folio)

    tasks = call("hms/housekeeping", owner, scope)
    task = find_row(tasks, "room", room_number)["id"]
    call("hms/housekeeping", owner, scope, {"id": task, "status": "IN_PROGRESS"})
    call("hms/housekeeping", owner, scope, {"id": task, "status": "DONE"})

    cancelled_room_number = f"8{demo.tag}"
    call("hms/rooms", owner, scope, {"number": cancelled_room_number, "type_id": room_type, "floor": "8"})
    cancelled_room = find_row(call("hms/rooms", owner, scope), "number", cancelled_room_number)["id"]
    cancelled_guest = call("hms/guests", owner, scope, {"name": f"Cancelled guest {demo.tag}"})["id"]
    cancelled = call("hms/reservations", owner, scope, {
        "room_id": cancelled_room, "guest_id": cancelled_guest, "arrival": arrival,
        "departure": (date.fromisoformat(arrival) + timedelta(days=2)).isoformat(),
    })["id"]
    call("hms/cancel", owner, scope, {"id": cancelled})
    record = find_row(call("hms/reservations", owner, scope), "id", cancelled)
    assert record["status"] == "CANCELLED"
    cancelled_folio = find_row(call("hms/folios", owner, scope), "id", record["folio_id"])
    assert cancelled_folio["closed"] and cancelled_folio["status"] == "CANCELLED"
    # Jigjiga has a seeded arrival today. Addis has no seeded stays.
    call("hms/night-audit", owner, scope, {"date": arrival}, expected=409)
    addis = demo.hotels["ADD"]
    audit_date = call("hms/context", owner, addis)["info"]["business_date"]
    call("hms/night-audit", owner, addis, {"date": audit_date})
    call("hms/night-audit", owner, addis, {"date": audit_date}, expected=409)


def check_settlement(demo, reservation, folio):
    call = demo.call
    owner, scope = demo.owner, demo.jigjiga

    def balance():
        row = find_row(call("hms/folios", owner, scope), "id", folio)
        return Decimal(str(row["balance"]))

    base = {"id": folio, "category": "CASH"}
    call("hms/payment", owner, scope, {
        **base, "description": "Deposit attempt", "amount": "10.00", "reference": f"DEP-{demo.tag}",
    }, expected=409)
    call("hms/check-in", owner, scope, {"id": reservation})
    call("hms/check-out", owner, scope, {"id": reservation}, expected=409)
    call("hms/payment", owner, scope, {
        **base, "description": "Overpay", "amount": "99999.00", "reference": f"OVER-{demo.tag}",
    }, expected=409)
    payment = {**base, "description": "Stay payment", "amount": "1250.50", "reference": f"STAY-{demo.tag}"}
    call("hms/payment", owner, scope, payment)
    call("hms/payment", owner, scope, payment, expected=409)
    food_ref = f"FOOD-{demo.tag}"
    call("hms/charge", owner, scope, {
        "id": folio, "category": "FOOD", "description": "Snack", "amount": "100.00", "reference": food_ref,
    })
    assert balance() == Decimal("100.00")
    call("hms/payment", owner, scope, {
        **base, "description": "Snack payment", "amount": "100.00", "reference": f"FOODPAY-{demo.tag}",
    })
    food = find_row(call("hms/folio-entries", owner, scope), "reference", food_ref)
    call("hms/reverse", owner, scope, {"id": food["id"], "description": "Comp snack"})
    assert balance() < 0
    call("hms/check-out", owner, scope, {"id": reservation}, expected=409)
    call("hms/refund-credit", demo.desk, scope, {"id": folio, "description": "Blocked refund"}, expected=403)
    call("hms/refund-credit", owner, scope, {"id": folio, "description": "Refund snack overpayment"})
    assert balance() == 0
    call("hms/check-out", owner, scope, {"id": reservation})


def _complete_open_housekeeping(demo):
    call = demo.call
    owner, scope = demo.owner, demo.jigjiga
    for _ in range(20):
        open_tasks = [task for task in call("hms/housekeeping", owner, scope) if task.get("status") != "DONE"]
        if not open_tasks:
            return
        task = open_tasks[0]
        if task["status"] == "PENDING":
            call("hms/housekeeping", owner, scope, {"id": task["id"], "status": "IN_PROGRESS"})
            task = find_row(call("hms/housekeeping", owner, scope), "id", task["id"])
        call("hms/housekeeping", owner, scope, {"id": task["id"], "status": "DONE"})
    raise AssertionError("Open housekeeping tasks remain after cleanup attempts")


def check_module_registry(demo):
    call = demo.call
    endpoint = "platform/module-registry"
    registry = call(endpoint, demo.platform)
    assert registry["can_manage"]
    housekeeping = find_row(registry["modules"], "code", "HOUSEKEEPING")
    assert housekeeping["ready"] and "/housekeeping" in housekeeping["routes"]
    update = {"code": housekeeping["code"], "title": "Cleaning operations"}
    call(endpoint, demo.owner, payload=update, expected=403)
    call(endpoint, demo.platform, payload={**update, "dependencies": ["PMS", "POS"]}, expected=409)
    original = find_row(call(endpoint, demo.platform)["modules"], "code", "HOUSEKEEPING")
    assert original == housekeeping
    call(endpoint, demo.platform, payload=update)
    assert find_row(demo.settings()["modules"], "code", "HOUSEKEEPING")["title"] == update["title"]
    call(endpoint, demo.platform, payload={**update, "title": housekeeping["title"]})

    pos = find_row(registry["modules"], "code", "POS")
    hr = find_row(registry["modules"], "code", "HR")
    call(endpoint, demo.platform, payload={"code": pos["code"], "title": pos["title"], "dependencies": [hr["code"]]})
    call(endpoint, demo.platform, payload={"code": hr["code"], "title": hr["title"], "dependencies": [pos["code"]]}, expected=400)
    assert find_row(call(endpoint, demo.platform)["modules"], "code", "HR")["dependencies"] == hr["dependencies"]
    call(endpoint, demo.platform, payload={"code": pos["code"], "title": pos["title"], "dependencies": pos["dependencies"]})


def modules(demo):
    call = demo.call
    owner, platform, scope = demo.owner, demo.platform, demo.jigjiga
    entitlement = {"tenant_id": scope[0], "code": "HOUSEKEEPING"}
    status = {"code": "HOUSEKEEPING", "enabled": True}
    business = call("platform/business-detail", platform, payload={"id": scope[0]})
    assert find_row(business["modules"], "code", "HOUSEKEEPING")["entitled"]

    # Pending cleaning work must block disable and entitlement revoke.
    call("hms/module", owner, scope, status)
    check_module_registry(demo)
    open_tasks = [task for task in call("hms/housekeeping", owner, scope) if task.get("status") != "DONE"]
    if not open_tasks:
        context = call("hms/context", owner, scope)
        arrival = context["info"]["business_date"]
        departure = (date.fromisoformat(arrival) + timedelta(days=1)).isoformat()
        room = call("hms/available-rooms?arrival=%s&departure=%s" % (arrival, departure), owner, scope)[0]
        guest = call("hms/guests", owner, scope, {"name": f"HK pending {demo.tag}"})["id"]
        reservation = call("hms/reservations", owner, scope, {
            "room_id": room["id"], "guest_id": guest, "arrival": arrival, "departure": departure,
        })["id"]
        call("hms/check-in", owner, scope, {"id": reservation})
        folio = find_row(call("hms/reservations", owner, scope), "id", reservation)["folio_id"]
        amount = str(find_row(call("hms/folios", owner, scope), "id", folio)["balance"])
        call("hms/payment", owner, scope, {
            "id": folio, "category": "CASH", "description": "Clear stay", "amount": amount,
            "reference": f"HK-{demo.tag}",
        })
        call("hms/check-out", owner, scope, {"id": reservation})
        open_tasks = [task for task in call("hms/housekeeping", owner, scope) if task.get("status") != "DONE"]
    assert open_tasks, "expected open housekeeping tasks before shutdown checks"
    call("hms/module", owner, scope, {**status, "enabled": False}, expected=400)
    call("platform/entitle-module", platform, payload={**entitlement, "entitled": False}, expected=400)
    _complete_open_housekeeping(demo)

    call("platform/entitle-module", platform, payload={**entitlement, "entitled": False})
    call("hms/module", owner, scope, status, expected=400)
    call("platform/entitle-module", platform, payload={**entitlement, "entitled": True})
    call("hms/module", owner, scope, status)
    call("hms/module", owner, scope, {**status, "enabled": False})
    call("hms/housekeeping", owner, scope, expected=403)
    # Manage Business must also lose housekeeping permissions while the module is off.
    opened_off = call("platform/enter-workspace", platform, payload={
        "tenant_id": scope[0], "hotel_id": scope[1], "reason": "Regression: module policy in management",
    })
    mgmt_off = opened_off["management_token"]
    mgmt_perms = call("hms/context", platform, scope, management=mgmt_off)["permissions"]
    assert not mgmt_perms.get("housekeeping.view") and not mgmt_perms.get("housekeeping.manage")
    call("hms/housekeeping", platform, scope, management=mgmt_off, expected=403)
    call("platform/exit-workspace", platform, payload={"management_token": mgmt_off})
    call("hms/module", owner, scope, status)

    rooms_menu = {"code": "ROOMS", "title": "Room board", "sort_order": 10, "visible": True}
    call("hms/menu", owner, scope, {**rooms_menu, "title": "Rooms custom", "sort_order": 15})
    assert find_row(call("hms/context", owner, scope)["menus"], "code", "ROOMS")["title"] == "Rooms custom"
    call("hms/menu", owner, scope, {
        **rooms_menu, "parent_code": "TOP_LEVEL", "icon": "calendar",
        "translations": [{"locale": "am", "title": "የክፍል ሰሌዳ"}],
    })
    localized = call("hms/context", owner, scope, language="am-ET,en;q=0.5")["menus"]
    room_menu = find_row(localized, "code", "ROOMS")
    assert room_menu["title"] == "የክፍል ሰሌዳ" and room_menu["parent_code"] is None and room_menu["icon"] == "calendar"
    call("hms/menu", owner, scope, {**rooms_menu, "icon": "unregistered"}, expected=400)
    call("hms/menu", owner, scope, {
        **rooms_menu, "parent_code": "REGISTRY_DEFAULT", "icon": "REGISTRY_DEFAULT", "translations": [],
    })
    restored = find_row(call("hms/context", owner, scope)["menus"], "code", "ROOMS")
    assert restored["parent_code"] == "FRONT" and restored["title"] == rooms_menu["title"] and restored["icon"] == "bed"
    rates_menu = {"code": "RATES", "title": "Tariffs", "sort_order": 15, "parent_code": "FRONT", "visible": True}
    call("hms/menu", owner, scope, {**rates_menu, "visible": False})
    call("hms/rates", owner, scope)
    assert all(menu["code"] != "RATES" for menu in call("hms/context", owner, scope)["menus"])
    call("hms/menu", owner, scope, rates_menu)
    # Nested group under a page is rejected (sidebar is one level under top-level groups).
    call("hms/menu", owner, scope, {
        "code": "FRONT", "title": "Front office", "sort_order": 20, "visible": True, "parent_code": "ROOMS",
    }, expected=400)
    # Page cannot be a parent either.
    call("hms/menu", owner, scope, {
        "code": "RATES", "title": "Tariffs", "sort_order": 15, "visible": True, "parent_code": "ROOMS",
    }, expected=400)

    # Hotel-scoped menus.manage cannot change business-wide navigation.
    menu_role = demo.role("Menu jig", "menus.manage", "menus.view", "modules.manage", "modules.view", "dashboard.view")
    menu_user, menu_email = demo.member("menujig", "Menu jig")
    demo.assign(menu_user, menu_role, hotel_id=scope[1])
    menu_token = demo.login(menu_email, demo.fixture_password)
    assert find_row(call("hms/context", menu_token, scope)["menus"], "route", "/settings")
    config = call("hms/settings", menu_token, scope)
    assert not config["can_manage_menus"] and not config["can_manage_modules"]
    call("hms/menu", menu_token, scope, {**rooms_menu, "title": "Should fail"}, expected=400)
    scoped_preview = call(f"hms/user-access?user_id={menu_user}", owner, scope)["preview_ops"]
    for operation in ("POST module", "POST menu"):
        row = find_row(scoped_preview, "operation", operation)
        assert not row["allowed"] and row["reason"] == "Business-wide authority required"

    desk_id = find_row(demo.settings()["members"], "email", "desk@demo.local")["id"]
    front = {"code": "FRONT", "title": "Front office", "sort_order": 20, "visible": True}
    call("hms/menu", owner, scope, {**front, "visible": False})
    assert all(menu["code"] != "ROOMS" for menu in call("hms/context", demo.desk, scope)["menus"])
    preview = call(f"hms/user-access?user_id={desk_id}", owner, scope)
    assert find_row(preview["preview_menus"], "code", "ROOMS")["status"] == "hidden"
    call("hms/menu", owner, scope, front)
    assert preview["preview_readonly"]
    assert isinstance(preview["preview_menus"], list) and isinstance(preview["preview_ops"], list)
    # Desk has rooms.view; GET rates must preview as allowed (matches API anyOf).
    rates_preview = find_row(preview["preview_ops"], "operation", "GET rates")
    assert rates_preview["allowed"], rates_preview

    _, other_scope = demo.monitoring_workspace
    call("platform/entitle-module", platform, payload={
        **entitlement, "tenant_id": other_scope[0], "entitled": False,
    })
    business = call("platform/business-detail", platform, payload={"id": other_scope[0]})
    assert not find_row(business["modules"], "code", "HOUSEKEEPING")["entitled"]
    opened = call("platform/enter-workspace", platform, payload={
        "tenant_id": other_scope[0], "hotel_id": other_scope[1], "reason": "Regression: entitlement check",
    })
    token = opened["management_token"]
    context = call("hms/context", platform, other_scope, management=token)
    assert not context["permissions"].get("housekeeping.view")
    call("hms/housekeeping", platform, other_scope, expected=403, management=token)
    call("hms/module", platform, other_scope, status, expected=400, management=token)
    call("platform/exit-workspace", platform, payload={"management_token": token})


def tariffs(demo):
    call = demo.call
    owner, scope = demo.owner, demo.jigjiga
    context = call("hms/context", owner, scope)
    # Both properties need import access to exercise batch scope independently of permission denials.
    for property_scope in (scope, demo.hotels["ADD"]):
        permission = call("hms/context", owner, property_scope)["permissions"].get("rates.import")
        if not permission:
            legacy_owner = find_row(demo.settings()["members"], "email", "owner@demo.local")
            demo.manage_access("user-grant", {
                "user_id": legacy_owner["id"], "hotel_id": property_scope[1], "permission_code": "rates.import",
                "reason": "Regression fixture: explicit tariff import access",
            })
    business = date.fromisoformat(context["info"]["business_date"])
    standard = find_row(call("hms/room-types", owner, scope), "name", "Standard")["id"]
    type_name = f'Deluxe, "Balcony" {demo.tag}'
    type_input = {"name": type_name, "rate": "3500", "capacity": 2}
    call("hms/room-types", owner, scope, type_input)
    other_type = find_row(call("hms/room-types", owner, scope), "name", type_name)["id"]

    def day(offset):
        return (business + timedelta(days=offset)).isoformat()

    def rate(day_offset, token=owner, *, expected=200, **overrides):
        return call("hms/rates", token, scope, {
            "type_id": standard, "effective_from": day(day_offset), "rate": "2600",
            "reason": "Regression schedule", **overrides,
        }, expected=expected)

    def recorded(type_id=standard, from_offset=0):
        return {
            row["stay_date"]: row for row in call(f"hms/rates?from={day(from_offset)}", owner, scope)
            if row["type_id"] == type_id
        }

    def tariff_csv(*rows):
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(["hotel_code", "room_type_id", "rate", "currency", "effective_from", "effective_to"])
        writer.writerows(rows)
        return out.getvalue()

    def upload(text, token=owner, *, expected=200):
        return call("hms/rates-import-preview", token, scope, {
            "csv": text, "filename": f"tariffs-{demo.tag}.csv",
        }, expected=expected)

    def commit(batch, token=owner, *, hotel=scope, expected=200, confirm=True):
        return call("hms/rates-import-commit", token, hotel, {
            "batch_id": batch["batch_id"], "reason": "Regression import commit", "confirm": confirm,
        }, expected=expected)

    assert rate(0, effective_to=day(2))["changed"] == 2
    assert set(recorded()) == {day(0), day(1)}
    rate(-1, expected=409)
    rate(2, effective_to=day(2), expected=400)
    rate(2, rate="2600.001", expected=400)

    template = call("hms/rates-template", owner, scope)
    exported = find_row(csv.DictReader(io.StringIO(template["csv"])), "room_type_id", other_type)
    assert exported["room_type"] == type_name and exported["effective_from"] == day(0)
    renamed_type = f"Renamed {demo.tag}"
    call("hms/room-types", owner, scope, {**type_input, "id": other_type, "name": renamed_type})
    roundtrip = upload(template["csv"])
    assert not roundtrip["errors"] and roundtrip["can_commit"]
    assert find_row(roundtrip["preview"], "type_id", other_type)["room_type"] == renamed_type

    bad = tariff_csv(
        ("JIG", standard, "2800", "ETB", day(3), day(5)),
        ("JIG", standard, "2900", "ETB", day(4), day(6)),
        ("JIG", standard, "2800", "ETB", day(3), day(5)),
        ("JIG", str(uuid4()), "2800", "ETB", day(3), ""),
        ("ADD", standard, "2800", "ETB", day(3), ""),
        ("JIG", standard, "-1", "ETB", day(3), ""),
        ("JIG", standard, "2800", "USD", day(3), ""),
        ("JIG", standard, "2800", "ETB", day(-1), ""),
    )
    rejected = upload(bad)
    assert not rejected["can_commit"]
    fields = {issue["row"]: issue["field"] for issue in rejected["errors"]}
    assert fields == {3: "effective_from", 4: "effective_from", 5: "room_type_id", 6: "hotel_code",
                      7: "rate", 8: "currency", 9: "effective_from"}, fields
    commit(rejected, expected=409)
    errors_path = f"hms/rates-import-errors?batch_id={rejected['batch_id']}"
    report = call(errors_path, owner, scope)
    assert len(list(csv.DictReader(io.StringIO(report["csv"])))) == len(fields)
    call(errors_path, demo.desk, scope, expected=403)
    call(errors_path, owner, demo.hotels["ADD"], expected=404)

    good = tariff_csv(("JIG", standard, "2750.25", "ETB", day(1), day(3)))
    preview = upload(good)
    same_file = upload(good)
    assert preview["summary"] == {"rows": 1, "create": 1, "update": 1, "unchanged": 0, "errors": 0}
    assert preview["preview"][0]["old_rates"] == {day(1): "2600.00"}
    assert preview["preview"][0]["base_rate"] == "2500.00"
    commit(preview, confirm=False, expected=400)
    commit(preview, hotel=demo.hotels["ADD"], expected=404)
    commit({"batch_id": str(uuid4())}, expected=404)
    assert commit(preview)["applied"] == 2
    assert commit(preview)["idempotent"]
    commit(same_file, expected=409)
    upload(good, expected=409)
    assert Decimal(str(recorded()[day(2)]["rate"])) == Decimal("2750.25")

    stale = upload(tariff_csv(
        ("JIG", other_type, "3800", "ETB", day(5), ""),
        ("JIG", standard, "2850", "ETB", day(2), ""),
    ))
    rate(2, rate="2851")
    rate(2, rate="2750.25")
    commit(stale, expected=409)
    assert day(5) not in recorded(other_type)
    assert Decimal(str(recorded()[day(2)]["rate"])) == Decimal("2750.25")
    retired_type = upload(tariff_csv(("JIG", other_type, "3750", "ETB", day(5), "")))
    call("hms/room-types", owner, scope, {"id": other_type, "active": False})
    commit(retired_type, expected=409)
    call("hms/room-types", owner, scope, {"id": other_type, "active": True})

    creator_id, creator_email = demo.member("ratecreator", "Rate creator")
    updater_id, updater_email = demo.member("rateupdater", "Rate updater")
    importer_id, importer_email = demo.member("rateimporter", "Tariff importer")
    demo.assign(creator_id, demo.role("Rate creation", "rates.view", "rates.create"), scope[1])
    demo.assign(updater_id, demo.role("Rate edits", "rates.view", "rates.update"), scope[1])
    importer_assignment = demo.assign(importer_id, demo.role("Tariff import", "rates.view", "rates.import"), scope[1])
    creator = demo.login(creator_email, demo.fixture_password)
    updater = demo.login(updater_email, demo.fixture_password)
    importer = demo.login(importer_email, demo.fixture_password)
    rate(3, creator, effective_to=day(5), expected=200)
    rate(2, creator, rate="2900", expected=403)
    rate(1, updater, rate="2900")
    rate(0, updater, effective_to=day(9), rate="2777", expected=403)
    assert recorded()[day(0)]["rate"] == 2600
    rate(5, updater, expected=403)
    rate(5, importer, expected=403)
    for token in (creator, updater):
        call("hms/rates-template", token, scope, expected=403)
        upload(good, token, expected=403)
        commit(preview, token, expected=403)

    imported = upload(tariff_csv(("JIG", standard, "3900", "ETB", day(40), "")), importer)
    commit(imported, expected=403)
    assert commit(imported, importer)["applied"] == 1
    call("hms/rates", importer, demo.hotels["ADD"], expected=403)
    history = call("hms/rate-imports", owner, scope)
    entry = find_row(history, "id", imported["batch_id"])
    assert entry["prepared_by"] == "Tariff importer" and entry["committed_by"] == "Tariff importer"
    revoked = upload(tariff_csv(("JIG", standard, "4100", "ETB", day(41), "")), importer)
    demo.manage_access("revoke", {"id": importer_assignment["id"]})
    commit(revoked, importer, expected=403)
    assert day(41) not in recorded(from_offset=40)

    original = recorded(from_offset=40)[day(40)]
    with ThreadPoolExecutor(max_workers=2) as pool:
        writes = list(pool.map(lambda amount: rate(
            40, updater, rate=amount, expected_version=original["version"], expected=(200, 409),
        ), ("3901", "3902")))
    assert sum(1 for response in writes if response.get("ok")) == 1, writes
    retirement = {"type_id": standard, "stay_date": day(40), "reason": "Withdraw future override"}
    call("hms/rates-retire", updater, scope, {**retirement, "expected_version": original["version"]}, expected=409)
    current = recorded(from_offset=40)[day(40)]
    call("hms/rates-retire", updater, scope, {
        **retirement, "stay_date": day(0), "expected_version": recorded()[day(0)]["version"],
    }, expected=409)
    call("hms/rates-retire", updater, scope, {**retirement, "expected_version": current["version"]})
    assert day(40) not in recorded(from_offset=40)
    history = call("hms/rate-history", owner, scope)
    retired = find_row(history, "reason", retirement["reason"])
    assert retired["source"] == "retire" and retired["new_rate"] == "2500.00"
    assert retired["actor_name"] == "Rate updater"
    audits = call("hms/audit", owner, scope)
    events = [event for event in audits if event["action"] == "rates-import-commit"
              and event["detail"].get("batch_id") == preview["batch_id"]]
    assert len(events) == 1 and events[0]["hotel_id"] == scope[1]

    monitoring_owner, monitoring_hotel = demo.monitoring_workspace
    call("hms/rates", monitoring_owner, monitoring_hotel)
    call("hms/rates-template", monitoring_owner, monitoring_hotel, expected=403)
    call("hms/rates", monitoring_owner, monitoring_hotel, {"rate": "1"}, expected=403)
    check_booked_tariff_snapshots(demo)


def check_booked_tariff_snapshots(demo):
    call = demo.call
    owner, scope = demo.owner, demo.hotels["ADD"]
    arrival = call("hms/context", owner, scope)["info"]["business_date"]
    next_night = (date.fromisoformat(arrival) + timedelta(days=1)).isoformat()
    departure = (date.fromisoformat(arrival) + timedelta(days=2)).isoformat()
    type_name = f"Booked price test {demo.tag}"
    call("hms/room-types", owner, scope, {"name": type_name, "rate": "2500", "capacity": 2})
    type_id = find_row(call("hms/room-types", owner, scope), "name", type_name)["id"]
    room_numbers = [f"{demo.tag}-A", f"{demo.tag}-B"]
    for number in room_numbers:
        call("hms/rooms", owner, scope, {"number": number, "type_id": type_id})
    rooms = call("hms/rooms", owner, scope)
    guest_id = call("hms/guests", owner, scope, {"name": "Tariff snapshot guest"})["id"]

    def write_rate(day, value):
        call("hms/rates", owner, scope, {
            "type_id": type_id, "stay_date": day, "rate": value, "reason": "Snapshot regression rate",
        })

    def book(number, start):
        booking = call("hms/reservations", owner, scope, {
            "room_id": find_row(rooms, "number", number)["id"], "guest_id": guest_id,
            "arrival": start, "departure": departure,
        })
        return find_row(call("hms/reservations", owner, scope), "id", booking["id"])

    write_rate(arrival, "2600")
    write_rate(next_night, "2700")
    booked = book(room_numbers[0], arrival)
    call("hms/check-in", owner, scope, {"id": booked["id"]})
    write_rate(arrival, "2800")
    future = next(row for row in call("hms/rates", owner, scope)
                  if row["type_id"] == type_id and row["stay_date"] == next_night)
    call("hms/rates-retire", owner, scope, {
        "type_id": type_id, "stay_date": next_night, "expected_version": future["version"],
        "reason": "Restore base for new bookings",
    })
    new_booking = book(room_numbers[1], next_night)
    assert new_booking["nightly_rate"] == 2500
    call("hms/cancel", owner, scope, {"id": new_booking["id"]})

    for day in (arrival, next_night):
        call("hms/night-audit", owner, scope, {"date": day})
        call("hms/night-audit", owner, scope, {"date": day}, expected=409)
    charges = [(row["business_date"], row["amount"]) for row in call("hms/folio-entries", owner, scope)
               if row["folio_id"] == booked["folio_id"] and row["category"] == "ROOM"]
    assert sorted(charges) == [(arrival, 2600), (next_night, 2700)], charges


def laundry(demo):
    call = demo.call
    scope = demo.jigjiga
    addis = demo.hotels["ADD"]
    platform = demo.platform
    endpoint = "hms/laundry-services"
    update_endpoint = "hms/laundry-service-update"
    status_endpoint = "hms/laundry-service-status"
    entitlement = {"tenant_id": scope[0], "code": "LAUNDRY"}
    enabled = {"code": "LAUNDRY", "enabled": True}
    registry = call("platform/module-registry", platform)["modules"]
    module = find_row(registry, "code", "LAUNDRY")
    assert module["ready"] and not module["core"] and module["routes"] == ["/laundry"]
    assert module["dependencies"] == ["PMS"]

    def open_management(target):
        return call("platform/enter-workspace", platform, payload={
            "tenant_id": target[0], "hotel_id": target[1], "reason": "Regression: laundry catalogue",
        })["management_token"]

    def role(title, *permissions):
        return demo.manage_access("role", {"title": f"{title} {demo.tag}", "permissions": permissions})["id"]

    management = demo.access_manager
    assert not find_row(demo.settings()["modules"], "code", "LAUNDRY")["entitled"]
    call(endpoint, platform, scope, management=management, expected=403)
    call("hms/module", platform, scope, enabled, management=management, expected=400)
    call("platform/entitle-module", platform, payload={**entitlement, "entitled": True})
    call(endpoint, platform, scope, management=management, expected=403)
    demo.manage_access("module", enabled)
    assert find_row(call("hms/context", platform, scope, management=management)["menus"], "code", "LAUNDRY")["route"] == "/laundry"
    call(endpoint, demo.owner, scope, expected=403)
    call(endpoint, demo.desk, scope, expected=403)

    staff, email = demo.member("laundry", "Laundry manager")
    viewer = role("Laundry viewer", "laundry.view")
    editor = role("Laundry editor", "laundry.create", "laundry.update", "laundry.deactivate")
    demo.assign(staff, viewer, hotel_id=scope[1])
    member = demo.login(email, demo.fixture_password)
    detail = {"code": f"WASH-{demo.tag}", "name": "Wash and fold", "unit": "KG", "price": "35.50"}
    assert call(endpoint, member, scope) == []
    preview = call(f"hms/user-access?user_id={staff}", demo.owner, scope)["preview_ops"]
    assert find_row(preview, "operation", "GET laundry-services")["allowed"]
    assert not find_row(preview, "operation", "POST laundry-services")["allowed"]
    call(endpoint, member, scope, detail, expected=403)
    demo.assign(staff, editor, hotel_id=scope[1])
    assert find_row(call("hms/context", member, scope)["menus"], "code", "LAUNDRY")["route"] == "/laundry"

    for invalid in ({"price": "-1"}, {"price": "2.345"}, {"price": "1000000000000"},
                    {"unit": "HOUR"}, {"code": "BAD CODE"}, {"name": " "}):
        call(endpoint, member, scope, {**detail, **invalid}, expected=400)
    original = call(endpoint, member, scope, detail)["after"]
    code = detail["code"].upper()
    assert original["code"] == code and original["price"] == "35.50" and original["active"]
    call(endpoint, member, scope, {**detail, "code": code}, expected=409)
    selection = {"id": original["id"], "version": original["version"]}
    edit = {**selection, "name": "Folded laundry", "unit": "LOAD", "price": "0"}
    call(status_endpoint, member, scope, {**selection, "active": "false"}, expected=400)
    changed = call(update_endpoint, member, scope, edit)["after"]
    assert changed["code"] == code and changed["price"] == "0.00"
    call(update_endpoint, member, scope, edit, expected=409)

    # A separate assignment enables viewing Addis without sharing Jigjiga's rows or write authority.
    call(endpoint, member, addis, expected=403)
    demo.assign(staff, viewer, hotel_id=addis[1])
    assert call(endpoint, member, addis) == []
    call(endpoint, member, addis, detail, expected=403)
    addis_management = open_management(addis)
    call(update_endpoint, platform, addis, {**edit, "version": changed["version"]},
         expected=404, management=addis_management)
    addis_service = call(endpoint, platform, addis, detail, management=addis_management)["after"]
    assert addis_service["id"] != original["id"] and addis_service["code"] == code
    assert [row["id"] for row in call(endpoint, member, scope)] == [original["id"]]

    retired = call(status_endpoint, platform, scope, {
        "id": original["id"], "version": changed["version"], "active": False,
    }, management=management)["after"]
    assert retired["active"] is False and retired["price"] == changed["price"]
    restored = call(status_endpoint, member, scope, {
        "id": original["id"], "version": retired["version"], "active": True,
    })["after"]
    assert restored["active"] is True
    events = [event for event in call("hms/audit", platform, scope, management=management)
              if event["target"] == code and event["action"].removeprefix("mgmt:").startswith("laundry-")]
    assert len(events) == 4
    assert all(event["hotel_id"] == scope[1] and event["request_id"] for event in events)
    retirement = find_row(events, "action", "mgmt:laundry-service-status")
    assert retirement["mode"] == "platform_management"
    assert retirement["detail"]["before"]["active"] is True and retirement["detail"]["after"]["active"] is False
    assert find_row(events, "action", "laundry-service-update")["actor"] == "Laundry manager"

    _, other = demo.monitoring_workspace
    other_management = open_management(other)
    call(endpoint, member, other, expected=403)
    call(endpoint, platform, other, management=other_management, expected=403)
    demo.manage_access("module", {**enabled, "enabled": False})
    call(endpoint, member, scope, expected=403)
    call(endpoint, platform, scope, management=management, expected=403)
    assert all(menu["code"] != "LAUNDRY" for menu in call("hms/context", member, scope)["menus"])
    demo.manage_access("module", enabled)
    assert call(endpoint, member, scope) == [restored]
    call("platform/entitle-module", platform, payload={**entitlement, "entitled": False})
    call(endpoint, member, scope, expected=403)
    for token in (addis_management, other_management):
        call("platform/exit-workspace", platform, payload={"management_token": token})


GROUPS = {
    "access": access,
    "management": management,
    "stays": stays,
    "modules": modules,
    "tariffs": tariffs,
    "laundry": laundry,
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("group", choices=(*GROUPS, "all"))
    parser.add_argument("--url", default=os.environ.get("HMS_URL"), help="base URL of the disposable demo app")
    args = parser.parse_args()
    url = urlsplit(args.url or "")
    if url.scheme not in ("http", "https") or not url.hostname:
        parser.error("set --url or HMS_URL to the disposable demo app's http(s) URL")
    password = os.environ.get("HMS_DEMO_PASSWORD")
    if not password:
        parser.error("set HMS_DEMO_PASSWORD to the disposable demo accounts' password")

    demo = Demo(args.url, password)
    selected = GROUPS if args.group == "all" else (args.group,)
    for name in selected:
        print(f"RUN  {name}", flush=True)
        start = perf_counter()
        GROUPS[name](demo)
        print(f"PASS {name} ({perf_counter() - start:.1f}s)", flush=True)


if __name__ == "__main__":
    main()
