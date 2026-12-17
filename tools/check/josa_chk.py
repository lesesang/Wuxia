# 〈대협〉처럼 성별이나 이름으로 바뀌는 자리표시 뒤에 조사를 붙박아 적어, 어느 한쪽에서 조사가 틀어지는 곳을 찾는다.
# 그런 자리에는 〈대협:은/는〉처럼 받침을 타는 꼴을 쓴다. 사건 상대와 적의 이름 뒤 조사가 받침과 어긋난 곳도 찾는다.
# 이름을 바꾼 뒤에 돌린다. 걸린 것이 없으면 "깨끗"을 찍는다.
#   python3 tools/check/josa_chk.py
import os
os.chdir(os.path.abspath(os.path.join(os.path.dirname(__file__),"..","..")))
import json,glob,re
src=open('www/js/rules.js').read()
words={}
for m in re.finditer(r'([가-힣]+): \["([^"]+)", "([^"]+)"\]',src.split('const PERSON_WORDS = {')[1].split('};')[0]):
  words[m.group(1)]=(m.group(2),m.group(3))
words['성대협']=('X 대협','X 여협'); words['성소협']=('X 소협','X 소저')
def jong(w):
  c=ord(w[-1])-0xAC00
  if not 0<=c<11172: return None
  return c%28
def cls(w,p):
  j=jong(w)
  if p in('으로','로'): return 'R' if j in (0,8) else 'E'
  return 'J' if j else 'N'
VAR={'이름','성명','성'}
out=[]
for f in glob.glob('www/data/*.json'):
  s=open(f).read()
  for m in re.finditer(r'〈([^〉:]+)〉(은|는|이|가|을|를|과|와|으로|로|아|야|이여|이라|라)(?![가-힣])',s):
    w,p=m.group(1),m.group(2)
    if w in VAR: out.append((f,w,p,s[m.start()-30:m.end()+10])); continue
    if w in words:
      a,b=words[w]
      want='E' if p=='으로' else 'R' if p=='로' else 'J' if p in('은','이','을','과','아','이여','이라') else 'N'
      if cls(a,p)!=want or cls(b,p)!=want:
        out.append((f,w,p,s[m.start()-30:m.end()+10]))
# 사건 상대와 적의 이름(별호 뒤의 이름) 뒤에 붙은 조사
foes=set()
def walk(o):
  if isinstance(o,dict):
    for k,v in o.items():
      if k=='foe' and isinstance(v,str): foes.add(v)
      else: walk(v)
  elif isinstance(o,list):
    for x in o: walk(x)
for f in glob.glob('www/data/events*.json'): walk(json.load(open(f)))
foes|={v['name'] for v in json.load(open('www/data/enemies.json')).values()}
names={n.split()[-1] for n in foes if len(n.split())>1 and re.fullmatch(r'[가-힣]{2,4}',n.split()[-1])}
VERB={'상한다','당한다','왕백로'}  # 이름이 말끝이나 다른 이름과 겹치는 곳
for f in glob.glob('www/data/*.json'):
  if f.endswith('art.json'): continue
  s=open(f).read()
  for n in names:
    j=jong(n)
    bad=r'(가|를|는|와|다[.,]|였다)' if j==8 else r'(가|를|는|와|다[.,]|였다|로[ ,.])' if j else r'(이 |을 |은 |과 |이다|이었다|으로)'
    for m in re.finditer(r'(?<![가-힣])'+re.escape(n)+bad,s):
      if s[m.start():m.start()+len(n)+1] in VERB: continue
      if any(x.startswith(n+m.group(1)[0]) for x in names): continue  # 더 긴 이름의 앞부분
      out.append((f,n,m.group(1),s[m.start()-20:m.end()+6]))
for o in out: print(o[0].split('/')[-1],o[1],o[2],repr(o[3]))
print(f"{len(out)}곳" if out else "깨끗")
