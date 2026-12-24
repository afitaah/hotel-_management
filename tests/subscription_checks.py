"""Subscription regressions for the disposable native cluster only."""
from concurrent.futures import ThreadPoolExecutor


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
