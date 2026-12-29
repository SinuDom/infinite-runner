# grid.py out.png in...: joins pictures into one, two per row
import sys
from PIL import Image
im=[Image.open(f).convert('RGB').resize((960,540)) for f in sys.argv[2:]]; o=Image.new('RGB',(1920,540*((len(im)+1)//2)))
for i,m in enumerate(im): o.paste(m,((i%2)*960,(i//2)*540))
o.save(sys.argv[1])
