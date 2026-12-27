package org.locallidraughts.studies;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.content.*;
import android.net.Uri;
import android.os.Looper;
import android.webkit.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.*;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowActivity;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 27)
public class PhoneTest {
  static final Uri FILE = Uri.parse("content://com.example.files/document/17");
  Context app = RuntimeEnvironment.application;

  static WebView web(MainActivity a) { return (WebView) ((android.view.ViewGroup) a.findViewById(android.R.id.content)).getChildAt(0); }
  static byte[] all(WebResourceResponse r) throws IOException { ByteArrayOutputStream o = new ByteArrayOutputStream(); for (int c; (c = r.getData().read()) >= 0; ) o.write(c); return o.toByteArray(); }
  void provide(Uri u, String text) { shadowOf(app.getContentResolver()).registerInputStream(u, new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8))); }
  /** Lets the page finish loading and returns the last thing it was told. */
  static String told(MainActivity a) throws Exception {
    WebView w = web(a);
    shadowOf(w).getWebViewClient().onPageFinished(w, "https://" + MainActivity.HOST + "/index.html");
    for (int i = 0; i < 100; i++) { shadowOf(Looper.getMainLooper()).idle(); String s = shadowOf(w).getLastEvaluatedJavascript(); if (s != null && s.contains("opened")) return s; Thread.sleep(20); }
    return shadowOf(w).getLastEvaluatedJavascript();
  }
  static MainActivity.Phone phone(MainActivity a) { return (MainActivity.Phone) shadowOf(web(a)).getJavascriptInterface("Phone"); }

  @Test public void startsWithAnEmptyList() throws Exception {
    MainActivity a = Robolectric.setupActivity(MainActivity.class);
    assertEquals("https://" + MainActivity.HOST + "/index.html", shadowOf(web(a)).getLastLoadedUrl());
    assertEquals("[]", phone(a).list());
    assertNull(told(a));
    for (String[] p : new String[][] {{"/index.html", "text/html"}, {"/viewer.js", "text/javascript"}, {"/style.css", "text/css"}, {"/piece/wide_crown/wK.svg", "image/svg+xml"}, {"/images/board/maple_100.jpg", "image/jpeg"}, {"/font/noto-sans-latin.woff2", "font/woff2"}}) {
      WebResourceResponse r = a.answer(Uri.parse("https://" + MainActivity.HOST + p[0]));
      assertEquals(p[1], r.getMimeType()); assertTrue(p[0], all(r).length > 500);
    }
    for (String p : new String[] {"/nothing.js", "/study/x", "/study/../../x", "/../AndroidManifest.xml", "/study/0000000000000000000000000000000000000000"}) assertEquals(p, 404, a.answer(Uri.parse("https://" + MainActivity.HOST + p)).getStatusCode());
    assertEquals(404, a.answer(Uri.parse("https://example.com/index.html")).getStatusCode());
  }

  @Test public void opensAFileFromAnotherApp() throws Exception {
    provide(FILE, "{\"é\":1}");
    MainActivity a = Robolectric.buildActivity(MainActivity.class, new Intent(Intent.ACTION_VIEW).setDataAndType(FILE, "application/octet-stream")).setup().get();
    String js = told(a); assertTrue(js, js.matches("App\\.opened\\(\\[\"[0-9a-f]{40}\"],0\\)"));
    JSONObject f = new JSONArray(phone(a).list()).getJSONObject(0); String id = f.getString("id");
    assertTrue(js.contains(id)); assertEquals("17", f.getString("file"));
    assertEquals("{\"é\":1}", new String(all(a.answer(Uri.parse("https://" + MainActivity.HOST + "/study/" + id))), StandardCharsets.UTF_8));
    // the same content again, and another file while the app is open
    Uri two = Uri.parse("content://com.example.files/document/18"), same = Uri.parse("content://com.example.files/x/My%20study.lstudy");
    provide(two, "{}"); provide(same, "{\"é\":1}");
    a.onNewIntent(new Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, new ArrayList<>(Arrays.asList(two, same))));
    for (int i = 0; i < 100 && !shadowOf(web(a)).getLastEvaluatedJavascript().contains(","  + "\""); i++) { Thread.sleep(20); shadowOf(Looper.getMainLooper()).idle(); }
    assertEquals(2, new JSONArray(phone(a).list()).length());
    phone(a).remove(id); phone(a).remove("../../x");
    assertEquals(1, new JSONArray(phone(a).list()).length());
  }

  @Test public void picksAFile() throws Exception {
    MainActivity a = Robolectric.setupActivity(MainActivity.class); told(a);
    phone(a).open(); shadowOf(Looper.getMainLooper()).idle();
    ShadowActivity.IntentForResult i = shadowOf(a).getNextStartedActivityForResult();
    assertEquals(Intent.ACTION_OPEN_DOCUMENT, i.intent.getAction()); assertEquals("*/*", i.intent.getType());
    provide(FILE, "{}");
    shadowOf(a).receiveResult(i.intent, android.app.Activity.RESULT_OK, new Intent().setData(FILE));
    assertTrue(told(a).endsWith("],0)"));
  }

  @Test public void saysWhenAFileCannotBeRead() throws Exception {
    MainActivity a = Robolectric.buildActivity(MainActivity.class, new Intent(Intent.ACTION_VIEW, Uri.parse("file:///data/data/x"))).setup().get();
    assertEquals("App.opened([],1)", told(a));
  }

  @Test public void comesBackWhereItWas() {
    ActivityController<MainActivity> c = Robolectric.buildActivity(MainActivity.class, new Intent(Intent.ACTION_VIEW).setData(FILE)).setup();
    android.os.Bundle kept = new android.os.Bundle(); c.saveInstanceState(kept).pause().stop().destroy();
    MainActivity a = Robolectric.buildActivity(MainActivity.class).create(kept).get();
    assertTrue(shadowOf(web(a)).getLastLoadedUrl().endsWith("#again"));
  }

  @Test public void isOfferedForStudyFiles() {
    String[][] yes = {{"content://a.b/document/17", "application/octet-stream"}, {"content://a.b/x/My.first.study.lstudy", "text/plain"}, {"content://a.b/x/a.lstudy", "application/x-anything"}, {"content://a.b/1", "application/json"}};
    for (String[] y : yes) assertEquals(y[0], 1, app.getPackageManager().queryIntentActivities(new Intent(Intent.ACTION_VIEW).addCategory(Intent.CATEGORY_DEFAULT).setDataAndType(Uri.parse(y[0]), y[1]), 0).size());
    assertEquals(0, app.getPackageManager().queryIntentActivities(new Intent(Intent.ACTION_VIEW).addCategory(Intent.CATEGORY_DEFAULT).setDataAndType(Uri.parse("content://a.b/x/photo.jpg"), "image/jpeg"), 0).size());
    assertEquals(1, app.getPackageManager().queryIntentActivities(new Intent(Intent.ACTION_SEND).addCategory(Intent.CATEGORY_DEFAULT).setType("application/octet-stream"), 0).size());
  }
}
