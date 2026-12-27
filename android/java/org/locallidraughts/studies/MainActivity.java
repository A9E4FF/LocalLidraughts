package org.locallidraughts.studies;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.res.Configuration;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;

/** One window with a web view. The pages come from the app itself (assets/web, built from android/web), never from the internet. */
public class MainActivity extends Activity {
  /** The address Android reserves for pages that come from an app. */
  static final String HOST = "appassets.androidplatform.net";
  private static final int PICK = 1;
  private Store store;
  private WebView web;
  private boolean ready;
  /** Calls for the page that came before it was ready. */
  private final List<String> waiting = new ArrayList<>();

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    store = new Store(new File(getFilesDir(), "studies"));
    web = new WebView(this);
    web.setBackgroundColor(getColor(R.color.page));
    web.getSettings().setJavaScriptEnabled(true);
    web.getSettings().setDomStorageEnabled(true);
    web.getSettings().setAllowFileAccess(false);
    web.getSettings().setAllowContentAccess(false);
    web.getSettings().setTextZoom(100);
    web.setVerticalScrollBarEnabled(false);
    web.addJavascriptInterface(new Phone(), "Phone");
    web.setWebViewClient(new Pages());
    setContentView(web);
    web.loadUrl("https://" + HOST + "/index.html" + (state == null ? "" : "#again"));
    if (state == null) take(getIntent());
  }

  @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); take(intent); }

  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

  @Override public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); web.setBackgroundColor(getColor(R.color.page)); call("App.night()"); }

  @Override public void onBackPressed() {
    if (!ready) { super.onBackPressed(); return; }
    web.evaluateJavascript("App.back()", new ValueCallback<String>() {
      @Override public void onReceiveValue(String closed) { if (!"true".equals(closed)) finish(); }
    });
  }

  private void call(String js) { if (ready) web.evaluateJavascript(js, null); else waiting.add(js); }

  // ---- files ----
  /** A file opened from another app or shared with this one. */
  private void take(Intent intent) {
    if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
    String action = intent.getAction();
    if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) read(Collections.singletonList(intent.getData()));
    else if (Intent.ACTION_SEND.equals(action)) {
      Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
      if (u != null) read(Collections.singletonList(u));
    } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
      List<Uri> all = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
      if (all != null) read(all);
    }
  }

  private void pick() {
    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
    try { startActivityForResult(i, PICK); }
    catch (ActivityNotFoundException e) { android.widget.Toast.makeText(this, "This phone has no app for choosing files.", android.widget.Toast.LENGTH_LONG).show(); }
  }

  @Override protected void onActivityResult(int request, int result, Intent data) {
    if (request != PICK || result != RESULT_OK || data == null) return;
    List<Uri> all = new ArrayList<>();
    ClipData several = data.getClipData();
    if (several != null) for (int i = 0; i < several.getItemCount(); i++) all.add(several.getItemAt(i).getUri());
    else if (data.getData() != null) all.add(data.getData());
    read(all);
  }

  /** Copies the files into the app, away from the main thread: a file may first have to come from a cloud drive. */
  private void read(final List<Uri> files) {
    final Thread t = new Thread() {
      @Override public void run() {
        final JSONArray ids = new JSONArray();
        int failed = 0;
        for (Uri u : files) {
          try {
            if (u == null || !"content".equals(u.getScheme())) throw new IOException("not handed over by another app");
            InputStream in = getContentResolver().openInputStream(u);
            if (in == null) throw new IOException("empty");
            try { ids.put(store.add(in, nameOf(u))); } finally { in.close(); }
          } catch (IOException | RuntimeException e) { failed++; }
        }
        final String js = "App.opened(" + ids + "," + failed + ")";
        runOnUiThread(new Runnable() { @Override public void run() { if (!isDestroyed()) call(js); } });
      }
    };
    t.start();
  }

  private String nameOf(Uri u) {
    try (Cursor c = getContentResolver().query(u, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
      if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
    } catch (RuntimeException e) { /* this app gives no name */ }
    return u.getLastPathSegment();
  }

  // ---- for the pages ----
  /** window.Phone in android/web/viewer.ts. */
  public final class Phone {
    @JavascriptInterface public String list() { return store.list(); }
    @JavascriptInterface public void remove(String id) { store.remove(id); }
    @JavascriptInterface public boolean night() { return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES; }
    @JavascriptInterface public void open() { runOnUiThread(new Runnable() { @Override public void run() { pick(); } }); }
  }

  private final class Pages extends WebViewClient {
    // new in Android 7, so the Android 6 library that this is compiled with does not know it as an override
    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }

    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return answer(r.getUrl()); }

    @Override public void onPageFinished(WebView v, String url) {
      if (ready) return;
      ready = true;
      for (String js : waiting) web.evaluateJavascript(js, null);
      waiting.clear();
    }
  }

  /** The page or study at this address. */
  WebResourceResponse answer(Uri u) {
    String path = u.getPath();
    if (HOST.equals(u.getHost()) && path != null) {
      try {
        if (path.startsWith("/study/")) {
          File f = store.file(path.substring(7));
          if (f != null) return new WebResourceResponse("application/json", "utf-8", new FileInputStream(f));
        } else return new WebResourceResponse(typeOf(path), "utf-8", getAssets().open("web" + path));
      } catch (IOException e) { /* there is no such file */ }
    }
    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.<String, String>emptyMap(), new ByteArrayInputStream(new byte[0]));
  }

  private static String typeOf(String path) {
    switch (path.substring(path.lastIndexOf('.') + 1)) {
      case "html": return "text/html";
      case "js": return "text/javascript";
      case "css": return "text/css";
      case "svg": return "image/svg+xml";
      case "jpg": return "image/jpeg";
      case "woff2": return "font/woff2";
      default: return "text/plain";
    }
  }
}
