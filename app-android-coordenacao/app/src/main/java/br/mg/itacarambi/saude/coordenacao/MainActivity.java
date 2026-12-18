package br.mg.itacarambi.saude.coordenacao;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Atlas Saúde para a coordenação: o sistema completo, com impressão, downloads e anexos do Android. */
public class MainActivity extends Activity {
    static final String SITE = "ferias-e-folgas.vercel.app";
    static final String INICIO = "https://" + SITE + "/";
    static final String TAG = "AtlasApp";
    static final int PEDIR_ARQUIVO = 10;

    private WebView web;
    private String ponte = "";
    private Dialog janela;          // relatório ou documento aberto por cima
    private WebView webJanela;
    private ValueCallback<Uri[]> aguardandoArquivo;
    private Uri foto;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        ponte = lerAsset("ponte.js");
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0B1020"));
        configurar(web);
        web.addJavascriptInterface(new Ponte(), "AtlasApp");
        web.setWebViewClient(new ClientePrincipal());
        web.setWebChromeClient(new Cromo());
        web.setDownloadListener((url, ua, disp, mime, tam) -> baixar(url));
        setContentView(web);
        web.loadUrl(INICIO);
    }

    private void configurar(WebView w) {
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " AtlasCoordenacao/" + BuildConfig.VERSION_NAME);
    }

    // ---------- navegação ----------
    private static boolean doSite(Uri u) {
        return "https".equals(u.getScheme()) && SITE.equals(u.getHost());
    }

    private void abrirFora(Uri u) {
        Log.i(TAG, "abrirFora " + u);
        String esquema = u.getScheme() == null ? "" : u.getScheme();
        if (!esquema.matches("https?|mailto|tel|whatsapp")) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            aviso("Nenhum aplicativo do celular abre este link.");
        }
    }

    private class ClientePrincipal extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (!r.isForMainFrame() || doSite(r.getUrl())) return false;
            abrirFora(r.getUrl());
            return true;
        }
        @Override public void onPageStarted(WebView v, String url, Bitmap i) { v.evaluateJavascript(ponte, null); }
        @Override public void onPageFinished(WebView v, String url) { v.evaluateJavascript(ponte, null); }
        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (!r.isForMainFrame()) return;
            v.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='background:#0B1020;color:#e2e8f0;"
                + "font-family:sans-serif;text-align:center;padding:35vh 24px 0'><h2>Sem conexão</h2><p>Confira a internet do celular e tente de novo.</p>"
                + "<a href='" + INICIO + "' style='display:inline-block;margin-top:12px;padding:12px 24px;border-radius:10px;background:#0f766e;color:#fff;text-decoration:none'>Tentar de novo</a>",
                "text/html", "utf-8", null);
        }
    }

    // ---------- diálogos, janelas e anexos ----------
    private class Cromo extends WebChromeClient {
        @Override public void onProgressChanged(WebView v, int p) { if (v == web) v.evaluateJavascript(ponte, null); }

        @Override public boolean onCreateWindow(WebView v, boolean dialogo, boolean gesto, Message resposta) {
            WebView nova = new WebView(MainActivity.this);
            configurar(nova);
            nova.getSettings().setUseWideViewPort(true);
            nova.getSettings().setLoadWithOverviewMode(true);
            nova.getSettings().setBuiltInZoomControls(true);
            nova.getSettings().setDisplayZoomControls(false);
            nova.setBackgroundColor(Color.WHITE);
            nova.setWebChromeClient(new Cromo());
            nova.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                    Uri u = r.getUrl();
                    if ("blob".equals(u.getScheme())) { baixar(u.toString()); fecharJanela(w); return true; }
                    if (doSite(u) || "about".equals(u.getScheme())) return false;
                    abrirFora(u);
                    fecharJanela(w);
                    return true;
                }
            });
            nova.setDownloadListener((url, ua, disp, mime, tam) -> { baixar(url); fecharJanela(nova); });
            mostrarJanela(nova);
            ((WebView.WebViewTransport) resposta.obj).setWebView(nova);
            resposta.sendToTarget();
            return true;
        }
        @Override public void onCloseWindow(WebView v) { fecharJanela(v); }

        @Override public boolean onJsAlert(WebView v, String u, String m, JsResult r) {
            new AlertDialog.Builder(MainActivity.this).setTitle("Atlas Saúde").setMessage(m)
                .setPositiveButton("OK", (d, x) -> r.confirm()).setOnCancelListener(d -> r.cancel()).show();
            return true;
        }
        @Override public boolean onJsConfirm(WebView v, String u, String m, JsResult r) {
            new AlertDialog.Builder(MainActivity.this).setTitle("Atlas Saúde").setMessage(m)
                .setPositiveButton("OK", (d, x) -> r.confirm()).setNegativeButton("Cancelar", (d, x) -> r.cancel())
                .setOnCancelListener(d -> r.cancel()).show();
            return true;
        }
        @Override public boolean onJsPrompt(WebView v, String u, String m, String padrao, JsPromptResult r) {
            EditText campo = new EditText(MainActivity.this);
            campo.setText(padrao);
            new AlertDialog.Builder(MainActivity.this).setTitle("Atlas Saúde").setMessage(m).setView(campo)
                .setPositiveButton("OK", (d, x) -> r.confirm(campo.getText().toString()))
                .setNegativeButton("Cancelar", (d, x) -> r.cancel()).setOnCancelListener(d -> r.cancel()).show();
            return true;
        }

        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (aguardandoArquivo != null) aguardandoArquivo.onReceiveValue(null);
            aguardandoArquivo = cb;
            Log.i(TAG, "escolherArquivo foto=" + aceitaFoto(p.getAcceptTypes()));
            foto = null;
            // "*/*": o Android não reconhece .pfx e alguns .xlsx pelo tipo
            Intent escolher = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            escolher.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            Intent tela = escolher; // direto no seletor de arquivos do Android
            if (aceitaFoto(p.getAcceptTypes())) {
                Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                try {
                    File pasta = new File(getCacheDir(), "fotos");
                    pasta.mkdirs();
                    foto = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".arquivos",
                        new File(pasta, "foto_" + System.currentTimeMillis() + ".jpg"));
                    cam.putExtra(MediaStore.EXTRA_OUTPUT, foto);
                    cam.setClipData(ClipData.newRawUri("", foto));
                    cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    tela = Intent.createChooser(escolher, "Escolher arquivo ou tirar foto");
                    tela.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
                } catch (Exception e) { foto = null; }
            }
            try { startActivityForResult(tela, PEDIR_ARQUIVO); }
            catch (ActivityNotFoundException e) { aguardandoArquivo = null; return false; }
            return true;
        }
    }

    private static boolean aceitaFoto(String[] tipos) {
        if (tipos != null) for (String t : tipos) if (t != null && (t.contains("image/") || t.contains(".jpg"))) return true;
        return false;
    }

    @Override
    protected void onActivityResult(int pedido, int resultado, Intent dados) {
        if (pedido != PEDIR_ARQUIVO) { super.onActivityResult(pedido, resultado, dados); return; }
        ValueCallback<Uri[]> cb = aguardandoArquivo;
        aguardandoArquivo = null;
        if (cb == null) return;
        Uri[] r = null;
        if (resultado == RESULT_OK) {
            if (dados != null && dados.getClipData() != null && dados.getData() == null && dados.getClipData().getItemCount() > 0
                && !dados.getClipData().getItemAt(0).getUri().equals(foto)) {
                r = new Uri[dados.getClipData().getItemCount()];
                for (int i = 0; i < r.length; i++) r[i] = dados.getClipData().getItemAt(i).getUri();
            } else if (dados != null && dados.getData() != null) r = new Uri[]{dados.getData()};
            else if (foto != null) r = new Uri[]{foto};
        }
        cb.onReceiveValue(r);
    }

    private void mostrarJanela(WebView w) {
        fecharJanela(webJanela);
        LinearLayout caixa = new LinearLayout(this);
        caixa.setOrientation(LinearLayout.VERTICAL);
        caixa.setBackgroundColor(Color.WHITE);
        LinearLayout barra = new LinearLayout(this);
        barra.setGravity(Gravity.END);
        barra.setBackgroundColor(Color.parseColor("#0B1020"));
        Button imprimir = new Button(this, null, android.R.attr.borderlessButtonStyle);
        imprimir.setText("Imprimir / PDF");
        imprimir.setTextColor(Color.WHITE);
        imprimir.setOnClickListener(x -> imprimir(w));
        Button fechar = new Button(this, null, android.R.attr.borderlessButtonStyle);
        fechar.setText("Fechar");
        fechar.setTextColor(Color.WHITE);
        fechar.setOnClickListener(x -> fecharJanela(w));
        barra.addView(imprimir);
        barra.addView(fechar);
        caixa.addView(barra, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        caixa.addView(w, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        Dialog d = new Dialog(this, R.style.Tema);
        d.setContentView(caixa);
        d.setOnCancelListener(x -> fecharJanela(w));
        janela = d;
        webJanela = w;
        d.show();
    }

    private void fecharJanela(WebView w) {
        if (w == null || w != webJanela) return;
        Dialog d = janela;
        janela = null;
        webJanela = null;
        d.dismiss();
        w.postDelayed(() -> { ((ViewGroup) w.getParent()).removeView(w); w.destroy(); }, 500);
    }

    // ---------- impressão ----------
    private void imprimir(WebView w) {
        String nome = w.getTitle() == null || w.getTitle().isEmpty() || w.getTitle().startsWith("about:") ? "Atlas Saúde" : w.getTitle();
        Log.i(TAG, "imprimir " + nome);
        ((PrintManager) getSystemService(Context.PRINT_SERVICE)).print(nome, w.createPrintDocumentAdapter(nome),
            new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
    }

    // ---------- downloads ----------
    private void baixar(String url) {
        Log.i(TAG, "baixar " + url.substring(0, Math.min(60, url.length())));
        if (url.startsWith("blob:") || url.startsWith("data:")) {
            web.evaluateJavascript("window.__atlasSalvar && __atlasSalvar(" + org.json.JSONObject.quote(url) + ",'')", null);
        } else abrirFora(Uri.parse(url));
    }

    private class Ponte {
        @JavascriptInterface public void imprimir(boolean daJanela) {
            runOnUiThread(() -> {
                WebView w = daJanela ? webJanela : web;
                // espera a janela desenhar antes de montar as páginas
                if (w != null) w.postDelayed(() -> { if (w == web || w == webJanela) MainActivity.this.imprimir(w); }, 600);
            });
        }
        @JavascriptInterface public void falhou(String m) { runOnUiThread(() -> aviso("Não foi possível salvar o arquivo: " + m)); }
        @JavascriptInterface public void salvar(String nome, String mime, String b64) {
            try {
                String tipo = mime == null || mime.isEmpty() ? "application/octet-stream" : mime.split(";")[0].trim();
                String n = nome == null ? "" : nome.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
                if (n.isEmpty()) {
                    String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(tipo);
                    n = "Atlas_" + new SimpleDateFormat("yyyy-MM-dd_HHmmss", Locale.ROOT).format(new Date()) + (ext == null ? "" : "." + ext);
                }
                byte[] dados = Base64.decode(b64, Base64.DEFAULT);
                Uri uri = gravar(n, tipo, dados);
                String rotulo = n;
                Log.i(TAG, "salvo " + n + " " + dados.length + " " + tipo);
                runOnUiThread(() -> arquivoSalvo(uri, rotulo, tipo));
            } catch (Exception e) {
                Log.e(TAG, "salvar", e);
                falhou(String.valueOf(e.getMessage()));
            }
        }
    }

    private Uri gravar(String nome, String tipo, byte[] dados) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, nome);
            v.put(MediaStore.MediaColumns.MIME_TYPE, tipo);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Atlas Saude");
            Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (u == null) throw new Exception("sem acesso à pasta Downloads");
            try (OutputStream o = getContentResolver().openOutputStream(u)) { o.write(dados); }
            return u;
        }
        File f = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), nome);
        try (FileOutputStream o = new FileOutputStream(f)) { o.write(dados); }
        return FileProvider.getUriForFile(this, getPackageName() + ".arquivos", f);
    }

    private void arquivoSalvo(Uri uri, String nome, String tipo) {
        if (isFinishing()) return;
        new AlertDialog.Builder(this).setTitle("Arquivo salvo")
            .setMessage(nome + (Build.VERSION.SDK_INT >= 29 ? "\n\nEstá em Downloads, na pasta Atlas Saude." : ""))
            .setPositiveButton("Abrir", (d, x) -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, tipo).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); }
                catch (ActivityNotFoundException e) { aviso("Nenhum aplicativo do celular abre este tipo de arquivo."); }
            })
            .setNeutralButton("Compartilhar", (d, x) -> {
                Intent i = new Intent(Intent.ACTION_SEND).setType(tipo).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                i.setClipData(ClipData.newRawUri("", uri));
                startActivity(Intent.createChooser(i, "Compartilhar"));
            })
            .setNegativeButton("Fechar", null).show();
    }

    // ---------- ciclo de vida ----------
    @Override public void onBackPressed() {
        web.evaluateJavascript("window.__atlasVoltar ? __atlasVoltar() : 'sair'", r -> { if (r == null || r.contains("sair") || r.equals("null")) moveTaskToBack(true); });
    }
    @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }
    @Override protected void onDestroy() {
        fecharJanela(webJanela);
        if (web != null) { web.setVisibility(View.GONE); ((ViewGroup) web.getParent()).removeView(web); web.destroy(); }
        super.onDestroy();
    }

    private void aviso(String m) { Toast.makeText(this, m, Toast.LENGTH_LONG).show(); }
    private String lerAsset(String nome) {
        try (InputStream i = getAssets().open(nome)) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            for (int n; (n = i.read(b)) > 0; ) o.write(b, 0, n);
            return o.toString("UTF-8");
        } catch (Exception e) { return ""; }
    }
}
