"""Run against the LOCAL DEMO installation only. Mutates test data and creates a new tenant."""
import json, os, urllib.request, urllib.error, uuid
BASE=os.environ.get('HMS_URL','http://localhost:8088')+'/api/'
PASS=os.environ.get('HMS_DEMO_PASSWORD')
if not PASS:
    raise SystemExit('Set HMS_DEMO_PASSWORD to your local demo password before running this test.')
def call(path, token=None, scope=None, payload=None, expected=200):
    headers={'Content-Type':'application/json'}
    if token: headers['Authorization']='Bearer '+token
    if scope: headers.update({'X-Tenant':scope[0],'X-Hotel':scope[1]})
    req=urllib.request.Request(BASE+path, data=None if payload is None else json.dumps(payload).encode(),headers=headers)
    try:
        with urllib.request.urlopen(req,timeout=30) as r: status,data=r.status,json.load(r)
    except urllib.error.HTTPError as e: status,data=e.code,json.load(e)
    assert status==expected,(path,status,expected,data)
    return data

def login(email,password=PASS): return call('login',payload={'email':email,'password':password})['token']
def workspace(token):
    t=call('workspaces',token)['tenants'][0];return t['id'],t['hotels'][0]['id']
owner=login('owner@demo.local');desk=login('desk@demo.local');platform=login('platform@demo.local')
w=call('workspaces',owner)['tenants'][0];t=w['id'];jig=next(h['id'] for h in w['hotels'] if h['code']=='JIG');add=next(h['id'] for h in w['hotels'] if h['code']=='ADD');sc=(t,jig)
call('hms/settings',desk,sc,expected=403)
call('hms/rooms',desk,(t,add),expected=403)
call('hms/dashboard',platform,sc,expected=403)
call('hms/rooms',expected=401)
# Verify real tenant isolation with a separate organization.
suffix=uuid.uuid4().hex[:8];email=f'owner-{suffix}@demo.local'
call('platform/tenants',platform,payload={'tenant_name':'Smoke '+suffix,'code':'SMOKE_'+suffix.upper(),'hotel_name':'Test hotel','name':'Test owner','email':email,'password':PASS})
other=login(email);other_scope=workspace(other)
call('hms/rooms',other,sc,expected=403);call('hms/rooms',owner,other_scope,expected=403)
assert call('hms/rooms',other,other_scope)==[]
# Exercise business workflow on the new tenant, leaving the original demo untouched.
ctx=call('hms/context',other,other_scope);date=ctx['info']['business_date'];import datetime
end=(datetime.date.fromisoformat(date)+datetime.timedelta(days=1)).isoformat()
call('hms/room-types',other,other_scope,{'name':'Test type','rate':'1250.50','capacity':2})
rt=call('hms/room-types',other,other_scope)[0]['id']
call('hms/rooms',other,other_scope,{'number':'301','type_id':rt,'floor':'3'})
room=call('hms/rooms',other,other_scope)[0]['id']
call('hms/guests',other,other_scope,{'name':'Smoke guest'})
guest=call('hms/guests',other,other_scope)[0]['id']
booking={'room_id':room,'guest_id':guest,'arrival':date,'departure':end}
call('hms/reservations',other,other_scope,booking)
call('hms/reservations',other,other_scope,booking,expected=409)
r=call('hms/reservations',other,other_scope)[0];rid=r['id'];fid=r['folio_id']
call('hms/check-in',other,other_scope,{'id':rid})
call('hms/check-out',other,other_scope,{'id':rid},expected=409)
p={'id':fid,'category':'CASH','description':'Smoke payment','amount':'1250.50','reference':'SMOKE-'+suffix}
call('hms/payment',other,other_scope,p);call('hms/payment',other,other_scope,p,expected=409)
call('hms/check-out',other,other_scope,{'id':rid})
k=call('hms/housekeeping',other,other_scope)[0]['id']
call('hms/housekeeping',other,other_scope,{'id':k,'status':'IN_PROGRESS'});call('hms/housekeeping',other,other_scope,{'id':k,'status':'DONE'})
call('hms/night-audit',other,other_scope,{'date':date});call('hms/night-audit',other,other_scope,{'date':date},expected=409)
# Verify menu customization and disabling optional module at API level.
call('hms/menu',other,other_scope,{'code':'ROOMS','title':'Rooms custom','sort_order':15,'visible':True})
assert any(x['title']=='Rooms custom' for x in call('hms/context',other,other_scope)['menus'])
call('hms/module',other,other_scope,{'code':'HOUSEKEEPING','enabled':False})
call('hms/housekeeping',other,other_scope,expected=403)
call('platform/status',platform,payload={'id':other_scope[0],'active':False})
assert call('workspaces',other)['tenants']==[]
call('platform/status',platform,payload={'id':other_scope[0],'active':True})
assert workspace(other)==other_scope
print('PASS: tenant isolation, role scope, booking conflict, checkout settlement, duplicate payment, housekeeping, night audit, dynamic menu, module entitlement and tenant status changes')
