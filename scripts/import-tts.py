#!/usr/bin/env python3
"""Read TTS JSON and selected literal Lua declarations as DATA. Never execute Lua."""
import csv,hashlib,json,re,struct
from pathlib import Path
root=Path(__file__).resolve().parents[1]
src=root/'materials/source'
load=lambda name:json.loads((src/name).read_text())
objects=load('objects.json');decks=load('decks.json');lua=(src/'global.lua').read_text()
refs=list(csv.DictReader((src/'asset-references.csv').open()))
manifest=root/'public/assets/library.json'
images=json.loads(manifest.read_text())['images'] if manifest.exists() else []
by_name={x['name']:x['url'] for x in images}
by_object={x['object'].split(' ')[0]:x for x in decks}
ref_by_field={x['field']:x['asset'] for x in refs}
fan={'WFL','DotR','PotW','TPoS','KotCW','ASE','GSDeck'}
def dimensions(path):
 with path.open('rb') as file:
  head=file.read(24)
  if head.startswith(b'\x89PNG'):return struct.unpack('>II',head[16:24])
  file.seek(2)
  while True:
   marker=file.read(2)
   if len(marker)<2:break
   if marker[0]!=255:break
   length=struct.unpack('>H',file.read(2))[0]
   if marker[1] in (0xC0,0xC1,0xC2):
    _,height,width=struct.unpack('>BHH',file.read(5));return width,height
   file.seek(length-2,1)
 return None
cards=[];missing=set();problems=[]
for obj in objects:
 if obj['name']!='Card':continue
 tags=[x for x in obj['description'].split(';') if x]
 if fan.intersection(tags):continue
 # Generic base tactics are excluded in the cinematic expansion mode.
 if 'TacticCard' in tags:continue
 kind=next((v for k,v in {'AdvancedTacticCard':'Тактика','ActionCard':'Действие','MissionCard':'Проект' if 'Project' in tags else 'Задание','ObjectiveCard':'Цель','ProbeCard':'Зонд'}.items() if k in tags),None)
 if not kind:continue
 deck=by_object.get(obj['guid']);art=None
 if deck:
  configs=deck['decks'];card_id=obj.get('cardId')
  pair=next(((k,v) for k,v in configs.items() if int(k)==card_id//100),None) if isinstance(card_id,int) else None
  if pair is None and len(configs)==1:pair=next(iter(configs.items()))
  if pair and isinstance(card_id,int):
   key,config=pair;cols=int(config['NumWidth']);rows=int(config['NumHeight']);index=card_id%100
   if 0<=index<cols*rows:
    asset=ref_by_field.get(f"{deck['location']}.CustomDeck.{key}.FaceURL")
    size=dimensions(root/'public'/by_name[asset].lstrip('/')) if asset in by_name else None
    art={'asset':asset,'url':by_name.get(asset),'columns':cols,'rows':rows,'index':index,'aspect':round(size[0]*rows/(size[1]*cols),6) if size else 0.65}
    if asset and asset not in by_name:missing.add(asset)
   else:problems.append(f"Card {obj['guid']} has out-of-range atlas index")
 cards.append({'id':obj['guid'],'title':obj['nickname'],'kind':kind,'seat':'empire' if 'Imperial' in tags else 'rebels' if 'Rebel' in tags or kind=='Цель' else None,'expansion':'RotE' if 'RotE' in tags else 'Base','tags':tags,'art':art})
# Extract only named literal fields from one-line declarative tables, not arbitrary code.
locations=[]
for name,body in re.findall(r'^Locations\["([^"]+)"\] = \{([^\n]+)\}',lua,re.M):
 if 'Type="System"' not in body:continue
 scalar=lambda k:re.search(r'\b'+k+r'=("[^"]*"|-?\d+(?:\.\d+)?|true|false)',body).group(1)
 marker=re.search(r'MarkerSpot=\{([^}]+)\}',body)
 pos=[float(x) for x in marker.group(1).split(',')]
 build=re.search(r'Build=\{Queue=(\d+),Icons=\{([^}]*)\}',body)
 locations.append({'name':name,'id':name.lower().replace(' ',''),'kind':json.loads(scalar('Subtype')),'region':int(scalar('Region')),'x':round((pos[0]+22)/44*100,3),'y':round((11-pos[2])/22*100,3),'build':{'queue':int(build.group(1)),'icons':re.findall(r'"([^"]+)"',build.group(2))}})
assert len(locations)==32
names={x['name'] for x in locations}
adjacency={name:re.findall(r'"([^"]+)"',body) for name,body in re.findall(r'^Locations\["([^"]+)"\]\.Adjacents = \{([^}]+)\}',lua,re.M) if name in names}
for a,neighbors in adjacency.items():
 for b in neighbors:
  if a==b:problems.append(f'Self-adjacency in source: {a}')
  elif b not in names or a not in adjacency.get(b,[]):problems.append(f'Asymmetric adjacency in source: {a} → {b}')
units=[]
for name,body in re.findall(r'^Units\["([^"]+)"\] = \{([^\n]+)\}',lua,re.M):
 values={k:json.loads(v) for k,v in re.findall(r'\b(Faction|Theater|HealthColor|Box|Build|Max|Transport|NeedsTransport|Immobile|BlackDice|RedDice|GreenDice|Health)=("[^"]*"|\d+|true|false)',body)}
 if values.get('Box') in ('Base','RotE'):units.append({'name':name,**values})
# Match object textures to their declared references. Keep images local.
portraits={}
for obj in objects:
 if obj['description'].startswith('Leader;'):
  ref=next((r for r in refs if r['object'].startswith(obj['guid']+' ') and r['field'].endswith(('ImageURL','DiffuseURL'))),None)
  if ref and ref['asset'] in by_name:portraits[obj['nickname']]=by_name[ref['asset']]
raw=load('3340133790.json')
unit_icons={}
for index,decal in enumerate(raw.get('DecalPallet',[])):
 asset=ref_by_field.get(f'save.DecalPallet[{index}].ImageURL')
 if asset in by_name:unit_icons[decal['Name']]=by_name[asset]
result={'unitIcons':unit_icons,'version':1,'cards':cards,'systems':locations,'adjacency':adjacency,'units':units,'portraits':portraits,'sourceSha256':hashlib.sha256((src/'global.lua').read_bytes()).hexdigest(),'sourceWarnings':problems}
(root/'shared/tts-components.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
report={'cards':len(cards),'atlasesAvailable':len({c['art']['asset'] for c in cards if c['art'] and c['art']['url']}),'atlasesMissing':sorted(missing),'systems':len(locations),'units':len(units),'images':len(images),'warnings':problems,'fanExpansionsExcluded':sorted(fan)}
(root/'materials/import-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(report,ensure_ascii=False))
