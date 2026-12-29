# porters.sh name spec : front, back and side view of a line of porters
S=/tmp/claude-0/s/557390522381/scratchpad/shots
W=$(node -e 'console.log(-0.6*(process.argv[1].split("/").length-1))' "$2")
export SIZE=1600x640
node dev/shot.cjs $S/$1_0.png "0,-1.45,${3:-4.6},0,-0.03,${4:-},3,${5:-34},$2|$W|0|1.2|3.14159" &
node dev/shot.cjs $S/$1_1.png "0,-1.45,${3:-4.6},0,-0.03,${4:-},3,${5:-34},$2|$W|0|1.2|${6:-0.6}" & wait
python3 -c "
from PIL import Image
a=[Image.open('$S/$1_%d.png'%i).convert('RGB') for i in (0,1)];o=Image.new('RGB',(1600,1280));o.paste(a[0],(0,0));o.paste(a[1],(0,640));o.save('$S/$1.png')"
