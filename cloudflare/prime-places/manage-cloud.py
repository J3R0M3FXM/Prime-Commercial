#!/usr/bin/env python3
"""Provision/import/deploy the isolated Luzon index. Secrets and release state stay outside Git.
Never changes account billing plans. Import errors/quota failures stop activation.
"""
import argparse, hashlib, importlib.util, json, os, secrets, time
from pathlib import Path
from urllib.request import Request,urlopen
root=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('config',root/'cloudflare/prime-media/configure-preview.py');config=importlib.util.module_from_spec(spec);spec.loader.exec_module(config)

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('action',choices=['prepare','import','poll','deploy','verify']);parser.add_argument('directory',type=Path);args=parser.parse_args()
    directory=args.directory.resolve()
    if directory.is_relative_to(root):parser.error('State must live outside active repositories')
    directory.mkdir(exist_ok=True,parents=True);state_path=directory/'cloud-state.json'
    values=config.source_values();account=values['ACCOUNT_ID'];token=values['API_TOKEN'];base='/accounts/'+account
    state=json.loads(state_path.read_text()) if state_path.exists() else {'account':account,'worker':'prime-places','bucket':'prime-places-data','token':secrets.token_urlsafe(48)}
    assert state['account']==account
    def save():
        fd=os.open(state_path,os.O_CREAT|os.O_WRONLY|os.O_TRUNC,0o600)
        with os.fdopen(fd,'w') as out:json.dump(state,out,indent=2)
    def api(method,path,payload=None):return config.api(method,base+path,token,payload,timeout=45)
    if args.action=='prepare':
        save()
        if not state.get('databaseId'):
            name='prime-places-luzon-20261203'
            existing=api('GET','/d1/database')
            if any(d['name']==name for d in existing):raise RuntimeError('Database exists but is not recorded in this release state; inspect before adopting it')
            result=api('POST','/d1/database',{'name':name,'primary_location_hint':'apac'});state['databaseId']=result['uuid'];state['databaseName']=name;save()
        if not state.get('bucketReady'):
            buckets=api('GET','/r2/buckets')['buckets']
            if any(b['name']==state['bucket'] for b in buckets):raise RuntimeError('Unrecorded bucket already exists; inspect before adopting it')
            api('POST','/r2/buckets',{'name':state['bucket'],'locationHint':'APAC'});state['bucketReady']=True;save()
        wrangler={'name':state['worker'],'main':'src/index.mjs','compatibility_date':'2026-12-03','d1_databases':[{'binding':'PLACES_DB','database_name':state['databaseName'],'database_id':state['databaseId'],'migrations_dir':'migrations'}],'r2_buckets':[{'binding':'DATA_BUCKET','bucket_name':state['bucket']}]}
        (root/'cloudflare/prime-places/wrangler.jsonc').write_text(json.dumps(wrangler,indent=2)+'\n');print('Isolated database and private data bucket prepared. No billing plan changed.');return
    dbpath='/d1/database/'+state['databaseId']
    if args.action=='import':
        subscriptions=api('GET','/subscriptions')
        if not any(str(s.get('rate_plan',{}).get('id','')).upper()=='WORKERS_PAID' and s.get('state') in ('Paid','Provisioned') for s in subscriptions):raise RuntimeError('Workers Paid is not active; stop before consuming shared Free D1 write quota')
        inventory=json.loads((directory/'data/inventory.json').read_text());assert len(inventory['regions'])==8 and inventory['records']>1000
        if inventory['databaseBytes']>=450*1024*1024:raise RuntimeError('Dataset exceeds safe Free D1 storage budget')
        if state.get('importStarted'):raise RuntimeError('Import already started; use poll to inspect it, do not blindly retry')
        sql=(directory/'data/import.sql').read_bytes();etag=hashlib.md5(sql).hexdigest();init=api('POST',dbpath+'/import',{'action':'init','etag':etag});state['importInit']={k:v for k,v in init.items() if k!='upload_url'};save()
        with urlopen(Request(init['upload_url'],data=sql,method='PUT',headers={'Content-Type':'application/sql'}),timeout=180) as response:assert response.status in (200,201)
        state['importStarted']=True;state['importEtag']=etag;state['inventory']=inventory;save()
        result=api('POST',dbpath+'/import',{'action':'ingest','etag':etag,'filename':init['filename']});state['importResult']=result;save();print(json.dumps(result));return
    if args.action=='poll':
        result=state.get('importResult',{});bookmark=result.get('at_bookmark') or state.get('importInit',{}).get('at_bookmark')
        if result.get('status')=='complete':print('Import completed.');return
        if not bookmark:raise RuntimeError('No recorded import bookmark; inspect the import status in Cloudflare before retrying')
        for i in range(120):
            if result.get('status') in ('complete','error'):break
            result=api('POST',dbpath+'/import',{'action':'poll','current_bookmark':bookmark});state['importResult']=result;save();bookmark=result.get('at_bookmark',bookmark)
            print(json.dumps(result),flush=True)
            if result.get('status') not in ('complete','error'):time.sleep(3)
        if result.get('status')!='complete':raise RuntimeError('Import not complete; activation stopped')
        print('Import completed.');return
    if args.action in ('deploy','verify'):
        result=api('POST',dbpath+'/query',{'sql':'SELECT region,count(*) AS records FROM places GROUP BY region; SELECT count(*) AS records FROM places; SELECT count(*) AS matches FROM places_fts WHERE places_fts MATCH \'"sm"* AND "city"*\';'})
        assert len(result[0]['results'])==8;assert result[1]['results'][0]['records']==state['inventory']['records'];assert result[2]['results'][0]['matches']>0
        state['verifiedCounts']=result;save()
    if args.action=='deploy':
        path='/workers/scripts/'+state['worker'];scripts=api('GET','/workers/scripts')
        if any(s['id']==state['worker'] for s in scripts) and not state.get('workerDeployed'):raise RuntimeError('Worker already exists outside this release state')
        bindings=[{'type':'d1','name':'PLACES_DB','id':state['databaseId']},{'type':'r2_bucket','name':'DATA_BUCKET','bucket_name':state['bucket']},{'type':'secret_text','name':'SEARCH_TOKEN','text':state['token']}]
        metadata={'main_module':'worker.mjs','compatibility_date':'2026-12-03','bindings':bindings}
        config.multipart_upload(base+path,token,metadata,root/'cloudflare/prime-places/src/index.mjs');state['workerDeployed']=True;save()
        api('POST',path+'/subdomain',{'enabled':True,'previews_enabled':False});subdomain=api('GET','/workers/subdomain')['subdomain'];state['url']='https://'+state['worker']+'.'+subdomain+'.workers.dev';save()
        body=(directory/'data/luzon.jsonl.gz').read_bytes()
        with urlopen(Request(state['url']+'/admin/dataset',method='PUT',data=body,headers={'Authorization':'Bearer '+state['token'],'Content-Type':'application/gzip'}),timeout=90) as response:assert json.load(response)['uploaded']
        print('Worker and ODbL dataset download deployed.');return
    if args.action=='verify':
        checks=[]
        for query in ['SM City Baguio','SM City Manila','Legazpi','Puerto Princesa','Laoag','Tuguegarao','San Fernando']:
            from urllib.parse import urlencode
            request=Request(state['url']+'/search?'+urlencode({'q':query}),headers={'Authorization':'Bearer '+state['token']})
            with urlopen(request,timeout=30) as response:body=json.load(response)
            checks.append({'query':query,'count':len(body['results']),'first':body['results'][0]['formatted'] if body['results'] else None})
        assert all(c['count']>0 for c in checks),checks
        with urlopen(state['url']+'/data/luzon.jsonl.gz',timeout=60) as response:assert hashlib.sha256(response.read()).digest()==hashlib.sha256((directory/'data/luzon.jsonl.gz').read_bytes()).digest()
        (directory/'live-checks.json').write_text(json.dumps(checks,indent=2)+'\n');print(json.dumps(checks,indent=2));print('Live regional searches and exact public dataset download verified.')
if __name__=='__main__':main()
