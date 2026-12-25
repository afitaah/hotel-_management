"""Subscription regressions for the disposable native cluster only."""
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4


def check_subscriptions(demo):
    def read():
        return demo.call("platform/subscriptions", demo.platform)

    def save(op, expected=200, **body):
        return demo.call("platform/" + op, demo.platform, payload=body, expected=expected)

    demo.call("platform/subscriptions", demo.owner, expected=403)
    demo.call("platform/subscriptions", demo.platform, management="support", expected=403)
    demo.call("platform/subscriptions?country=SO", demo.platform, expected=403)
    tenant, hotel = demo.jigjiga
    business = read()["businesses"][0]
    assert not business["agreements"] and not business["drafts"]
    plan = dict(name="Starter", currency="ETB", amount="1250.75")
    save("subscription-plan", 400, **dict(plan, amount="0.001"))
    save("subscription-plan", 400, **dict(plan, currency="USD"))
    pid = save("subscription-plan", **plan)["id"]
    save("subscription-plan", 409, **plan)
    terms = dict(tenant_id=tenant, hotel_id=hotel, plan_id=pid, payer=business["name"],
                 property_name="Royal Hotel Jigjiga", month=business["next_month"],
                 months=12, acceptance="Contract 123", accepted=True)
    save("agreement", 409, **dict(terms, month="2000-01"))
    save("agreement", 400, **dict(terms, accepted=False))
    save("agreement", 409, **dict(terms, payer="Another business"))
    def access(level, expected=200):
        member = next(m for m in read()["businesses"][0]["members"]
                      if m["email"]=="owner@demo.local" and m["hotel_id"]==hotel)
        save("billing-access",expected,tenant_id=tenant,hotel_id=hotel,user_id=member["user_id"],
             level=level,targets=[dict(hotel_id=hotel,revision=member["revision"])],
             reason="Test branch access",confirmed=True)
    contact=next(r for r in demo.call("hms/owner-terms",demo.owner,demo.jigjiga) if r["selected"])
    payload=dict(email="billing@demo.local",revision=contact["revision"])
    demo.call("hms/owner-contact",demo.owner,demo.jigjiga,payload)
    demo.call("hms/owner-contact",demo.owner,demo.jigjiga,payload,expected=409)
    inherited=next(m for m in read()["businesses"][0]["members"]
                   if m["email"]=="owner@demo.local" and m["hotel_id"]==hotel)
    assert inherited["inherited"] and inherited["change_reason"]=="Existing owner access"
    access("hidden")
    demo.call("hms/owner-terms",demo.owner,demo.jigjiga,expected=403)
    demo.call("hms/owner-invoices",demo.owner,demo.jigjiga,expected=403)
    assert len(demo.call("hms/owner-terms",demo.owner,demo.hotels["ADD"]))==1
    access("view")
    demo.call("hms/owner-contact",demo.owner,demo.jigjiga,payload,expected=403)
    demo.call("hms/owner-dispute",demo.owner,demo.jigjiga,dict(kind="dispute"),expected=403)
    save("agreement",409,**terms)
    access("manager")
    group = dict(terms,coverage="company",hotel_ids=[h["id"] for h in business["hotels"]],grace_days=7)
    save("agreement",409,**dict(group,hotel_ids=[hotel,hotel]))
    save("agreement",400,**dict(group,grace_days=91))
    group_id=save("agreement",**group)["id"]
    saved=read()["businesses"][0]["agreements"]
    current=read()["businesses"][0]
    assert all(h["manager_required"] for h in current["hotels"])
    assert not next(m for m in current["members"] if m["user_id"]==inherited["user_id"] and m["hotel_id"]==hotel)["inherited"]
    assert len(saved)==2 and sorted(t["amount"] for t in saved)==["625.37","625.38"]
    assert len({t["group_id"] for t in saved})==1
    access("hidden",409)
    save("agreement",409,**terms)
    stop=dict(tenant_id=tenant,hotel_id=hotel,month=terms["month"],agreement_id=group_id)
    save("stop-agreement",409,**stop)
    save("stop-agreement",group_id=saved[0]["group_id"],**stop)
    assert not any(h["manager_required"] for h in read()["businesses"][0]["hotels"])
    assert all(a["stopped_from"]==a["starts"] for a in read()["businesses"][0]["agreements"])
    aid = save("agreement", **terms)["id"]
    save("agreement", 409, **terms)
    target = dict(tenant_id=tenant, hotel_id=hotel, agreement_id=aid)
    save("subscription-draft", 409, **target, month=terms["month"])
    save("stop-agreement", **target, month=terms["month"])
    save("stop-agreement", 409, **target, month=terms["month"])
    second = save("agreement", **terms)["id"]
    target["agreement_id"] = second
    # Simulate elapsed time without allowing the HTTP client to backdate terms.
    demo.sql(f"UPDATE hotel_agreements SET starts='2024-01-01', ends='2024-03-01' WHERE id='{second}'")
    def draft(month):
        return save("subscription-draft", **target, month=month, amount="0.01")["id"]
    with ThreadPoolExecutor(2) as pool:
        assert len(set(pool.map(draft, ["2024-01", "2024-01"]))) == 1
    demo.sql(f"UPDATE hotels SET name='Renamed',active=false WHERE id='{hotel}'")
    draft("2024-02")
    save("subscription-draft", 409, **target, month="2024-03")
    drafts = read()["businesses"][0]["drafts"]
    assert len(drafts) == 2
    for d in drafts:
        assert d["id"] == draft(d["month"])
        assert d["amount"] == "1250.75" and d["property_name"] == terms["property_name"]
    demo.sql("DELETE FROM platform_capabilities WHERE capability='subscriptions.manage'")
    demo.call("platform/subscriptions", demo.platform, expected=403)
    save("subscription-plan", 403, **plan)
    demo.sql(f"UPDATE hotels SET active=true WHERE id='{hotel}'")
    check_invoices(demo, tenant, hotel)
    check_commission(demo,save,dict(terms,property_name="Renamed"))
    save("agreement",**dict(group,coverage="selected",property_name="Renamed"))
    demo.sql("UPDATE hotel_agreements SET starts='2024-06-01',ends='2024-07-01' WHERE coverage='selected'")
    for term in read()["businesses"][0]["agreements"]:
        if term["coverage"]=="selected":
            save("subscription-draft",tenant_id=tenant,hotel_id=term["hotel_id"],agreement_id=term["id"],month="2024-06")
    amounts=sorted(d["amount"] for d in read()["businesses"][0]["drafts"] if d["month"]=="2024-06")
    assert amounts==["625.37","625.38"]
    previous=save("agreement",**dict(terms,property_name="Renamed"))["id"]
    demo.sql(f"UPDATE hotel_agreements SET starts=starts-interval '1 month' WHERE id='{previous}'")
    save("agreement",409,**dict(terms,replace_id=previous,property_name="Renamed",plan_id=str(uuid4())))
    assert next(t for t in read()["businesses"][0]["agreements"] if t["id"]==previous)["stopped_from"] is None
    save("agreement",**dict(terms,replace_id=previous,property_name="Renamed"))
    assert next(t for t in read()["businesses"][0]["agreements"] if t["id"]==previous)["stopped_from"]==terms["month"]


def check_commission(demo,save,terms):
    t,h=demo.jigjiga
    demo.sql("INSERT INTO platform_capabilities SELECT id,'subscriptions.manage' FROM users WHERE email='platform@demo.local'")
    plan=dict(name="Room share",currency="ETB",model="commission",amount="0",commission_rate="5")
    for invalid in [dict(amount="100"),dict(model="hybrid"),dict(commission_rate="100.01"),
                    dict(commission_rate="0"),dict(commission_rate="1.001")]:
        save("subscription-plan",400,**dict(plan,**invalid))
    for category in ["ROOM","Tax"]:
        demo.call("hms/charge",demo.owner,demo.jigjiga,dict(category=category,amount="100",reference="Test",description="manual"),expected=400)
    def enroll(p,start,end):
        terms["plan_id"]=save("subscription-plan",**p)["id"]
        save("agreement",409,**terms)
        aid=save("agreement",room_basis_confirmed=True,**terms)["id"]
        demo.sql(f"UPDATE hotel_agreements SET starts='{start}',ends='{end}' WHERE id='{aid}'")
        return dict(tenant_id=t,hotel_id=h,agreement_id=aid,month=start[:7])
    share=enroll(plan,"2024-03-01","2024-05-01")
    hybrid=enroll(dict(plan,name="Plus",model="hybrid",amount="100.00"),"2024-05-01","2024-06-01")
    quote="subscription-quote"
    draft="subscription-draft"
    save(quote,409,**share)
    demo.sql(f"""
        INSERT INTO night_audits SELECT '{t}','{h}',d::date,id,now() FROM users
        CROSS JOIN generate_series(date '2024-03-01',date '2024-05-31',interval '1 day') d
        WHERE email='platform@demo.local';
        UPDATE reservations SET arrival='2024-03-30',departure='2024-04-03',checkout_on='2024-04-01',
            status='CHECKED_OUT',nightly_rate=500.10 WHERE hotel_id='{h}';
    """)
    save(quote,409,**share)
    demo.sql(f"""
        INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
        SELECT f.tenant_id,f.hotel_id,f.id,'CHARGE','ROOM','Accommodation',500.10,d::date,
          'NIGHT-'||f.reservation_id::text||'-'||d::date::text,u.id FROM folios f CROSS JOIN users u
          CROSS JOIN generate_series(date '2024-03-30',date '2024-03-31',interval '1 day') d
        WHERE f.hotel_id='{h}' AND u.email='platform@demo.local';
        INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
        SELECT f.tenant_id,f.hotel_id,f.id,k,c,'Extra',100,'2024-03-31','test-'||c,u.id FROM folios f CROSS JOIN users u
        CROSS JOIN (VALUES ('CHARGE','FOOD'),('CHARGE','TAX'),('PAYMENT','CASH')) x(k,c)
        WHERE f.hotel_id='{h}' AND u.email='platform@demo.local';
    """)
    def invoices():
        return demo.call("platform/invoices",demo.platform)
    def reviewed(term,expected):
        q=save(quote,**term)
        assert q["total"]==expected, q
        save(draft,409,verified=True,quote_id="stale",**term)
        body=dict(term,verified=True,quote_id=q["quote_id"],amount="999")
        assert save(draft,**body)==save(draft,**body)
        return q
    q=reviewed(share,"50.01")
    assert q["room_sales"]=="1000.20" and q["charged_nights"]==2 and len(q["daily_sales"])==2
    reviewed(dict(share,month="2024-04"),"0.00")
    assert save(quote,**hybrid)["total"]=="100.00"
    demo.sql(f"""
      WITH added AS (
        INSERT INTO reservations(tenant_id,hotel_id,room_id,guest_id,arrival,departure,checkout_on,status,nightly_rate)
        SELECT tenant_id,hotel_id,room_id,guest_id,'2024-05-01','2024-05-02','2024-05-01','CHECKED_OUT',2000
        FROM reservations WHERE hotel_id='{h}' RETURNING *
      ), account AS (
        INSERT INTO folios(tenant_id,hotel_id,reservation_id)
        SELECT tenant_id,hotel_id,id FROM added RETURNING *
      )
      INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
      SELECT f.tenant_id,f.hotel_id,f.id,'CHARGE','ROOM','Accommodation',2000,'2024-05-01',
       'NIGHT-'||f.reservation_id::text||'-2024-05-01',u.id FROM account f CROSS JOIN users u
      WHERE u.email='platform@demo.local';
    """)
    hybrid_quote=reviewed(hybrid,"200.00")
    assert hybrid_quote["commission_amount"]=="100.00" and hybrid_quote["charged_nights"]==1
    data=invoices()
    rows={r["month"]:r for r in data["businesses"][0]}
    assert rows["2024-04"]["status"]=="No fee"
    def issue(month,status):
        row=rows[month]
        save("invoices",status,tenant_id=t,hotel_id=h,id=row["id"],version=row["version"],
             confirmed=True,kind="issue",today=row["today"],request_id=str(uuid4()),**data["settings"])
    issue("2024-04",409)
    demo.sql("DELETE FROM platform_capabilities WHERE capability='hotel_sales.view'")
    save(quote,403,**share)
    assert invoices()["businesses"][0][0]["calculation"] is None
    issue("2024-03",403)
    demo.sql("INSERT INTO platform_capabilities SELECT id,'hotel_sales.view' FROM users WHERE email='platform@demo.local'")
    demo.sql("UPDATE folio_entries SET amount=501 WHERE business_date='2024-03-31' AND category='ROOM'")
    issue("2024-03",409)
    demo.sql("UPDATE folio_entries SET amount=500.10 WHERE business_date='2024-03-31' AND category='ROOM'")
    issue("2024-03",200)
    owner=demo.call("hms/owner-invoices",demo.owner,demo.jigjiga)[0]
    assert owner["total"]=="52.51" and owner["calculation"]["commission"]=="50.01"
    demo.sql("UPDATE folio_entries SET amount=500 WHERE business_date='2024-03-31' AND category='ROOM'")
    save(quote,409,**share)
    demo.sql("""
      UPDATE folio_entries SET amount=500 WHERE business_date='2024-03-30' AND category='ROOM';
      UPDATE reservations SET nightly_rate=500 WHERE arrival='2024-03-30';
    """)
    assert save(quote,**share)["saved"]==dict(amount="50.01",delta="-0.01",changed=True)
    assert demo.call("hms/owner-invoices",demo.owner,demo.jigjiga)[0]==owner


def check_invoices(demo, tenant, hotel):
    endpoint = "platform/invoices"
    demo.call(endpoint,demo.platform,expected=403)
    demo.sql("""
        INSERT INTO platform_capabilities SELECT id,unnest(ARRAY['invoices.view','invoices.issue',
            'invoices.collect','invoices.approve']) FROM users WHERE platform_admin;
        INSERT INTO users(email,name,password_hash,platform_admin)
            SELECT 'review@demo.local','Review',password_hash,true FROM users WHERE email='platform@demo.local';
        INSERT INTO platform_capabilities SELECT id,unnest(ARRAY['invoices.view','invoices.approve'])
            FROM users WHERE email='review@demo.local';
    """)
    reviewer=demo.login("review@demo.local",demo.password)
    def read():
        return demo.call(endpoint,demo.platform)["businesses"][0][0]

    def payload(kind,**kw):
        row=read()
        return dict(tenant_id=tenant,hotel_id=hotel,id=row["id"],version=row["version"],
                    kind=kind,confirmed=True,request_id=str(uuid4()),**kw)

    def send(body,status=200,token=None):
        return demo.call(endpoint,token or demo.platform,payload=body,expected=status)

    assert read()["status"]=="Draft"
    send(payload("issue"),409)
    demo.sql(f"INSERT INTO invoice_pilots VALUES('{tenant}','{hotel}')")
    send(payload("issue"),409)
    demo.sql("INSERT INTO invoice_settings(issuer,tax_percent,due_days,enabled) VALUES ('Test issuer',5,3,true)")
    settings=demo.call(endpoint,demo.platform)["settings"]
    issue=payload("issue",today=read()["today"],**settings)
    send(issue,403,reviewer)
    send(dict(issue,tax_percent="7.00"),409)
    assert demo.call("hms/owner-invoices",demo.owner,demo.jigjiga)==[]
    assert send(issue)==send(issue)
    assert read()["total"]=="1313.29"
    assert read()["reminder_days"] is None
    demo.sql(f"UPDATE invoice_pilots SET reminders=true WHERE tenant_id='{tenant}' AND hotel_id='{hotel}'")
    assert read()["reminder_days"]==3
    assert demo.call("hms/owner-invoices",demo.owner,demo.jigjiga)[0]["reminder_days"]==3
    demo.sql("UPDATE invoice_settings SET enabled=false")
    assert read()["reminder_days"] is None
    demo.sql("UPDATE invoice_settings SET enabled=true")
    demo.call("hms/owner-invoices",demo.desk,demo.jigjiga,expected=403)
    assert demo.call("hms/owner-invoices",demo.owner,demo.hotels["ADD"])==[]
    demo.call("hms/owner-dispute",demo.owner,demo.jigjiga,
              payload("dispute",reason="Please verify the price"))
    send(payload("payment",amount="100",method="CASH"),409)
    assert read()["reminder_days"] is None
    send(payload("resolve",reason="Confirmed signed terms"))
    send(payload("payment",amount="1400",method="BANK"),409)
    pay=payload("payment",amount="500",method="CASH")
    with ThreadPoolExecutor(2) as pool:
        receipts=list(pool.map(send,[pay,pay]))
    assert receipts[0]==receipts[1]
    send(dict(pay, request_id=str(uuid4())),409)
    send(dict(pay,amount="505"),409)
    assert read()["balance"]=="813.29" and read()["status"]=="Partial"
    assert read()["reminder_days"]==3
    req=send(payload("credit_request",amount="100",reason="Review this credit"))
    send(payload("reject",target=req["number"],reason="No supporting record"),200,reviewer)
    assert read()["balance"]=="813.29"
    send(payload("approve",target=req["number"],reason="Already rejected"),409,reviewer)
    req=send(payload("credit_request",amount="13.29",reason="Service allowance"))
    approval=payload("approve",target=req["number"],reason="Verified adjustment")
    send(approval,403)
    send(approval,200,reviewer)
    assert read()["balance"]=="800.00"
    req=send(payload("reverse_request",target=receipts[0]["number"],reason="Incorrect cash entry"))
    send(payload("approve",target=req["number"],reason="Verified correction"),200,reviewer)
    assert read()["balance"]=="1300.00"
    send(payload("reverse_request",target=receipts[0]["number"],reason="Duplicate request"),409)
    send(payload("payment",amount="1300",method="BANK",reference="Verified transfer"))
    assert read()["status"]=="Settled"
    assert read()["reminder_days"] is None
    owner=demo.call("hms/owner-invoices",demo.owner,demo.jigjiga)
    assert len(owner)==1 and owner[0]["balance"]=="0.00"
    assert all(e["actor"] is None and e["reference"] is None for e in owner[0]["events"])
