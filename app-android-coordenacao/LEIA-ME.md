# Atlas Saúde – Coordenação (Android)

Aplicativo com o Atlas Saúde completo (`https://ferias-e-folgas.vercel.app`), para a coordenação e os gestores.
Cada pessoa entra com o próprio usuário e senha; o que ela vê é definido pela conta, como no computador.

- As telas vêm do site: mudanças no Atlas chegam ao app na hora. Só é preciso gerar APK novo ao alterar esta pasta.
- `MainActivity.java` cuida da parte Android: impressão, downloads, anexos, câmera e links externos (WhatsApp).
- `assets/ponte.js` liga a página ao Android.
- O GitHub Actions compila, testa num Android virtual (`testes/emulador.py`) e, no ramo `main`, publica em Releases.
- Para lançar uma versão nova, aumente `versionCode` e `versionName` em `app/build.gradle`.
