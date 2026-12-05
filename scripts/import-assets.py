#!/usr/bin/env python3
"""Copy image assets from a local ZIP, never executing archive contents."""
import argparse, hashlib, json, os, stat, zipfile
from pathlib import Path, PurePosixPath
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('archive',type=Path)
parser.add_argument('--board',help='Exact path of the board image inside the ZIP')
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]/'public'/'assets'
target=root/'imported'
limit=1024*1024*1024
allowed={'.png','.jpg','.jpeg','.webp','.gif'}
with zipfile.ZipFile(args.archive) as z:
    entries=z.infolist()
    if len(entries)>10000: raise SystemExit('Archive has too many entries')
    if sum(x.file_size for x in entries)>limit: raise SystemExit('Uncompressed archive exceeds 1 GiB')
    for entry in entries:
        path=PurePosixPath(entry.filename.replace('\\','/'))
        if path.is_absolute() or '..' in path.parts or ':' in str(path) or stat.S_ISLNK(entry.external_attr>>16):
            raise SystemExit('Unsafe archive entry; nothing imported')
        if entry.flag_bits & 1: raise SystemExit('Encrypted archives are unsupported')
        if entry.file_size>128*1024*1024: raise SystemExit('An entry exceeds 128 MiB')
        if entry.file_size>1024*1024 and entry.file_size/max(1,entry.compress_size)>500:
            raise SystemExit('Suspicious compression ratio')
    images=[]
    for entry in entries:
        suffix=PurePosixPath(entry.filename).suffix.lower()
        if entry.is_dir() or suffix not in allowed: continue
        content=z.read(entry)
        # Reject executable/polyglot text masquerading as an image.
        signatures=[content.startswith(b'\x89PNG\r\n\x1a\n'),content.startswith(b'\xff\xd8\xff'),content[:6] in (b'GIF87a',b'GIF89a'),content[:4]==b'RIFF' and content[8:12]==b'WEBP']
        if not any(signatures): continue
        digest=hashlib.sha256(content).hexdigest()
        name=digest+suffix
        images.append({'name':entry.filename,'url':'/assets/imported/'+name,'sha256':digest,'bytes':len(content)})
        target.mkdir(parents=True,exist_ok=True)
        dest=target/name
        if not dest.exists():
            with dest.open('xb') as out: out.write(content)
    board=next((x['url'] for x in images if x['name']==args.board),None)
    if args.board and not board: raise SystemExit('Board image not found; images copied but existing manifest preserved')
    old={'images':[]}
    manifest=root/'library.json'
    if manifest.exists(): old=json.loads(manifest.read_text())
    combined={x['url']:x for x in old.get('images',[])}
    combined.update({x['url']:x for x in images})
    result={'version':1,'board':board or old.get('board'),'images':list(combined.values())}
    root.mkdir(parents=True,exist_ok=True)
    temp=root/'library.json.tmp'
    temp.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
    os.replace(temp,manifest)
    print(f'Imported {len(images)} images. Total {len(combined)}. Board: {bool(result["board"])}')
