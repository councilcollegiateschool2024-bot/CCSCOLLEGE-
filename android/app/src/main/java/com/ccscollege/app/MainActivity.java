package com.ccscollege.app;

import android.Manifest;
import android.app.DownloadManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.util.Base64;
import android.webkit.DownloadListener;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.File;
import java.io.FileOutputStream;

public class MainActivity extends BridgeActivity {

    private static final String ONLINE_URL =
        "https://councilcollegiateschool2024-bot.github.io/CCSCOLLEGE-/";
    private static final String LOCAL_FALLBACK_URL = "https://localhost/";
    private static final int CAMERA_PERMISSION_REQUEST_CODE = 1001;

    private boolean usingLocalFallback = false;
    private PermissionRequest pendingWebPermissionRequest = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        final Bridge currentBridge = getBridge();
        if (currentBridge == null) {
            return;
        }
        final WebView webView = currentBridge.getWebView();
        if (webView == null) {
            return;
        }

        configureWebViewSettings(webView);
        setupCameraAndDownloadHandlers(webView);

        webView.setWebViewClient(new BridgeWebViewClient(currentBridge) {
            @Override
            public void onReceivedError(
                WebView view,
                WebResourceRequest request,
                WebResourceError error
            ) {
                String url = request != null && request.getUrl() != null
                    ? request.getUrl().toString()
                    : "";
                if (request != null && request.isForMainFrame() && shouldFallbackToLocal(url)) {
                    fallbackToLocalBundle(view);
                    return;
                }
                super.onReceivedError(view, request, error);
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(
                WebView view,
                int errorCode,
                String description,
                String failingUrl
            ) {
                if (view != null && shouldFallbackToLocal(failingUrl)) {
                    fallbackToLocalBundle(view);
                    return;
                }
                super.onReceivedError(view, errorCode, description, failingUrl);
            }

            @Override
            public void onReceivedHttpError(
                WebView view,
                WebResourceRequest request,
                WebResourceResponse errorResponse
            ) {
                String url = request != null && request.getUrl() != null
                    ? request.getUrl().toString()
                    : "";
                if (
                    request != null &&
                    request.isForMainFrame() &&
                    errorResponse != null &&
                    errorResponse.getStatusCode() >= 400 &&
                    shouldFallbackToLocal(url)
                ) {
                    fallbackToLocalBundle(view);
                    return;
                }
                super.onReceivedHttpError(view, request, errorResponse);
            }

            @Override
            public void onReceivedSslError(
                WebView view,
                SslErrorHandler handler,
                SslError error
            ) {
                if (handler != null) {
                    handler.cancel();
                }
                String url = error != null ? error.getUrl() : "";
                if (view != null && shouldFallbackToLocal(url)) {
                    fallbackToLocalBundle(view);
                }
            }
        });

        loadLatestPortal(webView);
    }

    private void setupCameraAndDownloadHandlers(WebView webView) {
        // 1. WebView ক্যামেরা (QR Scanner) পারমিশন হ্যান্ডলার
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (ContextCompat.checkSelfPermission(
                                MainActivity.this,
                                Manifest.permission.CAMERA
                            ) == PackageManager.PERMISSION_GRANTED) {
                            request.grant(request.getResources());
                        } else {
                            pendingWebPermissionRequest = request;
                            ActivityCompat.requestPermissions(
                                MainActivity.this,
                                new String[]{Manifest.permission.CAMERA},
                                CAMERA_PERMISSION_REQUEST_CODE
                            );
                        }
                    }
                });
            }
        });

        // 2. WebView PDF এবং QR Image ডাউনলোড হ্যান্ডলার
        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(
                String url,
                String userAgent,
                String contentDisposition,
                String mimeType,
                long contentLength
            ) {
                try {
                    if (url != null && url.startsWith("data:")) {
                        String base64Data = url.substring(url.indexOf(",") + 1);
                        byte[] fileBytes = Base64.decode(base64Data, Base64.DEFAULT);
                        String ext = (mimeType != null && mimeType.contains("pdf")) ? ".pdf" : ".png";
                        String fileName = "CCSC_" + System.currentTimeMillis() + ext;

                        File downloadsDir = Environment.getExternalStoragePublicDirectory(
                            Environment.DIRECTORY_DOWNLOADS
                        );
                        if (!downloadsDir.exists()) {
                            downloadsDir.mkdirs();
                        }
                        File file = new File(downloadsDir, fileName);
                        FileOutputStream fos = new FileOutputStream(file);
                        fos.write(fileBytes);
                        fos.close();

                        Toast.makeText(
                            MainActivity.this,
                            "Saved to Downloads: " + fileName,
                            Toast.LENGTH_LONG
                        ).show();
                    } else if (url != null) {
                        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                        request.setMimeType(mimeType);
                        request.allowScanningByMediaScanner();
                        request.setNotificationVisibility(
                            DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                        );
                        request.setDestinationInExternalPublicDir(
                            Environment.DIRECTORY_DOWNLOADS,
                            "CCSC_Document_" + System.currentTimeMillis()
                        );
                        DownloadManager dm =
                            (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                        if (dm != null) {
                            dm.enqueue(request);
                            Toast.makeText(
                                MainActivity.this,
                                "Downloading file...",
                                Toast.LENGTH_SHORT
                            ).show();
                        }
                    }
                } catch (Exception e) {
                    Toast.makeText(
                        MainActivity.this,
                        "Download error: " + e.getMessage(),
                        Toast.LENGTH_SHORT
                    ).show();
                }
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == CAMERA_PERMISSION_REQUEST_CODE && pendingWebPermissionRequest != null) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                pendingWebPermissionRequest.grant(pendingWebPermissionRequest.getResources());
            } else {
                pendingWebPermissionRequest.deny();
            }
            pendingWebPermissionRequest = null;
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        Bridge currentBridge = getBridge();
        if (currentBridge != null && currentBridge.getWebView() != null) {
            WebView webView = currentBridge.getWebView();
            if (isNetworkAvailable() && usingLocalFallback) {
                loadLatestPortal(webView);
            }
        }
    }

    private void loadLatestPortal(final WebView webView) {
        if (webView == null) {
            return;
        }
        if (isNetworkAvailable()) {
            usingLocalFallback = false;
            webView.stopLoading();
            webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
            webView.clearCache(true);
            String freshUrl = ONLINE_URL + "?v=" + System.currentTimeMillis();
            webView.loadUrl(freshUrl);
        } else {
            fallbackToLocalBundle(webView);
        }
    }

    @SuppressWarnings("deprecation")
    private void configureWebViewSettings(WebView webView) {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(
            isNetworkAvailable()
                ? WebSettings.LOAD_NO_CACHE
                : WebSettings.LOAD_CACHE_ELSE_NETWORK
        );
    }

    private String getLocalBundleUrl() {
        Bridge currentBridge = getBridge();
        String raw = currentBridge != null && currentBridge.getLocalUrl() != null
            ? currentBridge.getLocalUrl().trim()
            : "";
        if (raw.isEmpty()) {
            return LOCAL_FALLBACK_URL;
        }
        return raw.endsWith("/") ? raw : raw + "/";
    }

    private boolean shouldFallbackToLocal(String failingUrl) {
        if (usingLocalFallback) {
            return false;
        }
        String localUrl = getLocalBundleUrl();
        String target = failingUrl != null ? failingUrl : "";
        return target.isEmpty() || !target.startsWith(localUrl);
    }

    private void fallbackToLocalBundle(final WebView webView) {
        if (usingLocalFallback || webView == null) {
            return;
        }
        usingLocalFallback = true;
        final String localUrl = getLocalBundleUrl();
        webView.post(new Runnable() {
            @Override
            public void run() {
                webView.stopLoading();
                webView.getSettings().setCacheMode(WebSettings.LOAD_CACHE_ELSE_NETWORK);
                webView.loadUrl(localUrl);
            }
        });
    }

    @SuppressWarnings("deprecation")
    private boolean isNetworkAvailable() {
        try {
            ConnectivityManager cm =
                (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) {
                return false;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network network = cm.getActiveNetwork();
                if (network == null) {
                    return false;
                }
                NetworkCapabilities capabilities = cm.getNetworkCapabilities(network);
                if (capabilities == null) {
                    return false;
                }
                return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                    (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
                        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ||
                        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN));
            } else {
                NetworkInfo info = cm.getActiveNetworkInfo();
                return info != null && info.isConnected();
            }
        } catch (SecurityException ex) {
            return true;
        } catch (Exception ex) {
            return false;
        }
    }
}
