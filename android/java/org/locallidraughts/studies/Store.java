package org.locallidraughts.studies;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Comparator;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The app's own copies of the studies that were opened: one folder for each, named after its content, holding the file under its own name. */
final class Store {
  private static final int LARGEST = 100 << 20;
  private final File dir;

  Store(File dir) { this.dir = dir; }

  /** Keeps a copy and returns its id; the same content is kept only once. */
  synchronized String add(InputStream in, String name) throws IOException {
    ByteArrayOutputStream buf = new ByteArrayOutputStream();
    byte[] part = new byte[65536];
    for (int n; (n = in.read(part)) > 0; ) {
      buf.write(part, 0, n);
      if (buf.size() > LARGEST) throw new IOException("too large");
    }
    byte[] data = buf.toByteArray();
    String id = hash(data);
    File folder = new File(dir, id);
    if (file(id) == null) {
      if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("no folder");
      File temp = new File(dir, id + ".part");
      FileOutputStream out = new FileOutputStream(temp);
      try { out.write(data); } finally { out.close(); }
      String safe = name == null ? "" : name.replaceAll("[/\\\\\\x00-\\x1f:]", "_").trim();
      if (safe.length() > 80) safe = safe.substring(safe.length() - 80);
      if (safe.isEmpty() || safe.equals(".") || safe.equals("..")) safe = "study.lstudy";
      if (!temp.renameTo(new File(folder, safe))) throw new IOException("cannot be stored");
    }
    folder.setLastModified(System.currentTimeMillis());
    return id;
  }

  /** The stored file, null when there is none. */
  synchronized File file(String id) {
    if (!id.matches("[0-9a-f]{40}")) return null;
    File[] f = new File(dir, id).listFiles();
    return f == null || f.length == 0 ? null : f[0];
  }

  synchronized void remove(String id) {
    File f = file(id);
    if (f != null && f.delete()) new File(dir, id).delete();
  }

  /** All studies as JSON, the one added last first. */
  synchronized String list() {
    File[] all = dir.listFiles();
    JSONArray out = new JSONArray();
    if (all == null) return out.toString();
    Arrays.sort(all, new Comparator<File>() {
      @Override public int compare(File a, File b) { return Long.compare(b.lastModified(), a.lastModified()); }
    });
    try {
      for (File folder : all) {
        File f = file(folder.getName());
        if (f != null) out.put(new JSONObject().put("id", folder.getName()).put("file", f.getName()).put("time", folder.lastModified()));
      }
    } catch (JSONException e) { throw new IllegalStateException(e); }
    return out.toString();
  }

  private static String hash(byte[] data) {
    try {
      StringBuilder s = new StringBuilder();
      for (byte b : MessageDigest.getInstance("SHA-1").digest(data)) s.append(String.format("%02x", b));
      return s.toString();
    } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
  }
}
