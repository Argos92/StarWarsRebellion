#!/usr/bin/env python3
"""Validate the uploaded package set, restore split files and import local images.
No script from an archive is executed. Only inventoried assets are materialized.
"""
import argparse,csv,hashlib,json,os,shutil,stat,tempfile,zipfile
from pathlib import Path,PurePosixPath

def digest(path):
 h=hashlib.sha256()
 with path.open('rb') as f:
  for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
 return h.hexdigest()

def safe_path(name):
 p=PurePosixPath(name)
 if p.is_absolute() or '..' in p.parts or '\\' in name or ':' in name:raise ValueError('Unsafe archive path')
 return p

def image(content):
 return content.startswith(b'\x89PNG\r\n\x1a\n') or content.startswith(b'\xff\xd8\xff') or content[:6] in (b'GIF87a',b'GIF89a') or (content[:4]==b'RIFF' and content[8:12]==b'WEBP')

def run(attachments,inventory_path,packages_path,root):
 with inventory_path.open(encoding='utf-8-sig') as file:inventory=list(csv.DictReader(file))
 with packages_path.open(encoding='utf-8-sig') as file:packages=list(csv.DictReader(file))
 expected={r['path']:r for r in inventory}
 if len(expected)!=len(inventory):raise ValueError('Duplicate inventory path')
 for name,r in expected.items():
  safe_path(name)
  if not name.startswith('assets/') or len(r['sha256'])!=64:raise ValueError('Invalid inventory')
 selected=[]
 for row in packages:
  candidates=[p for p in attachments.rglob(row['archive']) if p.stat().st_size==int(row['bytes'])]
  if not candidates:raise ValueError('Missing or wrong-sized package: '+row['archive'])
  hashes={digest(p) for p in candidates}
  if len(hashes)!=1:raise ValueError('Ambiguous package: '+row['archive'])
  selected.append((row,candidates[0],next(iter(hashes))))
 target=root/'materials/assets';target.mkdir(parents=True,exist_ok=True)
 report={'packages':[],'verified':[],'reconstructed':[]}
 with tempfile.TemporaryDirectory(prefix='rebellion-package-',dir=root/'materials') as temp:
  staging=Path(temp)
  for row,archive,sha in selected:
   with zipfile.ZipFile(archive) as z:
    entries=z.infolist()
    if len(entries)!=int(row['files']) or sum(i.file_size for i in entries)>1024**3:raise ValueError('Invalid package contents: '+row['archive'])
    for i in entries:
     p=safe_path(i.filename)
     if stat.S_ISLNK(i.external_attr>>16) or i.flag_bits&1:raise ValueError('Unsupported ZIP entry')
     if i.is_dir() or not i.filename.startswith('assets/'):continue
     # Include exact inventory paths and only numbered byte parts for inventoried targets.
     split=next((part for part in p.parents if str(part).endswith('.parts')),None)
     is_part=split is not None and str(split)[:-6] in expected and p.name.startswith('part') and p.name[4:].isdigit()
     if i.filename not in expected and not is_part:raise ValueError('Uninventoried asset: '+i.filename)
     dest=staging/p
     if dest.exists():raise ValueError('Duplicate asset entry')
     dest.parent.mkdir(parents=True,exist_ok=True)
     with z.open(i) as inp,dest.open('xb') as out:shutil.copyfileobj(inp,out)
   report['packages'].append({'archive':row['archive'],'bytes':archive.stat().st_size,'sha256':sha})
  for folder in sorted(staging.rglob('*.parts')):
   relative=folder.relative_to(staging)
   restored=staging/str(relative)[:-6]
   parts=sorted(folder.iterdir())
   numbers=[int(p.name[4:]) for p in parts]
   if not parts or numbers!=list(range(numbers[0],numbers[0]+len(numbers))):raise ValueError('Incomplete part sequence')
   with restored.open('xb') as out:
    for p in parts:
     with p.open('rb') as inp:shutil.copyfileobj(inp,out)
   report['reconstructed'].append(str(restored.relative_to(staging)))
  # Verify the full set before updating any imported asset or manifest.
  for name,r in expected.items():
   file=staging/name
   if not file.is_file() or file.stat().st_size!=int(r['bytes']) or digest(file)!=r['sha256']:raise ValueError('Integrity check failed: '+name)
   report['verified'].append({'path':name,'sha256':r['sha256'],'bytes':file.stat().st_size,'category':r['priority']})
  public=root/'public/assets';public.mkdir(parents=True,exist_ok=True)
  manifest=public/'library.json'
  old=json.loads(manifest.read_text()) if manifest.exists() else {'images':[]}
  images={x['name']:x for x in old['images']}
  for r in report['verified']:
   name=r['path'];file=staging/name;dest=target/Path(name).relative_to('assets')
   if dest.exists() and digest(dest)!=r['sha256']:raise ValueError('Preserve differing existing asset: '+name)
   dest.parent.mkdir(parents=True,exist_ok=True)
   if not dest.exists():shutil.copyfile(file,dest)
   if not r['category'].startswith(('01_','02_','04_')):continue
   if file.suffix.lower() not in ('.jpg','.jpeg','.png','.gif','.webp'):continue
   with file.open('rb') as inp:header=inp.read(16)
   if not image(header):raise ValueError('Invalid image signature: '+name)
   filename=r['sha256']+file.suffix.lower();out=public/'imported'/filename;out.parent.mkdir(exist_ok=True)
   if out.exists() and digest(out)!=r['sha256']:raise ValueError('Public asset integrity mismatch')
   if not out.exists():shutil.copyfile(file,out)
   images[name]={'name':name,'url':'/assets/imported/'+filename,'sha256':r['sha256'],'bytes':r['bytes'],'category':r['category']}
  board=images.get('assets/086_Board-Game.jpg',{}).get('url',old.get('board'))
  result={'version':1,'board':board,'images':sorted(images.values(),key=lambda x:x['name'])}
  temporary=public/'library.json.tmp';temporary.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n');os.replace(temporary,manifest)
  (root/'materials/package-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
 return {'packages':len(selected),'assetsVerified':len(report['verified']),'imagesImported':len(images),'reconstructed':report['reconstructed']}

if __name__=='__main__':
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('attachments',type=Path);parser.add_argument('--inventory',type=Path,required=True);parser.add_argument('--packages',type=Path,required=True);parser.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[1]);args=parser.parse_args()
 print(json.dumps(run(args.attachments,args.inventory,args.packages,args.root),ensure_ascii=False))
