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


def test_phone():
    return "09" + str(uuid4().int % 100000000).zfill(8)


class Demo:
    def __init__(self, url, password):
        self.api_url = url.rstrip("/") + "/api/"
        self.password = password
        self.tag = uuid4().hex[:10]
        self.fixture_password = f"Regression!{self.tag}"

    def call(self, path, token=None, scope=None, payload=None, *, expected=200, management=None, language=None):
        if path == "platform/enter-workspace" and token == self.__dict__.get("platform"):
            self.__dict__.pop("access_manager", None)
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
                "tenant_name": name, "country":"ET", "tax_rate":"15", "currency":"ETB", "timezone":"Africa/Addis_Ababa",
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
        return self.manage_access("settings",None)

    def member(self, slug, name):
        email = f"{slug}-{self.tag}@demo.local"
        self.manage_access("member",
            {"name": name, "email": email, "password": self.fixture_password},
        )
        return find_row(self.settings()["members"], "email", email)["id"], email

    def role(self, title, *permissions):
        role = self.manage_access("role",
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


def check_cleaner_scope(demo,owner,scope,manager,manager_id):
    call=demo.call
    role=find_row(call("hms/settings",owner,scope)["staff_directory"]["roles"],"code","HOUSEKEEPING")
    email=f"cleaning-{demo.tag}@demo.local"
    uid=call("hms/staff-member",owner,scope,dict(name="Cleaner",email=email,password=demo.fixture_password,
             code=role["code"],permissions=role["permissions"]))["id"]
    changed=uuid4().hex
    call("account/password",demo.login(email,demo.fixture_password),payload=dict(current_password=demo.fixture_password,password=changed))
    cleaner=demo.login(email,changed)
    demo.sql(f"UPDATE rooms SET housekeeping='DIRTY' WHERE hotel_id='{scope[1]}'")
    demo.sql(f"INSERT INTO housekeeping_tasks(tenant_id,hotel_id,room_id) SELECT tenant_id,hotel_id,id FROM rooms WHERE hotel_id='{scope[1]}'")
    a,b=call("hms/housekeeping",owner,scope)
    assert not call("hms/housekeeping",cleaner,scope)
    call("hms/housekeeping",owner,scope,dict(id=a["id"],assignee_id=uid,status="PENDING"))
    assert [task["id"] for task in call("hms/housekeeping",cleaner,scope)]==[a["id"]]
    assert not call("hms/staff",cleaner,scope)
    call("hms/housekeeping",cleaner,scope,dict(id=b["id"],status="IN_PROGRESS"),expected=403)
    call("hms/housekeeping",cleaner,scope,dict(id=a["id"],assignee_id=uid,status="PENDING"),expected=403)
    for state in ["IN_PROGRESS","DONE"]:
        call("hms/housekeeping",cleaner,scope,dict(id=a["id"],status=state))
    call("hms/settings",cleaner,scope,expected=403)

    def task():
        return find_row(call("hms/housekeeping",manager,scope),"id",b["id"])
    def update(status, expected=200, **fields):
        call("hms/housekeeping",manager,scope,dict(id=b["id"],status=status,**fields),expected=expected)
    assert call("hms/context",manager,scope)["permissions"]["housekeeping.assign"]
    assert not task()["assigned_to_me"]
    update("IN_PROGRESS",403)
    update("IN_PROGRESS",403,assignee_id=manager_id)
    me = [r for r in call("hms/staff", manager, scope) if r["is_me"]]
    assert len(me) == 1 and me[0]["id"] == manager_id
    update("PENDING",assignee_id=manager_id,expected_status="PENDING")
    update("PENDING",409,assignee_id=uid,expected_status="PENDING")
    assert task()["assigned_to_me"]
    update("DONE",409)
    update("IN_PROGRESS",expected_status="PENDING",expected_assignee_id=manager_id)
    update("IN_PROGRESS",409,expected_status="PENDING",expected_assignee_id=manager_id)
    assert task()["status"] == "IN_PROGRESS"
    assert find_row(call("hms/rooms",owner,scope),"number",b["room"])["housekeeping"] == "DIRTY"
    update("IN_PROGRESS",assignee_id=uid)
    assert not task()["assigned_to_me"]
    update("DONE",403)
    update("IN_PROGRESS",assignee_id=manager_id)
    update("DONE",409,expected_status="IN_PROGRESS",expected_assignee_id=uid)
    update("DONE",expected_status="IN_PROGRESS",expected_assignee_id=manager_id)
    assert task()["status"] == "DONE" and task()["assignee_id"] == manager_id
    assert find_row(call("hms/rooms",owner,scope),"number",b["room"])["housekeeping"] == "CLEAN"
    update("DONE",409)

    # Manager covers another cleaner's task without taking over the assignment.
    demo.sql(f"INSERT INTO housekeeping_tasks(tenant_id,hotel_id,room_id) SELECT tenant_id,hotel_id,id FROM rooms WHERE hotel_id='{scope[1]}' LIMIT 1")
    b = find_row(call("hms/housekeeping",manager,scope), "status", "PENDING")
    update("PENDING",assignee_id=uid)
    update("IN_PROGRESS",409,expected_status="PENDING",expected_assignee_id=manager_id)
    update("IN_PROGRESS",expected_status="PENDING",expected_assignee_id=uid)
    assert task()["status"]=="IN_PROGRESS" and task()["assignee_id"]==uid
    update("DONE",expected_status="IN_PROGRESS",expected_assignee_id=uid)
    assert task()["status"]=="DONE" and task()["assignee_id"]==uid


def check_staff_directory(demo, owner, scope):
    call = demo.call
    def directory(token):
        return call("hms/settings",token,scope)["staff_directory"]
    data = directory(owner)
    assert data["level"] == "owner"
    def form(code, tag):
        r = find_row(data["roles"],"code",code)
        return dict(name=tag, email=f"{tag}-{demo.tag}@demo.local", password=demo.fixture_password,
                    code=code,permissions=r["permissions"])
    manager_form = form("HOTEL_MANAGER","staffmanager")
    manager_id = call("hms/staff-member",owner,scope,manager_form)["id"]
    login = call("login",payload={"email":manager_form["email"],"password":demo.fixture_password})
    assert login["must_change_password"]
    changed = uuid4().hex
    call("account/password",login["token"],payload=dict(current_password=demo.fixture_password,password=changed))
    manager = demo.login(manager_form["email"],changed)
    assert directory(manager)["level"] == "manager"
    for user in (owner,manager):
        cfg=call("hms/settings",user,scope)
        assert not any(cfg[k] for k in ("roles","members","assignments","menus","modules","permissions"))
        assert not cfg["can_edit_roles"] and not cfg.get("staff_choices")
        for op in ("role","role-access","staff-role","team-roles","member","user-grant","user-grant-revoke","user-grant-reset","user-delegation","assignment","revoke","module","menu","branch-module"):
            call("hms/"+op,user,scope,{"title":"Test","permissions":["dashboard.view"]},expected=403)
    call("hms/staff-member",manager,scope,manager_form,expected=403)
    call("hms/staff-role",manager,scope,dict(title="Desk",permissions=["dashboard.view"]),expected=403)
    call("hms/staff-role",owner,scope,dict(title="Bad",permissions=["admin.manage"]),expected=403)
    call("hms/staff-role",owner,scope,dict(title="Lobby",permissions=["dashboard.view","rooms.view"]),expected=403)
    payload = form("RECEPTIONIST","newdesk")
    call("hms/staff-member",manager,scope,dict(payload,hotel_ids=[demo.jigjiga[1]]),expected=403)
    call("hms/staff-member",owner,scope,dict(payload,hotel_ids=[demo.jigjiga[1]]),expected=403)
    uid = call("hms/staff-member",manager,scope,payload)["id"]
    row = find_row(directory(manager)["people"],"id",uid)
    assert row["sites"] == [scope[1]]
    assert len(row["links"])==1 and row["links"][0]["hotel_id"]==scope[1]
    assert row["links"][0]["role_id"] and row["links"][0]["title"]==row["titles"][0]
    def snapshot(row):
        return dict(id=row["id"],expected_assignments=row["assignments"],expected_active=row["active"],expected_name=row["name"])
    update = dict(form("CASHIER","counter"),**snapshot(row))
    call("hms/staff-member",manager,scope,update,expected=400)
    update["hotel_ids"]=row["sites"]
    call("hms/staff-member",manager,scope,update)
    call("hms/staff-member",manager,scope,update,expected=409)
    row = find_row(directory(manager)["people"],"id",uid)
    previous=row
    call("hms/staff-member",manager,scope,dict(form("CASHIER","renamed-counter"),**snapshot(previous),hotel_ids=previous["sites"]))
    row=find_row(directory(manager)["people"],"id",uid)
    assert row["assignments"]==previous["assignments"] and row["links"]==previous["links"]
    assert row["links"][0]["permission_count"]==6
    assert row["links"][0]["role_id"]==find_row(directory(owner)["people"],"id",uid)["links"][0]["role_id"]
    call("hms/staff-member",manager,scope,dict(snapshot(row),active=False))
    assert not find_row(directory(owner)["people"],"id",uid)["active"]
    call("hms/staff-member",manager,scope,dict(id=manager_id,active=False),expected=403)
    assert directory(owner)["history"]
    second = str(uuid4())
    demo.sql(f"INSERT INTO hotels(id,tenant_id,name,code,tax_rate,business_date) VALUES('{second}','{scope[0]}','Second site','SECOND',0,current_date)")
    shared = call("hms/staff-member",owner,scope,dict(form("NIGHT_AUDITOR","shared"),hotel_ids=[scope[1],second]))["id"]
    call(f"hms/staff-preview?user_id={shared}",manager,scope,expected=403)
    call(f"hms/staff-preview?user_id={shared}&hotel_id={second}",manager,scope,expected=403)
    preview=call(f"hms/staff-preview?user_id={shared}&hotel_id={second}",owner,scope)
    assert preview["preview_readonly"] and preview["scope_hotel_id"]==second and "grants" not in preview
    assert all(p["id"]!=shared for p in directory(manager)["people"])
    call("hms/staff-member",manager,scope,dict(id=shared,active=False),expected=403)
    call("hms/settings",manager,(scope[0],second),expected=403)
    assert directory(owner)["level"]=="owner"
    assert call("hms/settings",owner,(scope[0],second))["staff_directory"]["level"]=="owner"
    call("hms/staff-member",demo.desk,demo.jigjiga,payload,expected=403)
    return manager, manager_id


def check_monitoring_owner(demo):
    overview = demo.call("platform/overview?country=ET",demo.platform)
    royal = find_row(overview["businesses"],"code","ROYAL")
    properties = demo.call("platform/business-detail", demo.platform, payload={"id":royal["id"]})["hotels"]
    assert royal["hotel_count"] == sum(h["active"] for h in properties) >= 2
    assert {r["id"] for r in royal["hotels"]} == {h["id"] for h in properties}
    assert find_row(royal["hotels"],"code","JIG")["rooms"] == 12
    assert royal["owners"] and not find_row(royal["hotels"],"code","JIG")["owners"]
    demo.call("platform/overview",demo.desk,expected=403)
    demo.call("platform/activity?id="+demo.jigjiga[0],demo.desk,expected=403)
    call = demo.call
    form = dict(code="SMOKE_SETUP_"+demo.tag.upper(), tenant_name="Test setup", hotel_name="First property",
                name="Setup owner", email=f"setup-{demo.tag}@demo.local", password=demo.fixture_password,
                owner_tasks=["rooms","reception","payments","team"],tax_rate="0")
    call("platform/tenants",demo.platform,payload=form,expected=400)
    created = call("platform/tenants",demo.platform,payload=dict(form,confirm_owner_access=True))
    setup_scope = (created["id"],created["hotel_id"])
    token = demo.login(form["email"],demo.fixture_password)
    cfg = call("hms/context",token,setup_scope)
    assert cfg["info"]["currency"] == "ETB" and cfg["permissions"]["rooms.create"]
    assert cfg["permissions"]["reservations.create"] and not cfg["permissions"].get("admin.manage")
    test = find_row(call("platform/overview",demo.platform)["businesses"],"id",created["id"])
    assert test["smoke_test"] and test["hotel_count"] == 1 and test["hotels"][0]["booking_staff"]
    call("platform/activity?id="+created["id"],demo.platform,expected=404)
    call("hms/room-types",token,setup_scope,dict(name="Suite",capacity=2,rate="3500"))
    rt=call("hms/room-types",token,setup_scope)[0]["id"]
    call("hms/rooms",token,setup_scope,dict(numbers="101, 102",type_id=rt))
    call("hms/rooms",token,setup_scope,dict(numbers="103,102",type_id=rt),expected=409)
    assert {r["number"] for r in call("hms/rooms",token,setup_scope)} == {"101","102"}
    manager, manager_id = check_staff_directory(demo,token,setup_scope)
    check_cleaner_scope(demo,token,setup_scope,manager,manager_id)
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
    staff = call("hms/staff", demo.owner, scope)
    assert "email" not in find_row(staff, "id", property_admin)
    assert all(row["id"] != property_admin for row in call("hms/staff", demo.owner, addis))
    token = demo.login(email, demo.fixture_password)
    limited = call("hms/dashboard", token, scope)
    assert all(limited[k] is None for k in ("collections","outstanding","revenue"))
    for kind in ("finance","payments","balances","occupancy","stays","staff","housekeeping"):
        call(f"hms/reports?type={kind}&from=2026-01-01&to=2026-01-31", token, scope, expected=403)
    hotels = call("hms/settings", token, scope)["hotels"]
    assert [hotel["id"] for hotel in hotels] == [scope[1]]
    current_tax = str(hotels[0]["tax_rate"])
    call("hms/hotel", token, scope, {"id": addis[1], "tax_rate": "11"}, expected=403)
    call("hms/hotel", token, scope, {"id": scope[1], "tax_rate": current_tax})

    for invalid in (None, "   ", "no number"):
        body = {"name": "Missing mobile"}
        if invalid is not None:
            body["phone"] = invalid
        call("hms/guests", demo.owner, addis, body, expected=400)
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
    saved = call("hms/guests", wide_writer_token, scope, {"id": legacy["id"], "name": f"Legacy guest fixed {demo.tag}", "phone": test_phone()})
    assert saved["name"] == f"Legacy guest fixed {demo.tag}"

    demo.manage_access("member", {"id": guest_operator, "name": "Guest operator local"})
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
    scope = demo.jigjiga
    editor,email=demo.member("legacy-editor","Legacy editor")
    legacy=("roles.create","roles.update","roles.assign","roles.view","roles.revoke","members.view","admin.manage","menus.manage","modules.manage")
    demo.assign(editor,demo.role("Legacy administration","dashboard.view",*legacy))
    token=demo.login(email,demo.fixture_password)
    role=demo.role("Platform test","dashboard.view")
    demo.assign(target_user,role,scope[1])
    draft=dict(id=role,title="Approved role",permissions=["dashboard.view","rooms.view"])
    for user in (token,demo.owner):
        for op in ("role","role-access","assignment","revoke","menu","module","team-roles","user-grant","staff-role"):
            demo.call("hms/"+op,user,scope,draft,expected=403)
        demo.call("hms/role",user,scope,dict(draft,id=""),expected=403)
        assert "roles.update" not in demo.call("hms/context",user,scope)["permissions"]
    assert demo.settings()["can_edit_roles"]
    demo.manage_access("role",draft)
    assert find_row(demo.settings()["roles"],"id",role)["title"]=="Approved role"
    demo.manage_access("staff-role",dict(title="Lobby assistant",permissions=["dashboard.view"]))
    assert any(r["title"]=="Lobby assistant" for r in demo.call("hms/settings",demo.owner,scope)["staff_directory"]["roles"])
    return token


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
    retained = demo.manage_access(detail_path[4:],None)["grants"]
    assert set(payload["expected_versions"]) <= {row["id"] for row in retained}

    demo.permit(delegate, member, "rates.view", scope[1], "revoke")
    with ThreadPoolExecutor(max_workers=2) as executor:
        attempts = [executor.submit(
            demo.manage_access, "user-grant-reset", payload, expected=(200, 409),
        ) for _ in range(2)]
        outcomes = [attempt.result() for attempt in attempts]
    assert [row["revoked_count"] for row in outcomes if row.get("ok")] == [2]

    remaining = demo.manage_access(detail_path[4:],None)
    assert all(grant["hotel_id"] is None for grant in remaining["grants"])
    assert "dashboard.view" in remaining["effective_codes"]
    assert "rates.update" not in remaining["effective_codes"]
    assert "rates.view" in remaining["effective_codes"]
    event = find_row(demo.manage_access("audit",None), "action", "mgmt:user-grant-reset")
    assert event["hotel_id"]==scope[1]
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
    other_detail = demo.manage_access(f"{detail_path[4:]}&hotel_id={addis[1]}",None)
    assert [row["id"] for row in other_detail["grants"]] == [other_hotel["id"]]
    assert call("hms/context", member_token, addis)["permissions"].get("rates.update")
    demo.sql(f"""DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM audit_logs
        WHERE action='mgmt:user-grant-reset' AND hotel_id IS NULL AND tenant_id='{scope[0]}'
        AND detail->'after'->>'reason'='{business_payload["reason"]}')
        THEN RAISE EXCEPTION 'Missing platform reset audit'; END IF; END $$;""")
    assert all(row["action"] != "mgmt:user-grant-reset" for row in call("hms/audit", demo.owner, scope))
    auditor, email = demo.member("branchlog", "Branch auditor")
    demo.assign(auditor, demo.role("Branch audit", "dashboard.view", "audit.view"), scope[1])
    branch_token = demo.login(email, demo.fixture_password)
    # audit.view requires a company-wide assignment, even in this branch.
    call("hms/audit", branch_token, scope, expected=403)
    call("hms/audit", branch_token, addis, expected=403)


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
    assert "dashboard.view" in demo.manage_access(f"user-access?user_id={second_owner}",None)["effective_codes"]
    call(f"hms/user-access?user_id={sibling_member}",assigner_token,scope,expected=403)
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
    preview = demo.manage_access(f"user-access?user_id={manager}&hotel_id={addis[1]}",None)
    assert find_row(preview["grants"], "permission_code", "rates.view")
    assert preview["workspace_block"] and not preview["effective_codes"]
    assert all(row["status"] == "denied" for row in preview["preview_menus"])
    assert all(not row["allowed"] for row in preview["preview_ops"])
    assert "rates.view" in demo.manage_access(f"user-access?user_id={manager}",None)["effective_codes"]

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
    call("hms/user-grant",demo.owner,scope,grant,expected=403)
    owner_grant = demo.manage_access("user-grant",grant)
    demo.manage_access("user-grant-revoke", {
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
    call(f"hms/user-access?user_id={viewer}",delegate_token,scope,expected=403)
    call("hms/user-grant", delegate_token, scope, {**grant, "hotel_id": "ALL"}, expected=403)
    call("hms/user-grant", delegate_token, scope, {**grant, "user_id": delegate}, expected=403)
    call("hms/user-grant", delegate_token, scope, grant,expected=403)
    demo.manage_access("user-grant",grant)

    all_hotels = {**grant, "hotel_id": "ALL", "permission_code": "rates.view"}
    call("hms/user-grant", demo.platform, scope, all_hotels, management=management)
    call("hms/user-grant", demo.platform, scope, all_hotels, management=management, expected=409)
    assert call("hms/context", viewer_token, scope)["permissions"].get("rates.update")
    addis_context = call("hms/context", viewer_token, addis)
    assert not addis_context["permissions"].get("rates.update")
    assert addis_context["permissions"].get("rates.view")
    grants = demo.manage_access(f"user-access?user_id={viewer}",None)["grants"]
    granted = find_row(grants, "permission_code", "rates.update")
    revoke = {
        "id": granted["id"], "reason": "Regression: revoke tariffs", "expected_version": granted["version"],
    }
    call("hms/user-grant-revoke", delegate_token, scope, revoke, expected=403)
    call("hms/user-delegation", demo.platform, scope, {**rule, "action": "revoke"}, management=management)
    demo.manage_access("user-grant-revoke", {**revoke, "expected_version": ""}, expected=400)
    demo.manage_access("user-grant-revoke", {**revoke, "expected_version": "bad"}, expected=400)
    demo.manage_access("user-grant-revoke", {**revoke, "expected_version": granted["version"] + 1}, expected=409)
    with ThreadPoolExecutor(max_workers=2) as executor:
        attempts = [executor.submit(
            demo.manage_access, "user-grant-revoke", revoke, expected=(200, 409),
        ) for _ in range(2)]
        assert sum(attempt.result().get("ok", False) for attempt in attempts) == 1
    demo.manage_access("user-grant-revoke",revoke,expected=409)
    assert not call("hms/context", viewer_token, scope)["permissions"].get("rates.update")
    assert call("hms/context", viewer_token, scope)["permissions"].get("rates.view")
    audit = find_row(demo.manage_access("audit",None), "action","mgmt:user-grant-revoke")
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
    demo.manage_access("member",{"id": second_owner, "active": False})
    assert find_row(demo.settings()["members"], "id", second_owner)["can_change_status"]
    call("hms/member", demo.owner, scope, {"id": second_owner, "active": True}, expected=403)
    demo.manage_access("member", {"id": second_owner, "active": True})
    staff_status = {"id": manager, "active": False}
    demo.manage_access("member",staff_status)
    assert find_row(demo.settings()["members"], "id", manager)["can_change_status"]
    demo.manage_access("member",{**staff_status, "active": True})

    hotel_code = f"OWNER_{demo.tag.upper()}"
    call("platform/branches", demo.platform, payload=dict(tenant_id=scope[0], name="Owner lifecycle hotel", code=hotel_code, tax_rate="0"))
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
    call("hms/hotel", demo.platform, retirement_scope, retire_hotel, expected=403, management=retirement_session)
    retirement_session = call("platform/enter-workspace", demo.platform, payload={
        "tenant_id": scope[0], "hotel_id": hotel,
    })["management_token"]
    call("hms/hotel", demo.platform, retirement_scope, retire_hotel, management=retirement_session)
    call("platform/exit-workspace", demo.platform, payload={"management_token": retirement_session})
    demo.manage_access("member",{"id":primary_owner,"active":False},expected=409)
    call("hms/revoke", demo.owner, scope, {"id": primary_assignment["id"]}, expected=403)
    demo.manage_access("revoke", {"id": primary_assignment["id"]}, expected=409)
    demo.manage_access("revoke", {"id": scoped_owner["id"]})

    audit_rows = call("hms/audit", demo.owner, scope)
    for assignment, action, hotel_id in (
        (primary_assignment, "mgmt:assignment", ""),
        (scoped_owner, "mgmt:revoke", hotel),
    ):
        demo.sql(f"""DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM audit_logs
            WHERE action='{action}' AND target='{assignment["id"]}' AND coalesce(hotel_id::text,'')='{hotel_id}'
            AND detail->'after'->>'user_id'='{assignment["after"]["user_id"]}')
            THEN RAISE EXCEPTION 'Missing platform assignment audit'; END IF; END $$;""")
    assert all(row["mode"] == "member" and not row["action"].startswith("mgmt:") for row in audit_rows)


def access(demo):
    check_monitoring_owner(demo)
    target_user, sibling_member = check_hotel_scope(demo)
    assigner = check_role_delegation(demo, target_user, sibling_member)
    check_user_grants(demo, assigner, sibling_member)


def management(demo):
    call = demo.call
    owner, scope = demo.monitoring_workspace
    payload = {"tenant_id":scope[0], "hotel_id":scope[1]}
    opened = call("platform/enter-workspace", demo.platform, payload=payload)
    assert "reason" not in opened and "management_session" not in opened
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

    guest = managed("guests", {"phone": test_phone(), "name": "Management guest"})["id"]
    departure = (date.fromisoformat(business_date) + timedelta(days=1)).isoformat()
    managed("reservations", {"room_id": room, "guest_id": guest, "arrival": business_date, "departure": departure})

    # Inactive hotels remain enterable for reactivation, but bookings are blocked.
    managed("hotel", {"name": "Second property", "code": f"P{demo.tag[:4].upper()}"}, expected=403)
    # The platform excludes smoke-test businesses from real branch registration.
    demo.sql(f"INSERT INTO hotels(tenant_id,name,code) VALUES ('{scope[0]}','Second property','P{demo.tag[:4].upper()}')")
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
    second_guest = managed_second("guests", {"phone": test_phone(), "name": "Inactive guest"})["id"]
    managed("context",expected=403)
    # A delayed exit from a previous tab must not clear the current hotel.
    call("platform/exit-workspace", demo.platform, payload={"management_token":token})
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
    managed_second("context",expected=403)
    token = call("platform/enter-workspace",demo.platform,payload=payload)["management_token"]
    managed("hotel", {"id": second["id"], "name": "Out-of-scope rename"}, expected=403)
    assert all(row["id"] != second_guest for row in managed("guests"))
    managed("guests", {"id": second_guest, "name": "Out-of-scope edit"}, expected=403)
    audit_rows = managed("audit")
    assert audit_rows and all(row["hotel_id"] == scope[1] for row in audit_rows)
    assert any(row["action"]=="mgmt:rooms" for row in audit_rows)
    for path in ("hms/audit", "hms/audit?mode=platform_management"):
        owner_rows = call(path, owner, scope)
        assert all(r["mode"] == "member" and not r["action"].startswith(("management.", "mgmt:", "tenant.")) for r in owner_rows)
    today = date.today()
    report = call(f"hms/reports?type=staff&from={today-timedelta(days=1)}&to={today+timedelta(days=1)}", owner, scope)
    assert all(not r["action"].startswith(("management.", "mgmt:", "tenant.")) for r in report)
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


def historical_property(demo, days=3):
    # Use a new property for date-closing tests. Never change a pre-existing hotel's date.
    code = "H" + uuid4().hex[:8].upper()
    demo.call("platform/branches", demo.platform, payload=dict(tenant_id=demo.jigjiga[0], name="Audit "+code, code=code, tax_rate="15"))
    tenants = demo.call("workspaces", demo.owner)["tenants"]
    hotel = find_row(find_row(tenants, "id", demo.jigjiga[0])["hotels"], "code", code)
    scope = (demo.jigjiga[0], hotel["id"])
    current = demo.call("hms/context", demo.owner, scope)["info"]["business_date"]
    demo.call("hms/night-audit", demo.owner, scope, {"date": current}, expected=409)
    demo.sql(f"UPDATE hotels SET business_date=business_date-{int(days)} WHERE id='{scope[1]}'::uuid AND code='{code}'")
    return scope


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
    type_data = {"name": type_name, "rate": "1250.50", "capacity": 2}
    for invalid in ("123456", "sgl001", "AAA11", "AB12CD"):
        call("hms/room-types", owner, scope, {**type_data, "type_code": invalid}, expected=400)
    call("hms/room-types", owner, scope, type_data)
    saved = find_row(call("hms/room-types", owner, scope), "name", type_name)
    assert saved["type_code"].startswith("REG") and saved["type_code"][3:].isdigit()
    room_type = saved["id"]
    call("hms/room-types", owner, scope, {**type_data, "name": type_name.upper()}, expected=409)
    call("hms/room-types", owner, scope, {"id":room_type, "type_code":"SGL002"}, expected=409)
    extra = {**type_data, "name": "Twin Room"}
    call("hms/room-types",owner,scope,{"rows":[extra, type_data]},expected=409)
    assert not any(t["name"]==extra["name"] for t in call("hms/room-types",owner,scope))
    call("hms/room-types",owner,scope,{"rows":[extra, {**type_data, "name":"Family Room"}]})
    types = call("hms/room-types",owner,scope)
    twin = find_row(types, "name", "Twin Room")["type_code"]
    assert twin.startswith("TWN")
    imported = {"number":"00"+demo.tag,"type_code":twin,"floor":"1"}
    call("hms/rooms",owner,scope,{"rows":[imported,dict(imported,number="Bad",type_code="ZZZ999")]},expected=409)
    assert not any(r["number"]==imported["number"] for r in call("hms/rooms",owner,scope))
    call("hms/rooms",owner,scope,{"rows":[imported,dict(imported,number="01"+demo.tag,type_code=saved["type_code"],floor="2")]})
    for item in call("hms/rooms",owner,scope):
        if item["number"] in (imported["number"],"01"+demo.tag):
            call("hms/rooms",owner,scope,{"id":item["id"],"active":False})
    call("hms/rooms", owner, scope, {"number": room_number, "type_id": room_type, "floor": "9"})
    room = find_row(call("hms/rooms", owner, scope), "number", room_number)["id"]
    guest = call("hms/guests", owner, scope, {"phone": test_phone(), "name": f"Stay guest {demo.tag}"})["id"]

    availability = f"hms/available-rooms?arrival={arrival}&departure={departure}"
    assert any(row["id"] == room for row in call(availability, owner, scope))
    booking = {"room_id": room, "guest_id": guest, "arrival": arrival, "departure": departure}
    reservation = call("hms/reservations", owner, scope, booking)["id"]
    call("hms/reservations", owner, scope, booking, expected=409)
    assert all(row["id"] != room for row in call(availability, owner, scope))
    folio = find_row(call("hms/reservations", owner, scope), "id", reservation)["folio_id"]
    check_settlement(demo, reservation, folio)
    assert any(row["id"] == room for row in call(availability, owner, scope))

    tasks = call("hms/housekeeping", owner, scope)
    task = find_row(tasks, "room", room_number)["id"]
    call("hms/housekeeping", owner, scope, {"id": task, "status": "IN_PROGRESS"})
    call("hms/housekeeping", owner, scope, {"id": task, "status": "DONE"})

    cancelled_room_number = f"8{demo.tag}"
    call("hms/rooms", owner, scope, {"number": cancelled_room_number, "type_id": room_type, "floor": "8"})
    cancelled_room = find_row(call("hms/rooms", owner, scope), "number", cancelled_room_number)["id"]
    cancelled_guest = call("hms/guests", owner, scope, {"phone": test_phone(), "name": f"Cancelled guest {demo.tag}"})["id"]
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
    addis = historical_property(demo)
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
    advance = dict(base, description="Advance", reference=f"ADV-{demo.tag}", amount="3000.25",
                   allow_credit=True, received=True, expected_balance=0)
    call("hms/payment", owner, scope, advance, expected=409)
    current = find_row(call("hms/reservations", owner, scope), "id", reservation)
    room = find_row(call("hms/rooms", owner, scope), "number", current["room"])
    assert current["arrival"] in room["reserved_dates"]
    call("hms/check-in", owner, scope, {"id": reservation})
    review = call("hms/checkout-review?id=" + reservation, owner, scope)
    for choice in ("later", "waive"):
        call("hms/check-out", demo.desk, scope, dict(id=reservation, folio_id=folio,
             expected_date=current["arrival"], expected_departure=current["departure"],
             settlement=choice, expected_balance=review["balance"], reason="Unauthorized"), expected=403)
    future = current["departure"]
    until = (date.fromisoformat(future) + timedelta(days=1)).isoformat()
    assert all(r["id"] != room["id"] for r in call(
        f"hms/available-rooms?arrival={future}&departure={until}", owner, scope))
    guest_id = find_row(call("hms/guests", owner, scope), "name", current["guest"])["id"]
    call("hms/reservations", owner, scope, {
        "guest_id": guest_id, "room_id": room["id"], "arrival": future, "departure": until
    }, expected=409)
    call("hms/check-out", owner, scope, {"id": reservation}, expected=409)
    call("hms/payment", owner, scope, {
        **base, "description": "Overpay", "amount": "99999.00", "reference": f"OVER-{demo.tag}",
    }, expected=409)
    payment = {**base, "description": "Stay payment", "amount": "1250.50", "reference": f"STAY-{demo.tag}"}
    call("hms/payment", owner, scope, payment)
    call("hms/payment", owner, scope, payment, expected=409)
    call("hms/payment", owner, scope, dict(advance, received=False), expected=400)
    call("hms/payment", owner, scope, advance)
    assert balance() == Decimal("-3000.25")
    call("hms/payment", owner, scope, dict(advance, reference=f"STALE-{demo.tag}"), expected=409)
    call("hms/payment", owner, scope, dict(advance, expected_balance=-3000.25,
         reference=f"MORE-{demo.tag}", amount="0.75"))
    assert balance() == -3001
    assert find_row(call("hms/reservations", owner, scope), "id", reservation)["status"] == "CHECKED_IN"
    call("hms/charge", owner, scope, dict(id=folio, category="FOOD", description="Meal",
         reference=f"MEAL-{demo.tag}", amount="1.00"))
    assert balance() == -3000
    call("hms/refund-credit", owner, scope, {"id": folio, "description": "Return unused advance"})
    assert balance() == 0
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
    call("hms/check-out", owner, scope, {"id": reservation}, expected=409)
    call("hms/check-out", owner, scope, {"id": reservation, "expected_departure": current["departure"], "reason": "Guest leaving early"})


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
    def configure(op, branch, payload=None, expected=200):
        token=call("platform/enter-workspace",platform,payload={"tenant_id":branch[0],"hotel_id":branch[1]})["management_token"]
        return call("hms/"+op,platform,branch,payload,expected=expected,management=token)
    for op in ("menu","module","branch-module"):
        call("hms/"+op,owner,scope,{},expected=403)
    entitlement = {"tenant_id": scope[0], "code": "HOUSEKEEPING"}
    status = {"code": "HOUSEKEEPING", "enabled": True}
    business = call("platform/business-detail", platform, payload={"id": scope[0]})
    assert find_row(business["modules"], "code", "HOUSEKEEPING")["entitled"]

    # Pending cleaning work must block disable and entitlement revoke.
    configure("module", scope, status)
    configure("module", scope, {"code":"HOUSEKEEPING"}, expected=400)
    configure("module", scope, dict(status, enabled=False, expected_enabled=False), expected=409)
    check_module_registry(demo)
    addis = demo.hotels["ADD"]
    off = dict(status, hotel_id=addis[1], enabled=False, expected_enabled=True)
    configure("branch-module", scope, off, expected=403)
    call("hms/branch-module", demo.desk, scope, dict(off, hotel_id=scope[1]), expected=403)
    configure("branch-module", addis, dict(off, code="PMS"), expected=400)
    configure("branch-module", addis, off)
    configure("branch-module", addis, off, expected=409)
    call("hms/housekeeping", owner, addis, expected=403)
    assert not call("hms/context", owner, addis)["info"]["housekeeping_enabled"]
    assert call("hms/context", owner, scope)["info"]["housekeeping_enabled"]
    mod = find_row(configure("settings", addis)["modules"], "code", "HOUSEKEEPING")
    assert mod["enabled"] and mod["branch_off"] and mod["branch_supported"]
    configure("branch-module", addis, dict(off, enabled=True, expected_enabled=False))
    call("hms/housekeeping", owner, addis)
    open_tasks = [task for task in call("hms/housekeeping", owner, scope) if task.get("status") != "DONE"]
    if not open_tasks:
        context = call("hms/context", owner, scope)
        arrival = context["info"]["business_date"]
        departure = (date.fromisoformat(arrival) + timedelta(days=1)).isoformat()
        room = call("hms/available-rooms?arrival=%s&departure=%s" % (arrival, departure), owner, scope)[0]
        guest = call("hms/guests", owner, scope, {"phone": test_phone(), "name": f"HK pending {demo.tag}"})["id"]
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
        call("hms/check-out", owner, scope, {"id": reservation, "expected_departure": departure, "reason": "Guest departing early"})
        open_tasks = [task for task in call("hms/housekeeping", owner, scope) if task.get("status") != "DONE"]
    assert open_tasks, "expected open housekeeping tasks before shutdown checks"
    configure("module", scope, {**status, "enabled": False}, expected=400)
    call("platform/entitle-module", platform, payload={**entitlement, "entitled": False}, expected=400)
    _complete_open_housekeeping(demo)

    call("platform/entitle-module", platform, payload={**entitlement, "entitled": False})
    configure("module", scope, status, expected=400)
    call("platform/entitle-module", platform, payload={**entitlement, "entitled": True})
    configure("module", scope, status)
    configure("module", scope, {**status, "enabled": False})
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
    configure("module", scope, status)

    rooms_menu = {"code": "ROOMS", "title": "Room board", "sort_order": 10, "visible": True}
    # A database upgraded through migration 38 still contains the old shortcut.
    demo.sql("INSERT INTO menus(code,module_code,title,route,icon,sort_order) VALUES ('STAFF_ROLES','ADMIN','Staff & roles','/staff','users',85) ON CONFLICT DO NOTHING")
    original = configure("settings", scope)["menus"]
    for rows in [original,call("hms/context",owner,scope)["menus"]]:
        assert all(m.get("route")!="/staff" for m in rows)
        assert sum(m.get("route")=="/settings" for m in rows)==1
    assert call("hms/settings",owner,scope)["staff_directory"]["level"]=="owner"
    configure("menu",scope,dict(code="STAFF_ROLES",title="Old staff",sort_order=85,visible=True),expected=400)
    renamed = {**rooms_menu, "title": "Temporary room label"}
    hide_admin = dict(code="ADMIN", title="Administration", sort_order=90, visible=False)
    configure("menu", scope, dict(expected=original, changes=[renamed, hide_admin]), expected=400)
    assert configure("settings", scope)["menus"] == original
    draft = dict(expected=original, changes=[renamed, dict(code="RATES",title="Tariffs",sort_order=20,visible=True)])
    configure("menu", scope, draft)
    assert find_row(call("hms/context", owner, scope)["menus"], "code", "ROOMS")["title"] == renamed["title"]
    configure("menu", scope, draft, expected=409)
    configure("menu", scope, {**rooms_menu, "title": "Rooms custom", "sort_order": 15})
    assert find_row(call("hms/context", owner, scope)["menus"], "code", "ROOMS")["title"] == "Rooms custom"
    configure("menu", scope, {
        **rooms_menu, "parent_code": "TOP_LEVEL", "icon": "calendar",
        "translations": [{"locale": "am", "title": "የክፍል ሰሌዳ"}],
    })
    localized = call("hms/context", owner, scope, language="am-ET,en;q=0.5")["menus"]
    room_menu = find_row(localized, "code", "ROOMS")
    assert room_menu["title"] == "የክፍል ሰሌዳ" and room_menu["parent_code"] is None and room_menu["icon"] == "calendar"
    configure("menu", scope, {**rooms_menu, "icon": "unregistered"}, expected=400)
    configure("menu", scope, {
        **rooms_menu, "parent_code": "REGISTRY_DEFAULT", "icon": "REGISTRY_DEFAULT", "translations": [],
    })
    restored = find_row(call("hms/context", owner, scope)["menus"], "code", "ROOMS")
    assert restored["parent_code"] == "FRONT" and restored["title"] == rooms_menu["title"] and restored["icon"] == "bed"
    rates_menu = {"code": "RATES", "title": "Tariffs", "sort_order": 15, "parent_code": "FRONT", "visible": True}
    configure("menu", scope, {**rates_menu, "visible": False})
    call("hms/rates", owner, scope)
    assert all(menu["code"] != "RATES" for menu in call("hms/context", owner, scope)["menus"])
    configure("menu", scope, rates_menu)
    # Nested group under a page is rejected (sidebar is one level under top-level groups).
    configure("menu", scope, {
        "code": "FRONT", "title": "Front office", "sort_order": 20, "visible": True, "parent_code": "ROOMS",
    }, expected=400)
    # Page cannot be a parent either.
    configure("menu", scope, {
        "code": "RATES", "title": "Tariffs", "sort_order": 15, "visible": True, "parent_code": "ROOMS",
    }, expected=400)

    # Hotel-scoped menus.manage cannot change business-wide navigation.
    menu_role = demo.role("Menu jig", "menus.manage", "menus.view", "modules.manage", "modules.view", "dashboard.view")
    menu_user, menu_email = demo.member("menujig", "Menu jig")
    demo.assign(menu_user, menu_role, hotel_id=scope[1])
    menu_token = demo.login(menu_email, demo.fixture_password)
    call("hms/settings",menu_token,scope,expected=403)
    call("hms/menu",menu_token,scope,rooms_menu,expected=403)
    scoped_preview = demo.manage_access(f"user-access?user_id={menu_user}",None)["preview_ops"]
    for operation in ("POST module", "POST menu"):
        row = find_row(scoped_preview, "operation", operation)
        assert not row["allowed"] and row["reason"]

    desk_id = find_row(demo.settings()["members"], "email", "desk@demo.local")["id"]
    front = {"code": "FRONT", "title": "Front office", "sort_order": 20, "visible": True}
    configure("menu", scope, {**front, "visible": False})
    assert all(menu["code"] != "ROOMS" for menu in call("hms/context", demo.desk, scope)["menus"])
    preview = demo.manage_access(f"user-access?user_id={desk_id}",None)
    assert find_row(preview["preview_menus"], "code", "ROOMS")["status"] == "hidden"
    configure("menu", scope, front)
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
    rate(60, creator, rate="0", approve_zero=True, expected=403)
    rate(60, rate="0", expected=400)
    rate(60, rate="0", approve_zero=True, effective_to=day(62), expected=400)
    rate(60, rate="0", approve_zero=True)
    assert recorded(from_offset=60)[day(60)]["rate"] == 0
    toggle = dict(code="SPECIAL_PRICING", hotel_id=scope[1], enabled=False, expected_enabled=True)
    call("hms/branch-module", owner, scope, toggle, expected=403)
    demo.manage_access("branch-module", toggle)
    assert not recorded(from_offset=60)
    availability = f"hms/available-rooms?arrival={day(60)}&departure={day(61)}"
    ordinary = find_row(call(availability, owner, scope), "type_id", standard)
    assert ordinary["stay_total"] == ordinary["rate"] > 0
    rate(61, expected=403)
    assert not call("hms/context", owner, scope)["permissions"].get("rates.view")
    assert call("hms/context", owner, demo.hotels["ADD"])["permissions"].get("rates.view")
    demo.manage_access("branch-module", dict(toggle, enabled=True, expected_enabled=False))
    assert recorded(from_offset=60)[day(60)]["rate"] == 0
    assert find_row(call(availability, owner, scope), "type_id", standard)["stay_total"] == 0
    assert any(r["stay_date"] == day(60) for r in call(f"hms/rates?from={day(0)}&days=366", owner, scope))
    call("hms/rates?days=367", owner, scope, expected=400)
    assert upload(tariff_csv(("JIG", standard, "0", "ETB", day(61), "")))["errors"]
    call("hms/room-types", owner, scope, dict(name="Zero base", rate="0", capacity=2), expected=400)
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
    owner, scope = demo.owner, historical_property(demo)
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
    guest_id = call("hms/guests", owner, scope, {"phone": test_phone(), "name": "Tariff snapshot guest"})["id"]

    # Seed prices that already existed on the historical nights. New writes must reject past dates.
    demo.sql(f"""INSERT INTO rate_calendar(tenant_id,hotel_id,type_id,stay_date,rate) VALUES
        ('{scope[0]}','{scope[1]}','{type_id}','{arrival}',2600),
        ('{scope[0]}','{scope[1]}','{type_id}','{next_night}',2700)""")
    call("hms/rates", owner, scope, {"type_id":type_id,"stay_date":arrival,"rate":"2900",
         "reason":"No retroactive repricing"}, expected=409)

    def book(number, start):
        booking = call("hms/reservations", owner, scope, {
            "room_id": find_row(rooms, "number", number)["id"], "guest_id": guest_id,
            "arrival": start, "departure": departure,
        })
        return find_row(call("hms/reservations", owner, scope), "id", booking["id"])

    booked = book(room_numbers[0], arrival)
    call("hms/check-in", owner, scope, {"id": booked["id"]})
    # Simulate a changed source calendar while keeping locked guest snapshots.
    demo.sql(f"""UPDATE rate_calendar SET retired_at=now() WHERE hotel_id='{scope[1]}' AND type_id='{type_id}'""")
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
    preview = demo.manage_access(f"user-access?user_id={staff}",None)["preview_ops"]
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

    management = demo.access_manager = open_management(scope)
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
    management = demo.access_manager = open_management(scope)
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


def extensions(demo):
    call, owner, scope = demo.call, demo.owner, historical_property(demo, days=2)
    day = date.fromisoformat(call("hms/context", owner, scope)["info"]["business_date"])
    def when(n):
        return (day + timedelta(days=n)).isoformat()
    def post(op, body, status=200):
        return call("hms/" + op, owner, scope, body, expected=status)
    name = "Extension " + demo.tag
    post("room-types", {"name": name, "rate": "2000", "capacity": 2})
    tid = find_row(call("hms/room-types", owner, scope), "name", name)["id"]
    post("rooms", {"type_id": tid, "number": demo.tag})
    room = find_row(call("hms/rooms", owner, scope), "number", demo.tag)["id"]
    guest = post("guests", {"phone": test_phone(), "name": name})["id"]
    booking = dict(room_id=room, guest_id=guest, arrival=when(0), departure=when(1))
    post("reservations", dict(booking, occupants=3), 409)
    post("reservations", dict(booking, occupants=0), 400)
    for change in (dict(occupants=1.5), dict(room_id=""), dict(arrival="invalid"),
                   dict(departure=when(0)), dict(departure=when(367))):
        post("reservations", dict(booking, **change), 400)
    post("reservations", dict(booking, expected_total="1999.99"), 409)
    rid = post("reservations", dict(booking, occupants=2, daily_review=True, expected_total="2000.00"))["id"]
    other = post("reservations", dict(booking, arrival=when(3), departure=when(4)))["id"]
    post("check-in", {"id": rid})
    row = find_row(call("hms/reservations", owner, scope), "id", rid)
    assert row["occupants"] == 2 and row["daily_review"]
    def quote(n, status=200):
        return call(f"hms/extension-quote?id={rid}&previous_departure={when(1)}&departure={when(n)}",
                    owner, scope, expected=status)
    quote(4, 409)
    quote(1, 400)
    stale = quote(3)
    assert Decimal(stale["due_now"]) == 0
    post("rates", {"type_id": tid, "stay_date": when(2), "rate": "2400", "reason": "Weekend"})
    body = dict(id=rid, previous_departure=when(1), departure=when(3), request_id=str(uuid4()), quote=stale)
    post("extend-stay", body, 409)
    post("night-audit", {"date": when(0)})
    body["quote"] = quote(3)
    assert Decimal(body["quote"]["total"]) == 4400 and Decimal(body["quote"]["due_now"]) == 2000
    post("extend-stay", body)
    assert post("extend-stay", body)["idempotent"]
    post("extend-stay", dict(body, request_id=str(uuid4())), 409)
    updated = find_row(call("hms/reservations", owner, scope), "id", rid)
    assert updated["departure"] == when(3) and updated["folio_id"] == row["folio_id"]
    entries = call("hms/folio-entries", owner, scope)
    assert sorted(e["amount"] for e in entries if e["folio_id"] == row["folio_id"]) == [2000, 2000]
    assert find_row(call("hms/reservations", owner, scope), "id", other)["status"] == "CONFIRMED"


def operational_dates(demo):
    scope = historical_property(demo, days=14)
    def hotel(op, body=None, status=200):
        return demo.call("hms/" + op, demo.owner, scope, body, expected=status)
    info = hotel("context")["info"]
    today = date.fromisoformat(info["hotel_today"])
    def day(offset):
        return (today + timedelta(days=offset)).isoformat()
    hotel("room-types", dict(name="Standard", rate="2500", capacity=2))
    tid = hotel("room-types")[0]["id"]
    hotel("rooms", dict(type_id=tid, number="101"))
    room = hotel("rooms")[0]
    assert room["calendar_start"] == day(0)
    hotel("rates",dict(type_id=tid,stay_date=day(-1),rate="2000",reason="Past price"),409)
    hotel("rates",dict(type_id=tid,stay_date=day(20),rate="2750",reason="Calendar test"))
    assert hotel("rates")[0]["stay_date"] == day(20)
    guest = hotel("guests", dict(phone=test_phone(), name="Test arrival"))["id"]
    base = dict(room_id=room["id"], guest_id=guest)
    rid = hotel("reservations", dict(base, arrival=day(0), departure=day(1)))["id"]
    future = hotel("reservations", dict(base, arrival=day(1), departure=day(2)))["id"]
    assert hotel("rooms")[0]["occupancy"] == "RESERVED"
    hotel("check-in", dict(id=future), 409)
    hotel("check-in", dict(id=rid))
    hotel("check-in", dict(id=rid), 409)
    assert hotel("context")["info"]["business_date"] == day(-14)
    assert hotel("rooms")[0]["occupancy"] == "OCCUPIED"
    entries = hotel("folio-entries")
    assert len(entries) == 1 and entries[0]["business_date"] == day(0) and entries[0]["amount"] == 2500
    assert hotel("empty-days")["count"] == 14
    fid = entries[0]["folio_id"]
    hotel("charge", dict(id=fid, category="FOOD", amount="100", description="Meal", reference="MEAL", apply_tax=True))
    hotel("reverse", dict(id=find_row(hotel("folio-entries"),"reference","MEAL")["id"], description="Cancelled meal"))
    assert all(e["business_date"] == day(0) for e in hotel("folio-entries"))
    amount = find_row(hotel("folios"),"id",fid)["balance"]
    hotel("check-out", dict(id=rid,expected_departure=day(1),expected_date=day(0),reason="Early exit",
        collect_payment=True,received=True,folio_id=fid,amount=str(amount),category="CASH"))
    assert find_row(hotel("reservations"),"id",rid)["checkout_on"] == day(0)
    assert all(e["business_date"] == day(0) for e in hotel("folio-entries"))
    assert hotel("dashboard")["collections"] == 0
    empty = hotel("empty-days")
    hotel("close-empty-days", dict(empty, confirm=True))
    assert hotel("dashboard")["collections"] == amount
    assert len([e for e in hotel("folio-entries") if e["category"]=="ROOM"]) == 1
    for status in ["IN_PROGRESS","DONE"]:
        hotel("housekeeping", dict(id=hotel("housekeeping")[0]["id"],status=status))


def flexible_stays(demo):
    scope = historical_property(demo, days=3)
    def hotel(op, body=None, status=200):
        return demo.call("hms/" + op, demo.owner, scope, body, expected=status)
    start = date.fromisoformat(hotel("context")["info"]["business_date"])
    def day(n):
        return (start + timedelta(days=n)).isoformat()
    hotel("room-types", dict(name="Double", rate="900", capacity=2))
    hotel("rooms", dict(type_id=hotel("room-types")[0]["id"], number="203"))
    guest = hotel("guests", dict(phone=test_phone(), name="Flexible guest"))["id"]
    base = dict(guest_id=guest, room_id=hotel("rooms")[0]["id"])
    rid = hotel("reservations", dict(base, arrival=day(0), departure=day(1), flexible=True))["id"]
    other = hotel("reservations", dict(base, arrival=day(2), departure=day(4)))["id"]
    assert "business date" in hotel("check-in", dict(id=other), 409)["error"]
    assert not hotel("folio-entries")
    hotel("check-in", dict(id=rid))
    assert "confirmed" in hotel("check-in", dict(id=rid), 409)["error"]
    def current():
        return find_row(hotel("reservations"), "id", rid)
    assert current()["flexible"] and current()["checked_in_by"]
    def report(kind, first=0, last=3, status=200):
        return hotel(f"reports?type={kind}&from={day(first)}&to={day(last)}", status=status)
    d = hotel("dashboard")
    assert d["rooms"] == d["occupied"] == d["overdue"] == 1
    assert d["clean"] == d["departures"] == 0
    assert d["revenue"] == d["outstanding"] == 900 and d["collections"] == 0
    report("finance", 2, 0, 400)
    report("finance", 0, 366, 400)
    report("unknown", status=400)
    assert report("balances")[0]["balance"] == 900
    today_range = f"from={day(3)}&to={day(3)}"
    activity = today_range + "&basis=activity"
    assert hotel("dashboard?" + today_range)["revenue"] == 0
    assert hotel("dashboard?" + activity)["revenue"] == 900
    assert hotel("reports?type=finance&" + activity)[0]["day"] == day(3)
    assert hotel("reports?type=balances&" + activity)[0]["movement"] == 900
    assert not hotel("reports?type=adjustments&" + activity)
    hotel(f"dashboard?from={day(3)}&to={day(0)}", status=400)
    hotel("dashboard?period=all&" + activity, status=400)
    hotel("reports?type=finance&basis=bad&" + today_range, status=400)
    assert report("stays")[0]["guest"] == "Flexible guest"
    assert hotel("empty-days")["charges"] == []  # Arrival already posted.
    assert hotel("empty-days")["posted"] == [dict(id=rid, business_date=day(0), amount=900)]
    hotel("night-audit", dict(date=day(0)))
    closed = hotel("night-audit")[0]
    assert closed["business_date"] == day(0)
    assert closed["rooms"] == [dict(room="203", guest="Flexible guest", amount=900, reference=current()["reference"])]
    assert hotel("empty-days")["posted"] == []
    assert hotel("empty-days")["charges"] == [dict(room="203", renewal=True, amount=900)]
    hotel("night-audit", dict(date=day(1)))
    hotel("night-audit", dict(date=day(1)), 409)
    assert current()["departure"] == day(2)
    history = hotel("stay-history?id=" + rid)
    assert len(history) == 1 and history[0]["automatic"] and history[0]["actor"]
    assert not demo.call("hms/stay-history?id=" + rid, demo.owner, demo.jigjiga)
    hotel("night-audit", dict(date=day(2)), 409)
    assert current()["departure"] == day(2) and len(hotel("folio-entries")) == 2
    hotel("cancel", dict(id=other))
    hotel("stay-type", dict(id=rid, departure=day(1), flexible=False), 409)
    hotel("stay-type", dict(id=rid, departure=day(2), flexible=False))
    hotel("night-audit", dict(date=day(2)), 409)
    hotel("stay-type", dict(id=rid, departure=day(2), flexible=True))
    hotel("night-audit", dict(date=day(2)))
    assert len(hotel("folio-entries")) == 3
    hotel("payment", dict(id=current()["folio_id"], category="CASH", amount="2700", description="Paid"))
    hotel("check-out", dict(id=rid))
    assert current()["checkout_on"] == day(3) and current()["checked_out_by"]
    assert report("payments")[0]["cash"] == 2700
    all_time = hotel("dashboard?period=all&basis=activity")
    assert all_time["collections"] == all_time["revenue"] == 2700
    assert hotel("dashboard?" + activity)["collections"] == 2700
    assert hotel("reports?type=payments&" + activity)[0]["cash"] == 2700
    assert hotel("reports?type=finance&" + activity + "&export=Excel")[0]["collected"] == 2700
    assert sum(row["charges"] for row in report("finance")) == 2700
    assert report("balances", 1, 2)[0]["opening"] == 900
    assert not report("balances")
    assert report("stays")[0]["nights"] == 3
    assert [r["occupied"] for r in report("occupancy")] == [0,1,1,1]
    assert report("housekeeping", 0, 7)[0]["pending"] == 1
    assert any(r["action"]=="check-out" for r in report("staff",0,7))
    assert hotel("dashboard")["blocked"] == 1
    hotel("stay-type", dict(id=rid, departure=day(3), flexible=False), 409)
    assert all(e["actor"] for e in hotel("folio-entries"))
    task = hotel("housekeeping")[0]["id"]
    for status in ["IN_PROGRESS", "DONE"]:
        hotel("housekeeping", dict(id=task, status=status))


def long_stay(demo):
    scope = historical_property(demo, days=35)
    def hotel(op, body=None, status=200):
        return demo.call("hms/" + op, demo.owner, scope, body, expected=status)
    start = date.fromisoformat(hotel("context")["info"]["business_date"])
    def day(n):
        return (start + timedelta(days=n)).isoformat()
    hotel("room-types", {"name": "Monthly", "rate": "1200", "capacity": 2})
    hotel("rooms", {"type_id": hotel("room-types")[0]["id"], "number": "201"})
    room = hotel("rooms")[0]["id"]
    guest = hotel("guests", {"phone": test_phone(), "name": "Monthly guest"})["id"]
    rid = hotel("reservations", dict(guest_id=guest, room_id=room, arrival=day(0),
                                      departure=day(1), daily_review=True))["id"]
    hotel("check-in", {"id": rid})
    fid = hotel("folios")[0]["id"]
    for n in range(31):
        if n:
            hotel("night-audit", {"date": day(n)}, 409)
            assert not hotel(f"available-rooms?arrival={day(n)}&departure={day(n+1)}")
            quote = hotel(f"extension-quote?id={rid}&previous_departure={day(n)}&departure={day(n+1)}")
            payload = dict(id=rid, previous_departure=day(n), departure=day(n+1),
                           quote=quote, request_id=str(uuid4()))
            hotel("extend-stay", payload)
            assert hotel("extend-stay", payload)["idempotent"]
        hotel("payment", dict(id=fid, amount="1200", category="CASH",
              description="Daily settlement", reference=f"PAY-{n}"))
        hotel("night-audit", {"date": day(n)})
    entries = hotel("folio-entries?folio_id=" + fid)
    assert sorted(e["business_date"] for e in entries if e["category"] == "ROOM") == [day(i) for i in range(31)]
    assert len(entries) == 62 and hotel("folios")[0]["balance"] == 0
    hotel("check-out", {"id": rid})
    assert hotel("rooms")[0]["housekeeping"] == "DIRTY"
    nights = hotel("room-calendar")
    last = find_row(nights, "day", day(30))
    assert last["closed"] and last["room_id"] == room and last["guest"] == "Monthly guest"
    assert last["agreed"] == last["posted"] == 1200 and last["checkout_on"] == day(31)
    assert not find_row(nights, "day", day(31))["room_id"]
    assert hotel(f"available-rooms?arrival={day(31)}&departure={day(32)}")[0]["id"] == room


def ledger(demo):
    call, owner, scope = demo.call, demo.owner, historical_property(demo)
    def post(op, body, status=200):
        return call("hms/" + op, owner, scope, body, expected=status)
    post("hotel", {"id": scope[1], "tax_rate": "10"})
    post("room-types", {"name": "Standard", "rate": "100", "capacity": 2})
    tid = call("hms/room-types", owner, scope)[0]["id"]
    post("rooms", {"type_id": tid, "number": "101"})
    room = call("hms/rooms", owner, scope)[0]["id"]
    guest = post("guests", {"phone": test_phone(), "name": "Ledger test"})["id"]
    day = date.fromisoformat(call("hms/context", owner, scope)["info"]["business_date"])
    rid = post("reservations", dict(room_id=room, guest_id=guest, arrival=str(day),
        departure=str(day + timedelta(days=1))))["id"]
    post("check-in", {"id": rid})
    fid = call("hms/folios", owner, scope)[0]["id"]
    charge = dict(id=fid, description="Service", category="FOOD", amount="10")
    post("charge", dict(charge, reference="ABC-TAX"))
    post("charge", dict(charge, reference="ABC", apply_tax=True), 409)
    post("charge", dict(charge, reference="XYZ", apply_tax=True))
    assert call("hms/folios", owner, scope)[0]["balance"] == 121
    demo.sql(f"""INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
        SELECT tenant_id,hotel_id,folio_id,'CHARGE','FOOD','Fixture',1,business_date,'LOAD-'||n,created_by
        FROM folio_entries CROSS JOIN generate_series(1,2001) n WHERE folio_id='{fid}' AND category='ROOM';
        INSERT INTO guests(tenant_id,hotel_id,name)
        SELECT '{scope[0]}','{scope[1]}','Guest '||n FROM generate_series(1,501) n""")
    detail = call("hms/folio-entries?folio_id=" + fid, owner, scope)
    cash = dict(id=fid, category="CASH", description="Cash payment", amount="10", reference="  ")
    post("payment", dict(cash, category="UNSUPPORTED"), 400)
    post("payment", cash)
    receipt = find_row(call("hms/folio-entries?folio_id=" + fid, owner, scope), "kind", "PAYMENT")
    assert receipt["reference"].startswith("CASH-")
    for method in ("BANK", "MOBILE_MANUAL"):
        post("payment", dict(cash, category=method, description="Manual payment", reference=method))
        entry = find_row(call("hms/folio-entries?folio_id=" + fid, owner, scope), "reference", method)
        assert entry["category"] == method
    assert len(detail) == 2005 and sum(row["amount"] for row in detail) == 2122
    assert call("hms/folio-entries?folio_id=" + fid, owner, demo.jigjiga) == []
    assert len(call("hms/guests", owner, scope)) == 500
    assert any(row["id"] == guest for row in call("hms/guests?offset=500", owner, scope))


def checkout_review(demo):
    for method in ("CASH", "BANK", "MOBILE_MANUAL"):
        checkout_with_payment(demo, method)

    # Two nights stayed, but only the arrival night has been posted.
    scope = historical_property(demo, days=2)
    def hotel(op, body=None, status=200):
        return demo.call("hms/" + op, demo.owner, scope, body, expected=status)
    info = hotel("context")["info"]
    start, end = info["business_date"], info["hotel_today"]
    hotel("room-types", dict(name="Standard", rate="1500", capacity=2))
    guest = hotel("guests", dict(phone=test_phone(), name="Paid guest"))["id"]
    for number, paid in (("102", 1500), ("103", 3000), ("104", 3250)):
        hotel("rooms", dict(type_id=hotel("room-types")[0]["id"], number=number))
        room = find_row(hotel("rooms"), "number", number)["id"]
        rid = hotel("reservations", dict(guest_id=guest, room_id=room, arrival=start,
                                         departure=end, flexible=True))["id"]
        hotel("check-in", dict(id=rid))
        fid = find_row(hotel("reservations"), "id", rid)["folio_id"]
        hotel("payment", dict(id=fid, amount=str(paid), category="CASH", description="Paid",
                              allow_credit=paid>1500, expected_balance=1500, received=True))
        bill = find_row(hotel("folios"), "id", fid)
        assert bill["pending"] == 1500 and bill["checkout_balance"] == 3000 - paid
        refund = dict(id=fid, description="Unused credit", expected_refund=250)
        if paid == 3250:
            hotel("refund-credit", dict(refund, expected_refund=1750), 409)
            hotel("refund-credit", refund)
            paid = 3000
        elif paid == 3000:
            hotel("refund-credit", refund, 400)
        review = hotel("checkout-review?id=" + rid)
        assert float(review["pending"]) == float(review["charges"]) == 1500
        assert float(review["paid"]) == paid
        payload = dict(id=rid, folio_id=fid, expected_date=end, expected_departure=end,
                       expected_pending=review["pending"])
        hotel("check-out", dict(payload, expected_pending="0"), 409)
        if paid == 1500:
            hotel("check-out", payload, 409)
            assert len(hotel("folio-entries?folio_id=" + fid)) == 2
            payload.update(collect_payment=True, received=True, amount="1500", category="CASH")
        hotel("check-out", payload)
        hotel("check-out", payload, 409)
        bill = find_row(hotel("folios"), "id", fid)
        assert bill["closed"] and bill["charges"] == bill["paid"] == 3000
    hotel("night-audit", dict(date=start))
    assert all(b["charges"] == 3000 for b in hotel("folios"))


    # Room release and financial settlement have independent lifecycles.
    for number, mode in enumerate(("later", "waive", "refund", "credit"), 201):
        hotel("rooms", dict(type_id=hotel("room-types")[0]["id"], number=str(number)))
        room = find_row(hotel("rooms"), "number", str(number))["id"]
        current = hotel("context")["info"]["business_date"]
        rid = hotel("reservations", dict(guest_id=guest, room_id=room, arrival=current, departure=end))["id"]
        hotel("check-in", dict(id=rid))
        fid = find_row(hotel("reservations"), "id", rid)["folio_id"]
        def account():
            return find_row(hotel("folios"), "id", fid)
        credit = mode in ("refund", "credit")
        if credit:
            hotel("payment", dict(id=fid, amount="2000", category="CASH", description="Advance",
                                  allow_credit=True, expected_balance=1500, received=True))
        review = hotel("checkout-review?id=" + rid)
        assert review["manager"]
        payload = dict(id=rid, folio_id=fid, expected_date=current, expected_departure=end,
                       settlement=mode, expected_balance=review["balance"], reason="Approved adjustment",
                       confirmed_credit=credit)
        hotel("check-out", dict(payload, expected_balance="999"), 409)
        if credit:
            hotel("check-out", dict(payload, confirmed_credit=False), 400)
        else:
            payload.update(collect_payment=True, amount="500", received=True, category="CASH")
            hotel("check-out", dict(payload, reason=""), 400)
        hotel("check-out", payload)
        hotel("check-out", payload, 409)
        assert account()["status"] == "CHECKED_OUT"
        assert find_row(hotel("rooms"), "id", room)["housekeeping"] == "DIRTY"
        if mode == "later":
            assert not account()["closed"] and account()["balance"] == 1000
            assert any(r["balance"] == 1000 for r in hotel(f"reports?type=balances&from={start}&to={end}"))
            for left in (500, 0):
                hotel("payment", dict(id=fid, amount="500", category="BANK", description="Late receipt"))
                assert account()["balance"] == left
        if mode == "credit":
            assert not account()["closed"] and account()["balance"] == -500
            hotel("refund-credit", dict(id=fid, description="Guest returned", expected_refund=500))
        assert account()["closed"] and account()["balance"] == 0
        assert account()["paid"] == (500 if mode == "waive" else 1500)
    adjustments = hotel(f"reports?type=adjustments&from={start}&to={end}")
    assert sorted(r["amount"] for r in adjustments) == [250, 500, 500, 1000]


def checkout_with_payment(demo, method):
    scope = historical_property(demo, days=14)
    def hotel(op, body=None, status=200):
        return demo.call("hms/" + op, demo.owner, scope, body, expected=status)
    info = hotel("context")["info"]
    start = date.fromisoformat(info["business_date"])
    def day(n):
        return (start + timedelta(days=n)).isoformat()
    assert info["hotel_today"] == day(14)
    blank = hotel("empty-days")
    assert blank == dict(date=day(0), next=day(14), count=14)
    hotel("room-types", {"name": "Deluxe", "rate": "3500", "capacity": 2})
    hotel("rooms", {"type_id": hotel("room-types")[0]["id"], "number": "204"})
    room = hotel("rooms")[0]["id"]
    guest = hotel("guests", {"phone": test_phone(), "name": "Checkout test"})["id"]
    rid = hotel("reservations", dict(guest_id=guest, room_id=room, arrival=day(0),
                                     departure=day(3)))["id"]
    hotel("close-empty-days", dict(blank, confirm=True), 409)
    hotel("check-in", {"id": rid})
    assert hotel("empty-days")["count"] == 0
    fid = hotel("folios")[0]["id"]
    payload = dict(id=rid, folio_id=fid, collect_payment=True, received=True, expected_date=day(0),
                   expected_departure=day(3), reference="TEST-204",
                   amount="3500.00", category=method)
    for change in [dict(received=False), dict(folio_id=str(uuid4())), dict(expected_date=day(1)),
                   dict(expected_departure=day(2)), dict(amount="3400"), dict(amount="3600")]:
        hotel("check-out", dict(payload, **change), 409)
    assert hotel("folios")[0]["balance"] == 3500
    assert len(hotel("folio-entries")) == 1
    assert hotel("rooms")[0]["occupancy"] == "OCCUPIED"
    hotel("check-out", dict(payload, category="UNSUPPORTED"), 400)
    payload.pop("reference")
    hotel("check-out", payload)
    hotel("check-out", payload, 409)
    receipt = find_row(hotel("folio-entries"), "kind", "PAYMENT")
    assert receipt["reference"].startswith(method + "-") and receipt["category"] == method
    bill = hotel("folios")[0]
    assert hotel("reservations")[0]["checkout_on"] == day(0)
    assert bill["closed"] and bill["balance"] == 0 and bill["paid"] == 3500
    assert len(hotel("folio-entries")) == 2
    assert hotel("rooms")[0]["housekeeping"] == "DIRTY"
    task = hotel("housekeeping")[0]["id"]
    for status in ["IN_PROGRESS", "DONE"]:
        hotel("housekeeping", {"id": task, "status": status})
    assert hotel("rooms")[0]["housekeeping"] == "CLEAN"
    assert hotel("empty-days")["count"] == 0
    for n in range(4):
        hotel("night-audit", {"date": day(n)})
    preview = hotel("empty-days")
    assert preview["count"] == 10 and preview["next"] == day(14)
    hotel("close-empty-days", preview, 409)
    hotel("close-empty-days", dict(preview, confirm=True))
    assert hotel("context")["info"]["business_date"] == day(14)
    assert len(hotel("night-audit")) == 14 and len(hotel("folio-entries")) == 2
    hotel("close-empty-days", dict(preview, confirm=True), 409)


def countries(demo, country="ET"):
    call, admin = demo.call, demo.platform
    currency, zone, other = ("ETB", "Africa/Addis_Ababa", "SO") if country=="ET" else ("USD","Africa/Mogadishu","ET")
    overview = call("platform/overview",admin)
    assert overview["defaults"] == {"currency":currency, "timezone":zone}
    assert all("country" not in row for row in overview["businesses"])
    call("platform/countries",admin,expected=404)
    call("platform/overview?country="+other,admin,expected=403)
    call("platform/tenants?country="+other,admin,expected=403)
    form=dict(tax_rate="4.50", name="Local owner",email=f"local-{demo.tag}@demo.local",password=demo.fixture_password,
              tenant_name="Local group",hotel_name="Local property",code="SMOKE_LOCAL_"+demo.tag.upper())
    call("platform/tenants",admin,payload=dict(form,country=other),expected=403)
    for invalid in [dict(currency="ZZZ"),dict(timezone="Invalid"),dict(tax_rate="101")]:
        call("platform/tenants",admin,payload={**form,**invalid},expected=400)
    result=call("platform/tenants",admin,payload=form)
    scope=result["id"],result["hotel_id"]
    owner=demo.login(form["email"],demo.fixture_password)
    info=call("hms/context",owner,scope)["info"]
    assert info["currency"]==currency and info["timezone"]==zone and float(info["tax_rate"])==4.5
    call("hms/context",owner,demo.jigjiga,expected=403)
    call("hms/context",demo.owner,scope,expected=403)
    call("platform/status",admin,payload=dict(id=scope[0],country=other,active=False),expected=403)
    assert find_row(call("platform/overview",admin)["businesses"],"id",scope[0])["active"]


def branch_roles(demo):
    tenant, hotel = demo.jigjiga
    manage = demo.manage_access
    first, _ = demo.member("batch-one", "One")
    second, _ = demo.member("batch-two", "Two")
    role_id = demo.role("Branch reception", "dashboard.view")
    settings = manage("settings", None)
    role = find_row(settings["roles"], "id", role_id)
    assert settings["can_view_assignments"] and not role["shared"]
    batch = dict(hotel_id=hotel, role_id=role_id, title=role["title"],
                 expected_permissions=role["permissions"], expected_assignments=[],
                 add=[first, second], allow=["rooms.view"])
    manage("role-access", dict(batch, allow=["audit.view"]), expected=400)
    manage("role-access", dict(batch, hotel_id=demo.hotels["ADD"][1]), expected=403)
    manage("role-access", batch)
    manage("role-access", batch, expected=409)
    manage("role", dict(id=role_id, title=role["title"], expected_title=role["title"],
                        permissions=["dashboard.view"], expected_permissions=role["permissions"]), expected=409)
    saved = manage("settings", None)
    assert set(find_row(saved["roles"], "id", role_id)["permissions"]) == {"dashboard.view", "rooms.view"}
    links = [a for a in saved["assignments"] if a["role_id"] == role_id]
    assert {a["user_id"] for a in links} == {first, second}
    assert all(a["hotel_id"] == hotel for a in links)
    # A Team save must preserve other branches and reject stale reviews.
    other = demo.hotels["ADD"][1]
    change = dict(role_id=role_id, title=role["title"], permissions=["dashboard.view", "rooms.view"])
    edit = dict(user_id=first, hotel_id=other, expected_assignments=[], changes=[change])
    manage("team-roles", edit)
    detail = demo.manage_access(f"user-access?user_id={first}&hotel_id={other}",None)
    assert not detail.get("team_history")
    assert detail["scope_hotel_id"] == other and detail["preview_readonly"]
    assert "rooms.view" in detail["effective_codes"] and not detail["finance"]["reports"]
    assert not find_row(detail["preview_ops"], "operation", "POST charge")["allowed"]
    reviewed = find_row(saved["roles"], "id", role_id)
    manage("role", dict(change, id=role_id, expected_title=reviewed["title"],
                        expected_permissions=reviewed["permissions"],
                        expected_assignment_revision=reviewed["assignment_revision"]), expected=409)
    manage("team-roles", edit, expected=409)
    assignments = manage("settings", None)["assignments"]
    added = next(a for a in assignments if a["user_id"] == first and a["hotel_id"] == other)
    edit.update(expected_assignments=[added["id"]], changes=[dict(change, remove=True)])
    manage("team-roles", edit, expected=400)
    manage("team-roles", dict(edit, confirm_last=True))
    remaining = [a for a in manage("settings", None)["assignments"] if a["user_id"] == first]
    assert len(remaining) == 1 and remaining[0]["hotel_id"] == hotel
    payload = dict(tenant_id=tenant, code="BR"+demo.tag, name="New branch", tax_rate="5")
    demo.call("hms/hotel", demo.owner, demo.jigjiga, payload, expected=403)
    demo.call("platform/branches", demo.owner, payload=payload, expected=403)
    assert not demo.call("hms/context", demo.owner, demo.jigjiga)["permissions"].get("hotels.create")
    assert all(p["code"] != "hotels.create" for p in settings["permissions"])
    created = demo.call("platform/branches", demo.platform, payload=payload)
    demo.call("platform/branches", demo.platform, payload=payload, expected=409)
    company = find_row(demo.call("platform/overview", demo.platform)["businesses"], "id", tenant)
    branch = find_row(company["hotels"], "id", created["hotel_id"])
    assert not branch["rooms"] and branch["active"]


def expenses(demo):
    owner, scope = demo.owner, demo.jigjiga
    def call(op, body=None, **kwargs):
        return demo.call("hms/"+op, owner, scope, body, **kwargs)

    info = call("context")["info"]
    day = info["business_date"]
    query = f"from={day}&to={day}"
    listing = "expenses?" + query
    report = "reports?type=expenses&" + query
    before = call("dashboard")
    current = call(listing)["current_user_id"]
    demo.call("hms/"+listing, demo.desk, scope, expected=403)
    demo.call("hms/"+report, demo.desk, scope, expected=403)
    assert demo.call("hms/dashboard", demo.desk, scope).get("expenses") is None
    category = "Repairs " + demo.tag
    call("expense-category", {"name":category})
    call("expense-category", {"name":category.lower()}, expected=400)
    data = dict(id=str(uuid4()), business_date=day, paid_date=info["hotel_today"],
                amount="25.12", payer=current, reason="AC repair", payee="Technician",
                category=category, method="Cash")
    for invalid in [dict(amount="0"),dict(amount="0.001"),dict(receipt="bad"),dict(reason=""),dict(payer=str(uuid4()))]:
        call("expenses", {**data, **invalid}, expected=400)
    call("expenses", data)
    call("expenses", data, expected=400)
    dashboard = call("dashboard")
    assert round(dashboard["expenses"]-before["expenses"],2)==25.12
    assert round(before["net_movement"]-dashboard["net_movement"],2)==25.12
    assert before["collections"] == dashboard["collections"]
    assert find_row(call(report),"category",category)["amount"]==25.12
    paid = info["hotel_today"]
    activity = f"basis=activity&from={paid}&to={paid}"
    expense_rows = call("reports?type=expenses&" + activity)
    assert find_row(expense_rows, "category", category)["day"] == paid
    assert round(sum(r["amount"] for r in expense_rows),2) == call("dashboard?" + activity)["expenses"]
    original = next(r for r in call(listing)["entries"] if r["id"] == data["id"])
    change = dict(data, amount="35.12", revision=original["revision"])
    call("expense-update", dict(change, method="EVC Plus"), expected=400)
    call("expense-update", change)
    call("expense-update", change, expected=409)
    assert round(call("dashboard")["expenses"]-before["expenses"],2)==35.12
    renamed = "Renamed " + demo.tag
    call("expense-rename", dict(original=category, name=renamed))
    assert find_row(call(report),"category",renamed)["amount"]==35.12
    assert category not in call(listing)["categories"]
    call("expense-rename", dict(original="Water", name="Water supply "+demo.tag))
    assert "Water" not in call(listing)["categories"]
    call("expense-rename", dict(original="Water supply "+demo.tag, name="Utility water "+demo.tag))
    call("expense-rename", dict(original="Utility water "+demo.tag, name="Water"))
    assert "Water" in call(listing)["categories"]
    second = next(h for h in demo.hotels.values() if h != scope)
    assert not any(r["id"]==data["id"] for r in demo.call("hms/"+listing,owner,second)["entries"])
    void = dict(id=data["id"],reason="Duplicate payment")
    demo.call("hms/expense-void",owner,second,void,expected=400)
    call("expense-void", dict(id=data["id"]),expected=400)
    call("expense-void", void)
    call("expense-void", void,expected=400)
    call("expense-update", change, expected=409)
    assert find_row(call(listing)["entries"],"id",data["id"])["void_reason"] == void["reason"]
    assert not any(r["category"]==renamed for r in call(report))
    assert call("dashboard")["expenses"] == before["expenses"]


GROUPS = {
    "expenses": expenses,
    "countries": countries,
    "operational-dates": operational_dates,
    "flexible": flexible_stays,
    "checkout-review": checkout_review,
    "access": access,
    "management": management,
    "stays": stays,
    "modules": modules,
    "tariffs": tariffs,
    "laundry": laundry,
    "ledger": ledger,
    "long-stay": long_stay,
    "extensions": extensions,
    "branch-roles": branch_roles,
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
