#!/usr/bin/env python3
"""Build a Luzon-only search dataset from a Geofabrik PBF using native osmium-tool.
Raw downloads, intermediate extracts, SQLite and reports must live outside the repositories.
No public Nominatim harvesting and no customer address history is used.
"""
import argparse, collections, datetime, gzip, hashlib, json, math, re, sqlite3, subprocess, unicodedata
from pathlib import Path

REGIONS = {
 'PH-00':'Metro Manila','PH-01':'Ilocos Region','PH-02':'Cagayan Valley',
 'PH-03':'Central Luzon','PH-05':'Bicol Region','PH-15':'Cordillera Administrative Region',
 'PH-40':'CALABARZON','PH-41':'MIMAROPA',
}
REGION_NAMES = {'Metro Manila','National Capital Region','Ilocos Region','Cagayan Valley','Central Luzon',
 'Bicol Region','Cordillera Administrative Region','Calabarzon','CALABARZON','Mimaropa','MIMAROPA'}

def ensure_feature_stream(pbf, output):
    root=Path(__file__).resolve().parent
    source=root/'extract-osm.cpp';binary=output.parent/'extract-osm'
    if not binary.exists() or binary.stat().st_mtime<source.stat().st_mtime:
        subprocess.run(['clang++','-std=c++17','-O2',str(source),'-o',str(binary),'-lz','-lbz2','-lexpat','-pthread'],check=True)
    target=output/'features.geojsonseq.gz'
    if target.exists():return target
    subprocess.run([str(binary),str(pbf),str(output)],check=True)
    selected=output/'selected.osm.pbf'
    subprocess.run(['osmium','merge',str(output/'selected-nodes.osm.pbf'),str(output/'selected-ways.osm.pbf'),str(output/'selected-relations.osm.pbf'),'-o',str(selected),'-O'],check=True)
    with (output/'geometry-errors.log').open('w') as errors, gzip.open(str(target)+'.part','wb') as compressed:
        process=subprocess.Popen(['osmium','export',str(selected),'-f','geojsonseq','-a','type,id','--show-errors'],stdout=subprocess.PIPE,stderr=errors)
        while True:
            chunk=process.stdout.read(1024*1024)
            if not chunk:break
            compressed.write(chunk)
        if process.wait():raise RuntimeError('Feature export failed; inspect geometry-errors.log')
    Path(str(target)+'.part').rename(target)
    for name in ['selected-nodes.osm.pbf','selected-ways.osm.pbf','selected-relations.osm.pbf','selected.osm.pbf']:(output/name).unlink(missing_ok=True)
    return target

def features(pbf, expressions, target):
    path=target.parent/'features.geojsonseq.gz'
    level=expressions[0].split('=')[1] if len(expressions)==1 and expressions[0].startswith('r/admin_level=') else None
    with gzip.open(path,'rt',encoding='utf8') as stream:
        for line in stream:
            if level and '"admin_level"' not in line:continue
            feature=json.loads(line.strip().lstrip('\x1e'));tags=feature['properties']
            if level and (tags.get('@type')!='relation' or tags.get('admin_level')!=level):continue
            yield feature

def normalize(value):
    return ' '.join(re.findall(r'[^\W_]+', ''.join(c for c in unicodedata.normalize('NFKD',value.lower()) if not unicodedata.combining(c))))

class Ring:
    def __init__(self, points):
        self.points=points
        xs,ys=zip(*points);self.bounds=(min(xs),min(ys),max(xs),max(ys))
        self.buckets=collections.defaultdict(list)
        for a,b in zip(points,points[1:]):
            if a[1]==b[1]: continue
            for key in range(math.floor(min(a[1],b[1])*100),math.floor(max(a[1],b[1])*100)+1):self.buckets[key].append((a,b))
    def contains(self,x,y):
        a,b,c,d=self.bounds
        if not(a<=x<=c and b<=y<=d):return False
        inside=False
        for (x1,y1),(x2,y2) in self.buckets.get(math.floor(y*100),[]):
            if (y1>y)!=(y2>y) and x < (x2-x1)*(y-y1)/(y2-y1)+x1:inside=not inside
        return inside

class Region:
    def __init__(self,name,geometry):
        self.name=name
        polygons=[geometry['coordinates']] if geometry['type']=='Polygon' else geometry['coordinates']
        self.polygons=[[Ring(ring) for ring in polygon] for polygon in polygons]
    def contains(self,x,y):return any(rings[0].contains(x,y) and not any(h.contains(x,y) for h in rings[1:]) for rings in self.polygons)

def representative(geometry):
    kind=geometry['type'];coords=geometry['coordinates']
    if kind=='Point':return coords
    if kind=='LineString':return coords[len(coords)//2]
    if kind=='MultiLineString':
        points=max(coords,key=len);return points[len(points)//2]
    if kind in ('Polygon','MultiPolygon'):
        polygon=coords if kind=='Polygon' else max(coords,key=lambda p:len(p[0]))
        ring=polygon[0];area=x=y=0
        for a,b in zip(ring,ring[1:]):
            cross=a[0]*b[1]-b[0]*a[1];area+=cross;x+=(a[0]+b[0])*cross;y+=(a[1]+b[1])*cross
        if area:
            center=(x/(3*area),y/(3*area))
            if Ring(ring).contains(*center) and not any(Ring(h).contains(*center) for h in polygon[1:]):return center
        return ring[0]
    return None

def classify(tags):
    if tags.get('disused')=='yes' or tags.get('abandoned')=='yes' or tags.get('construction')=='yes':return None
    if tags.get('name') and any(tags.get(k) for k in ('shop','amenity','office','tourism','craft','leisure','healthcare')):return 'business'
    if tags.get('name') and tags.get('place'):return 'locality'
    if tags.get('addr:housenumber') and tags.get('addr:street'):return 'address'
    if tags.get('name') and tags.get('highway') and tags['highway'] not in ('construction','proposed'):return 'street'
    return None

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('pbf',type=Path);p.add_argument('output',type=Path);p.add_argument('--dataset',required=True);args=p.parse_args()
    root=Path(__file__).resolve().parents[2]
    if args.output.resolve().is_relative_to(root) or args.pbf.resolve().is_relative_to(root):p.error('Dataset files must be outside the active repository.')
    args.output.mkdir(parents=True,exist_ok=True)
    if (args.output/'places.sqlite').exists():p.error('Output database exists; use a fresh external directory.')
    ensure_feature_stream(args.pbf,args.output)
    regions=[]
    for f in features(args.pbf,['r/admin_level=3'],args.output/'regions.osm.pbf'):
        t=f['properties'];code=t.get('ISO3166-2');name=t.get('name','')
        if (code in REGIONS or name in REGION_NAMES) and f['geometry']['type'] in ('Polygon','MultiPolygon'):
            region=REGIONS.get(code,name)
            if not any(r.name==region for r in regions):regions.append(Region(region,f['geometry']))
    if len(regions)!=8:raise RuntimeError('Expected all 8 Luzon administrative regions, found '+str([r.name for r in regions]))
    area_grids={}
    for level in ('4','6'):
        grid=collections.defaultdict(list)
        for f in features(args.pbf,['r/admin_level='+level],args.output/('areas-'+level+'.osm.pbf')):
            t=f['properties'];g=f['geometry']
            if not t.get('name') or g['type'] not in ('Polygon','MultiPolygon'):continue
            area=Region(t['name'],g)
            for rings in area.polygons:
                left,bottom,right,top=rings[0].bounds
                if top<7 or bottom>22 or right<112 or left>127:continue
                for x in range(math.floor(left),math.floor(right)+1):
                    for y in range(math.floor(bottom),math.floor(top)+1):
                        if area not in grid[(x,y)]:grid[(x,y)].append(area)
        area_grids[level]=grid
    city_grid=area_grids['6'];province_grid=area_grids['4']
    db=sqlite3.connect(args.output/'places.sqlite');db.executescript((root/'cloudflare/prime-places/migrations/0001_places.sql').read_text())
    timestamp=datetime.datetime.now(datetime.timezone.utc).isoformat();url='https://download.geofabrik.de/asia/philippines/'
    db.execute('INSERT INTO datasets VALUES (?,?,?,?,?,?,0,0)',(args.dataset,'OpenStreetMap / Geofabrik',url,'ODbL-1.0',timestamp,'Luzon island group'))
    counts=collections.Counter();kinds=collections.Counter();duplicates=0;seen=set();seen_objects=set();total=0
    expressions=['nwr/shop','nwr/amenity','nwr/office','nwr/tourism','nwr/craft','nwr/leisure','nwr/healthcare','nwr/place','nwr/addr:housenumber','w/highway']
    for f in features(args.pbf,expressions,args.output/'candidates.osm.pbf'):
        t=f['properties'];kind=classify(t)
        if not kind:continue
        point=representative(f['geometry'])
        if not point:continue
        lon,lat=point[:2]
        # Quick rejection outside the island group's broad envelope; exact region polygons decide inclusion.
        if not(7<=lat<=22 and 112<=lon<=127):continue
        region=next((r.name for r in regions if r.contains(lon,lat)),None)
        if not region:continue
        name=t.get('name') or ' '.join(filter(None,[t.get('addr:housenumber'),t.get('addr:street')]))
        if not name:continue
        name=name[:240];city=(t.get('addr:city') or t.get('addr:municipality') or next((a.name for a in city_grid[(math.floor(lon),math.floor(lat))] if a.contains(lon,lat)),''))[:160]
        province=(t.get('addr:province') or next((a.name for a in province_grid[(math.floor(lon),math.floor(lat))] if a.contains(lon,lat)),''))[:160]
        street=' '.join(filter(None,[t.get('addr:housenumber'),t.get('addr:street')]))
        address=', '.join(dict.fromkeys(x for x in [t.get('addr:unit'),street if kind!='address' else None,t.get('addr:suburb'),t.get('addr:district'),t.get('addr:postcode')] if x))[:500]
        object_type=t.get('@type');osm_id=t.get('@id')
        if object_type not in ('node','way','relation') or osm_id is None:raise RuntimeError('Missing OSM object provenance')
        record_id='osm:'+object_type+':'+str(osm_id)
        if record_id in seen_objects:duplicates+=1;continue
        seen_objects.add(record_id)
        identity=(normalize(name),round(lat,6),round(lon,6),normalize(address),kind)
        if identity in seen:duplicates+=1;continue
        seen.add(identity)
        aliases='; '.join(dict.fromkeys(t[k] for k in ('name:en','name:tl','alt_name','short_name','official_name','brand') if t.get(k) and t[k]!=name))[:500]
        category=next((t[k] for k in ('shop','amenity','office','tourism','craft','leisure','healthcare','place','highway') if t.get(k)),'')[:120]
        db.execute('INSERT INTO places VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',(record_id,args.dataset,name,address,city,province,region,lat,lon,kind,category,aliases,'https://www.openstreetmap.org/'+object_type+'/'+str(osm_id),'ODbL-1.0'))
        counts[region]+=1;kinds[kind]+=1;total+=1
        if total%10000==0:db.commit();print('Imported',total,flush=True)
    db.execute("INSERT INTO places_fts(places_fts) VALUES ('rebuild')")
    db.execute('UPDATE datasets SET record_count=?,ready=1 WHERE id=?',(total,args.dataset));db.commit()
    stats={'dataset':args.dataset,'scope':'Luzon island group','regions':dict(counts),'kinds':dict(kinds),'records':total,'duplicatesRemoved':duplicates,'sourceUrl':url,'sourceSha256':hashlib.file_digest(args.pbf.open('rb'),'sha256').hexdigest(),'license':'ODbL-1.0','importedAt':timestamp,'databaseBytes':(args.output/'places.sqlite').stat().st_size,'completeHouseholdCoverage':False,'geometryWarnings':len((args.output/'geometry-errors.log').read_text().splitlines())}
    if any(counts[r.name]==0 for r in regions):raise RuntimeError('A Luzon region has no searchable records')
    (args.output/'inventory.json').write_text(json.dumps(stats,indent=2)+'\n');print(json.dumps(stats,indent=2))
    # Dump base data first; rebuild the FTS once after ingestion, rather than maintaining per-row triggers.
    with (args.output/'import.sql').open('w') as output:
        output.write((root/'cloudflare/prime-places/migrations/0001_places.sql').read_text()+'\n')
        for line in db.iterdump():
            if line.startswith('INSERT INTO "places"') or line.startswith('INSERT INTO "datasets"'):output.write(line+'\n')
        output.write("INSERT INTO places_fts(places_fts) VALUES ('rebuild');\n")
    db.row_factory=sqlite3.Row
    with gzip.open(args.output/'luzon.jsonl.gz','wt',encoding='utf8') as output:
        output.write(json.dumps({'type':'metadata',**stats,'attribution':'© OpenStreetMap contributors','licenseUrl':'https://opendatacommons.org/licenses/odbl/1-0/'},ensure_ascii=False)+'\n')
        for row in db.execute('SELECT * FROM places ORDER BY id'):output.write(json.dumps(dict(row),ensure_ascii=False)+'\n')
    db.close()

if __name__=='__main__':main()
