import csv,hashlib,importlib.util,json,tempfile,unittest,zipfile
from pathlib import Path
spec=importlib.util.spec_from_file_location('import_packages',Path(__file__).resolve().parents[1]/'scripts/import-packages.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
class ImportTests(unittest.TestCase):
 def prepare(self,root,unsafe=False,wrong_hash=False):
  attachments=root/'attachments';attachments.mkdir();(root/'materials').mkdir()
  body=b'\x89PNG\r\n\x1a\n'+b'fixture'
  name='assets/board.png';archive=attachments/'one.zip'
  with zipfile.ZipFile(archive,'w') as z:
   z.writestr('assets/board.png.parts/part001',body[:8]);z.writestr('assets/board.png.parts/part002',body[8:])
   if unsafe:z.writestr('../escape.txt',b'no')
  inv=root/'inventory.csv';pkg=root/'packages.csv'
  with inv.open('w') as f:
   w=csv.DictWriter(f,fieldnames=['path','bytes','sha256','priority']);w.writeheader();w.writerow({'path':name,'bytes':len(body),'sha256':'0'*64 if wrong_hash else hashlib.sha256(body).hexdigest(),'priority':'01_board_and_ui'})
  with pkg.open('w') as f:
   w=csv.DictWriter(f,fieldnames=['archive','bytes','files']);w.writeheader();w.writerow({'archive':'one.zip','bytes':archive.stat().st_size,'files':3 if unsafe else 2})
  return attachments,inv,pkg
 def test_parts_verified_and_repeatable(self):
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);args=self.prepare(root);a=module.run(*args,root);self.assertEqual(a['assetsVerified'],1);self.assertEqual(len(a['reconstructed']),1)
   before=(root/'public/assets/library.json').read_bytes();module.run(*args,root);self.assertEqual((root/'public/assets/library.json').read_bytes(),before)
 def test_bad_hash_never_publishes_manifest(self):
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);args=self.prepare(root,wrong_hash=True)
   with self.assertRaisesRegex(ValueError,'Integrity check'):module.run(*args,root)
   self.assertFalse((root/'public/assets/library.json').exists())
 def test_traversal_is_rejected(self):
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);args=self.prepare(root,unsafe=True)
   with self.assertRaisesRegex(ValueError,'Unsafe archive path'):module.run(*args,root)
   self.assertFalse((root/'escape.txt').exists())
if __name__=='__main__':unittest.main()
