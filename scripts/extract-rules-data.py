"""Extract declarative rule data only; no Lua is executed."""
import json,re
from pathlib import Path
root=Path(__file__).resolve().parents[1];s=(root/'materials/source/global.lua').read_text()
def scalars(body):return {k:json.loads(v) for k,v in re.findall(r'\b(\w+)\s*=\s*("[^"]*"|true|false|\d+)',body)}
leaders={name:scalars(body) for name,body in re.findall(r'^\s*\["([^"]+)"\]\s*=\s*\{([^\n]+)\}',s[s.index('LeaderInfo={'):s.index('}--LeaderInfo')],re.M)}
leaders={k:v for k,v in leaders.items() if v.get('Game') in ('Base','RotE')}
missions={name:scalars(body.split('Tags=')[0]) for name,body in re.findall(r'^\s*\["([^"]+)"\]\s*=\s*\{([^\n]+)\}',s[s.index('MissionInfo = {'):s.index('}--MissionInfo')],re.M)}
a=s.index('SystemMap={');b=s.index('Locations = {}',a)
matrix={name:{k:int(v) for k,v in re.findall(r'\["([^"]+)"\]=(\d+)',body)} for name,body in re.findall(r'^\s*\["([^"]+)"\]=\{([^\n]+)\}',s[a:b],re.M)}
assert len(matrix)==32
for a in matrix:
 for b in matrix:assert matrix[a][b]==matrix[b][a]
adjacency={a:[b for b,v in row.items() if v==1] for a,row in matrix.items()}
block=s[s.index('function GetLeadersFromActionCard'):s.index('function GetLeadersFromActionCard')+18000]
recruitment={}
for name,body in re.findall(r'(?:if|elseif) ActionCard.getName\(\) == "([^"]+)" then(.*?)(?=(?:elseif ActionCard.getName|end--function))',block,re.S):
 names=[]
 for values in re.findall(r'return \{([^}]+)\}',body):
  for leader in re.findall(r'"([^"]+)"',values):
   if leader in leaders and leader not in names:names.append(leader)
 recruitment[name]=names
result={'recruitment':recruitment,'leaders':leaders,'missions':missions,'adjacency':adjacency,'source':'Literal declarations in supplied TTS global.lua; long-distance matrix values deliberately unused. Adjacency is the symmetric distance-1 graph.'}
(root/'shared/rules-data.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(len(leaders),'leaders;',len(missions),'mission declarations; 32-system symmetric adjacency')
