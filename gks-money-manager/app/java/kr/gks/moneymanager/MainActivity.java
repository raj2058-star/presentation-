package kr.gks.moneymanager;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.DialogInterface;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import java.io.IOException;
import java.io.OutputStream;

/** Hosts the bundled web app and supplies the browser features a bare WebView lacks. */
public class MainActivity extends Activity {
    private static final int REQUEST_OPEN = 1;
    private static final int REQUEST_SAVE = 2;

    private WebView web;
    private ValueCallback<Uri[]> openCallback;
    private String pendingSave;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFFF5F7FA);
        setContentView(web);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // localStorage holds all of the user's data
        settings.setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        web.setWebChromeClient(new Chrome());
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.appBack ? window.appBack() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) {
                    moveTaskToBack(true);
                }
            }
        });
    }

    @Override
    protected void onDestroy() {
        ((ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == REQUEST_OPEN) {
            if (openCallback != null) {
                openCallback.onReceiveValue(uri == null ? null : new Uri[] {uri});
                openCallback = null;
            }
        } else if (request == REQUEST_SAVE) {
            if (uri != null) {
                writePending(uri);
            }
            pendingSave = null;
        }
    }

    private void writePending(Uri uri) {
        if (pendingSave == null) { // Android killed the app while the picker was open
            toast("Could not save. Please export again.");
            return;
        }
        try {
            OutputStream out = getContentResolver().openOutputStream(uri, "w");
            if (out == null) {
                throw new IOException("No output stream");
            }
            try {
                out.write(pendingSave.getBytes("UTF-8"));
            } finally {
                out.close();
            }
            toast("File saved.");
        } catch (Exception e) {
            toast("Could not save the file.");
        }
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    private class Bridge {
        /** Called by download() in index.html; WebView cannot download blob: URLs. */
        @JavascriptInterface
        public void saveFile(final String name, final String content, final String mime) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pendingSave = content;
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType(mime)
                            .putExtra(Intent.EXTRA_TITLE, name);
                    try {
                        startActivityForResult(intent, REQUEST_SAVE);
                    } catch (ActivityNotFoundException e) {
                        pendingSave = null;
                        toast("No file manager is available on this phone.");
                    }
                }
            });
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (openCallback != null) {
                openCallback.onReceiveValue(null);
            }
            openCallback = callback;
            // Many file managers do not recognise JSON, so filtering would grey out valid backups.
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*");
            try {
                startActivityForResult(intent, REQUEST_OPEN);
            } catch (ActivityNotFoundException e) {
                openCallback = null;
                toast("No file manager is available on this phone.");
                return false;
            }
            return true;
        }

        @Override
        public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
            showDialog(message, result, false);
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
            showDialog(message, result, true);
            return true;
        }

        private void showDialog(String message, final JsResult result, boolean cancellable) {
            AlertDialog.Builder builder = new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok, new DialogInterface.OnClickListener() {
                        @Override
                        public void onClick(DialogInterface dialog, int which) {
                            result.confirm();
                        }
                    })
                    .setOnCancelListener(new DialogInterface.OnCancelListener() {
                        @Override
                        public void onCancel(DialogInterface dialog) {
                            result.cancel();
                        }
                    });
            if (cancellable) {
                builder.setNegativeButton(android.R.string.cancel, new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialog, int which) {
                        result.cancel();
                    }
                });
            }
            builder.show();
        }
    }
}
