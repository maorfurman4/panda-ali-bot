# Renders a list carousel by hand-picked photos. usage: python3 carousel/list/make.py <theme dir with spec.json and use/<img>.jpg> -> <dir>/out/slide1..N+2.jpg
import os, subprocess, sys, json
R=os.path.dirname(os.path.abspath(__file__)); H=os.path.abspath(sys.argv[1]); U=f"file://{H}/use"; PU=f"file://{R}"
SP=json.load(open(f"{H}/spec.json"))
FONT=f"file://{os.path.expanduser('~')}/Library/Fonts/Heebo-VariableFont_wght.ttf"
P=[(p["img"],p["name"],p["line"],"") for p in SP["products"]]
N=len(P)
CSS=f"""@font-face{{font-family:H;src:url('{FONT}');font-weight:100 900}}
*{{margin:0;box-sizing:border-box}}html,body{{width:1080px;height:1350px;overflow:hidden}}
body{{font-family:H,sans-serif;direction:rtl;position:relative;padding:56px 64px}}
.brand{{display:flex;align-items:center;gap:12px;font-size:30px;font-weight:700}}
.brand img{{width:52px;height:52px;border-radius:50%}}
.pill{{display:inline-block;background:#141414;color:#FFD23F;font-weight:800;font-size:30px;padding:10px 26px;border-radius:999px}}
"""
def page(bg,body,fg="#141414"):
    return f"<!doctype html><meta charset=utf-8><style>{CSS}body{{background:{bg};color:{fg}}}</style>{body}"
out=[]
cover=f"""<div class=brand style="color:#fff"><img src="{PU}/panda-thumb.png">פנדה דילים</div>
<div style="position:absolute;top:150px;right:64px;left:64px">
 <div style="font-size:400px;font-weight:900;color:#FFD23F;line-height:.85">{N}</div>
 <div style="font-size:104px;font-weight:900;line-height:1.02;color:#fff;text-wrap:balance">{SP["title"]}</div>
</div>
<div style="position:absolute;bottom:120px;left:50px;font-size:380px;line-height:1;transform:scaleX({SP.get("flip",-1)})">{SP["emoji"]}</div>
<div style="position:absolute;bottom:56px;right:64px" class=pill>החליקו →</div>"""
out.append(page("#141414",cover))
for i,(img,name,line,sold) in enumerate(P,1):
    yellow=i%2==0
    bg="#FFD23F" if yellow else "#FFF6E6"
    numbg,numfg=("#141414","#FFD23F") if yellow else ("#FFD23F","#141414")
    fit="cover"
    b=f"""<div class=brand><img src="{PU}/panda-thumb.png">פנדה דילים</div>
<div style="position:absolute;top:140px;right:64px;left:64px;height:760px;background:#fff;border:7px solid #141414;border-radius:36px;box-shadow:14px 14px 0 #141414;overflow:hidden;transform:rotate({-1.2 if i%2 else 1.2}deg)">
 <img src="{U}/{img}.jpg" style="position:relative;width:100%;height:100%;object-fit:{fit}">
</div>
<div style="position:absolute;top:96px;left:44px;width:190px;height:190px;border-radius:50%;background:{numbg};color:{numfg};border:7px solid #141414;display:flex;align-items:center;justify-content:center;font-size:130px;font-weight:900;line-height:1">{i}</div>
<div style="position:absolute;top:950px;right:64px;left:64px">
 <div style="font-size:74px;font-weight:900;line-height:1.05;text-wrap:balance">{name}</div>
 <div style="font-size:40px;font-weight:500;line-height:1.3;margin-top:18px;text-wrap:balance">{line}</div>
</div>
"""
    out.append(page(bg,b))
close=f"""<div class=brand><img src="{PU}/panda-thumb.png">פנדה דילים</div>
<div style="position:absolute;top:200px;right:64px;left:64px">
 <div style="font-size:96px;font-weight:900;line-height:1.05;text-wrap:balance">כל הקישורים למוצרים <span style="background:#FFD23F;padding:0 12px">נמצאים בביו</span></div>
 <div style="font-size:46px;font-weight:600;margin-top:40px;line-height:1.35">שמרו את הפוסט 🔖<br>{SP["send"]}</div>
</div>
<img src="{PU}/panda-bags.png" style="position:absolute;bottom:90px;left:80px;width:440px;border-radius:50%">"""
out.append(page("#FFF6E6",close))
CH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
os.makedirs(f"{H}/out",exist_ok=True)
for n,html in enumerate(out,1):
    f=f"{H}/out/s{n}.html"; open(f,"w").write(html)
    subprocess.run([CH,"--headless=new","--disable-gpu","--hide-scrollbars","--force-device-scale-factor=1","--allow-file-access-from-files","--window-size=1080,1350",f"--screenshot={H}/out/s{n}.png",f"file://{f}"],check=True,capture_output=True,timeout=60)
    subprocess.run(["ffmpeg","-nostdin","-loglevel","error","-y","-i",f"{H}/out/s{n}.png","-q:v","2",f"{H}/out/slide{n}.jpg"],check=True)
print(len(out))
