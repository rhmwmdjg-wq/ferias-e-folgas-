# Teste no Android virtual: abre o app e confere login, impressão, download, link externo e voltar.
import json, subprocess, time, urllib.request, websocket, sys, os
PK = 'br.mg.itacarambi.saude.coordenacao'
def adb(*a): return subprocess.run(['adb', *a], capture_output=True, text=True).stdout
def foto(n):
    os.makedirs('telas', exist_ok=True)
    open('telas/' + n + '.png', 'wb').write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout)
def log(): return adb('logcat', '-d', '-s', 'AtlasApp:*')
def resumida(): return ' '.join(l for l in topo().splitlines() if 'ResumedActivity' in l)
def topo(): return adb('shell', 'dumpsys', 'activity', 'activities')
falhas = []
def confere(nome, ok, extra=''):
    print(('OK    ' if ok else 'FALHA ') + nome, extra, flush=True)
    if not ok: falhas.append(nome)
adb('logcat', '-c'); adb('shell', 'am', 'start', '-W', '-n', PK + '/.MainActivity'); time.sleep(25)
foto('1_login')
pid = adb('shell', 'pidof', PK).strip()
adb('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + pid)
def js(expr):
    alvos = json.load(urllib.request.urlopen('http://127.0.0.1:9333/json'))
    alvo = [t for t in alvos if 'vercel.app' in t['url'] and t['type'] == 'page'][0]
    ws = websocket.create_connection(alvo['webSocketDebuggerUrl'], suppress_origin=True, timeout=20)
    ws.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': expr, 'userGesture': True, 'returnByValue': True}}))
    while True:
        r = json.loads(ws.recv())
        if r.get('id') == 1: ws.close(); return r['result']
def val(e): return js(e).get('result', {}).get('value')
def voltar_app():
    for _ in range(3):
        if PK in [l for l in topo().splitlines() if 'ResumedActivity' in l][0]: return
        adb('shell', 'input', 'keyevent', '4'); time.sleep(2)
    adb('shell', 'am', 'start', '-n', PK + '/.MainActivity'); time.sleep(2)
confere('página abriu', val("document.title") == 'Atlas Saúde', str(val("document.title")))
confere('login na tela', val("!!document.getElementById('inputUser') && getComputedStyle(document.getElementById('login-screen')).display!=='none'") is True)
confere('ponte ligada', val('!!window.__atlasPonte') is True)
confere('convite do servidor escondido', val("document.querySelector('#login-screen a[href=\"servidor.html\"]').offsetParent===null") is True)
js("docBaixarBytes(new TextEncoder().encode('%PDF-1.4 teste'),'Teste ofício.pdf')"); time.sleep(3)
confere('download de PDF', 'salvo Teste ofício.pdf 14 application/pdf' in log()); foto('2_salvo')
confere('arquivo em Downloads', 'Teste' in adb('shell', 'ls', '/sdcard/Download/Atlas\\ Saude/'))
adb('shell', 'input', 'keyevent', '4'); time.sleep(1)
js("var w=window.open('','_blank');w.document.write('<!DOCTYPE html><html><head><title>Relatório teste</title></head><body><h1>Relatório de teste</h1><script>window.onload=function(){window.print()}<\\/script></body></html>');w.document.close()")
time.sleep(8)
confere('relatório abre a impressão', 'imprimir Relatório teste' in log() and 'printspooler' in resumida())
foto('3_impressao')
def tocar(texto):
    # toca no primeiro elemento da tela com esse texto
    import re
    adb('shell', 'uiautomator', 'dump', '/sdcard/t.xml'); x = adb('shell', 'cat', '/sdcard/t.xml')
    for no in re.findall(r'<node [^>]*>', x):
        if re.search(texto, no, re.I):
            m = [int(v) for v in re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', no).groups()]
            adb('shell', 'input', 'tap', str((m[0] + m[2]) // 2), str((m[1] + m[3]) // 2)); return True
    return False
if tocar('Select a printer'):
    time.sleep(2); tocar('Save as PDF'); time.sleep(8)
foto('3b_previa')
adb('shell', 'input', 'keyevent', '4'); time.sleep(3); foto('4_janela')
adb('shell', 'input', 'keyevent', '4'); time.sleep(2)
js("var w2=window.open('','_blank');w2.location.href=URL.createObjectURL(new Blob(['%PDF-1.4 abc'],{type:'application/pdf'}))"); time.sleep(5); foto('5_pdf_aberto')
confere('abrir PDF', '12 application/pdf' in log())
adb('shell', 'input', 'keyevent', '4'); time.sleep(1)
js("window.open('https://wa.me/5538999999999?text=oi','_blank','noopener')"); time.sleep(5)
confere('WhatsApp abre fora do app', 'abrirFora https://wa.me/' in log()); foto('6_whatsapp')
voltar_app()
for nome, aceita in (('arquivo .pfx', '.pfx'), ('atestado com câmera', 'image/*,application/pdf')):
    js("var i=document.createElement('input');i.type='file';i.accept='" + aceita + "';document.body.appendChild(i);i.click()"); time.sleep(6)
    foto('7_' + aceita[1:4].replace('/', ''))
    print(resumida())
    if 'image' in aceita: tocar('text="Files"'); time.sleep(5); foto('7_mag_arquivos')
    confere('escolher ' + nome, 'documentsui' in resumida().lower())
    voltar_app()
voltar_app()
js("window.__n='';var k=document.createElement('input');k.type='file';k.accept='.pdf';k.onchange=function(){window.__n=k.files[0].name+' '+k.files[0].size};document.body.appendChild(k);k.click()"); time.sleep(6)
tocar('Teste of'); time.sleep(4); foto('8_selecionado')
confere('arquivo escolhido chega ao Atlas', val('window.__n') == 'Teste ofício.pdf 14', str(val('window.__n')))
voltar_app()
js("document.querySelector('.modal-bg').classList.add('open')"); time.sleep(1)
adb('shell', 'input', 'keyevent', '4'); time.sleep(2)
confere('voltar fecha a janela aberta', val("document.querySelectorAll('.modal-bg.open').length") == 0)
confere('app não travou', adb('shell', 'pidof', PK).strip() == pid)
print(log()); print(adb('logcat', '-d', '-b', 'crash')[-3000:])
sys.exit(1 if falhas else 0)
