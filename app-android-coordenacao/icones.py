# Gera os ícones a partir do icon-512.png do Atlas Saúde (rodar dentro de app-android-coordenacao).
import os
from PIL import Image
img = Image.open('../icon-512.png').convert('RGB')
for dens, t in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
    pasta = 'app/src/main/res/mipmap-' + dens
    os.makedirs(pasta, exist_ok=True)
    img.resize((t, t), Image.LANCZOS).save(pasta + '/ic_launcher.png')
    f = round(t * 108 / 48)
    img.resize((f, f), Image.LANCZOS).save(pasta + '/ic_fundo.png')
