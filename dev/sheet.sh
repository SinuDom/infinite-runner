# sheet.sh name view...  renders the views side by side and joins exactly those files into one picture
S=/tmp/claude-0/s/557390522381/scratchpad/shots; n=$1; shift; i=0
for v in "$@"; do node dev/shot.cjs "$S/${n}_$i.png" "$v" & i=$((i+1)); done; wait
python3 - "$S" "$n" $# <<'P'
import sys
from PIL import Image
S,n,c=sys.argv[1:]; c=int(c)
im=[Image.open(f'{S}/{n}_{i}.png').convert('RGB') for i in range(c)]
if c==1: o=im[0]
else:
  im=[i.resize((960,540)) for i in im]; o=Image.new('RGB',(1920,540*((c+1)//2)))
  for i,m in enumerate(im): o.paste(m,((i%2)*960,(i//2)*540))
o.save(f'{S}/{n}.png')
P
