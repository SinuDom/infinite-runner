import sys
from PIL import Image
n,k,c=sys.argv[1],int(sys.argv[2]),int(sys.argv[3])
I=[Image.open(f'{n}_{i}.png') for i in range(k)]; w=1920//c; h=round(I[0].height*w/I[0].width)
W=Image.new('RGB',(1920,h*((k+c-1)//c)))
for i,im in enumerate(I): W.paste(im.resize((w,h)),(w*(i%c),h*(i//c)))
W.save(n+'_sheet.png')
