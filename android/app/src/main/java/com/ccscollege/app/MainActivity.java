package com.ccscollege.app;

import android.Manifest;
import android.app.DownloadManager;
import android.content.ContentResolver;
import android.content.ContentValues;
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
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.DownloadListener;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.URLUtil;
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
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {

    private static final String ONLINE_URL =
        "https://councilcollegiateschool2024-bot.github.io/CCSCOLLEGE-/";
    private static final String LOCAL_FALLBACK_URL = "https://localhost/";
    private static final int CAMERA_PERMISSION_REQUEST_CODE = 1001;
    private static final int LOCATION_PERMISSION_REQUEST_CODE = 1002;

    private boolean usingLocalFallback = false;
    private boolean locationPermissionRequestInFlight = false;
    private PermissionRequest pendingWebPermissionRequest = null;
    private String pendingGeoOrigin = null;
    private GeolocationPermissions.Callback pendingGeoCallback = null;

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
        setupCameraAndDownloadHandlers(currentBridge, webView);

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
        requestLocationPermissionOnLaunch();
    }

    private class AndroidDownloadBridge {
        @JavascriptInterface
        public void downloadBase64(String base64Data, String fileName, String mimeType) {
            handleBase64Save(base64Data, fileName, mimeType);
        }

        @JavascriptInterface
        public void saveBase64File(String base64Data, String fileName, String mimeType) {
            handleBase64Save(base64Data, fileName, mimeType);
        }

        @JavascriptInterface
        public void downloadFile(String dataUrl, String fileName, String mimeType) {
            handleBase64Save(dataUrl, fileName, mimeType);
        }
    }

    private void handleBase64Save(String rawData, String requestedName, String requestedMime) {
        try {
            if (rawData == null || rawData.trim().isEmpty()) {
                return;
            }
            String mime = requestedMime != null ? requestedMime.trim() : "";
            String payload = rawData;
            if (rawData.startsWith("data:")) {
                int commaIdx = rawData.indexOf(",");
                if (commaIdx > 5) {
                    String header = rawData.substring(5, commaIdx);
                    int semiIdx = header.indexOf(";");
                    String headerMime = semiIdx > 0 ? header.substring(0, semiIdx) : header;
                    if (mime.isEmpty() && !headerMime.isEmpty()) {
                        mime = headerMime;
                    }
                    payload = rawData.substring(commaIdx + 1);
                }
            }
            if (mime.isEmpty()) {
                mime = (requestedName != null && requestedName.toLowerCase().endsWith(".pdf"))
                    ? "application/pdf"
                    : "image/png";
            }

            String ext = mime.contains("pdf")
                ? ".pdf"
                : mime.contains("jpeg") || mime.contains("jpg")
                    ? ".jpg"
                    : mime.contains("json")
                        ? ".json"
                        : ".png";

            String safeName = requestedName != null
                ? requestedName.trim().replaceAll("[\\\\/:*?\"<>|]+", "_")
                : "";
            if (safeName.isEmpty()) {
                safeName = "CCSC_" + System.currentTimeMillis() + ext;
            } else if (!safeName.contains(".")) {
                safeName = safeName + ext;
            }

            byte[] fileBytes = Base64.decode(payload, Base64.DEFAULT);
            saveBytesToDownloads(fileBytes, safeName, mime);
        } catch (Exception e) {
            final String errMsg = e.getMessage() != null ? e.getMessage() : "Unable to save file";
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Toast.makeText(
                        MainActivity.this,
                        "Download error: " + errMsg,
                        Toast.LENGTH_SHORT
                    ).show();
                }
            });
        }
    }

    private void saveBytesToDownloads(byte[] fileBytes, final String fileName, String mimeType)
        throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
            values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.Downloads.IS_PENDING, 1);

            ContentResolver resolver = getContentResolver();
            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                throw new IllegalStateException("Failed to create download entry");
            }
            try (OutputStream os = resolver.openOutputStream(uri)) {
                if (os == null) {
                    throw new IllegalStateException("Failed to open download output stream");
                }
                os.write(fileBytes);
                os.flush();
            }
            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
        } else {
            File downloadsDir = Environment.getExternalStoragePublicDirectory(
                Environment.DIRECTORY_DOWNLOADS
            );
            if (!downloadsDir.exists()) {
                downloadsDir.mkdirs();
            }
            File file = new File(downloadsDir, fileName);
            try (FileOutputStream fos = new FileOutputStream(file)) {
                fos.write(fileBytes);
                fos.flush();
            }
        }

        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(
                    MainActivity.this,
                    "Saved to Downloads: " + fileName,
                    Toast.LENGTH_LONG
                ).show();
            }
        });
    }

    private void setupCameraAndDownloadHandlers(Bridge currentBridge, WebView webView) {
        // Expose native Android Base64 Download bridge so filenames are preserved cleanly
        webView.addJavascriptInterface(new AndroidDownloadBridge(), "Android");

        // 1. Extend Capacitor BridgeWebChromeClient so <input type="file"> (Gallery QR upload),
        //    live camera (QR Scanner), AND WebView GPS Geolocation permissions work reliably inside the APK
        webView.setWebChromeClient(new BridgeWebChromeClient(currentBridge) {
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

            @Override
            public void onGeolocationPermissionsShowPrompt(
                final String origin,
                final GeolocationPermissions.Callback callback
            ) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (hasLocationPermission()) {
                            callback.invoke(origin, true, false);
                        } else {
                            if (pendingGeoCallback != null) {
                                pendingGeoCallback.invoke(pendingGeoOrigin, false, false);
                            }
                            pendingGeoOrigin = origin;
                            pendingGeoCallback = callback;
                            if (!locationPermissionRequestInFlight) {
                                locationPermissionRequestInFlight = true;
                                ActivityCompat.requestPermissions(
                                    MainActivity.this,
                                    new String[]{
                                        Manifest.permission.ACCESS_FINE_LOCATION,
                                        Manifest.permission.ACCESS_COARSE_LOCATION
                                    },
                                    LOCATION_PERMISSION_REQUEST_CODE
                                );
                            }
                        }
                    }
                });
            }
        });

        // 2. WebView Base64 Data URI & HTTP PDF/Image Download Handler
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
                        String detectedMime = mimeType != null ? mimeType : "";
                        int commaIdx = url.indexOf(",");
                        if (commaIdx > 5 && (detectedMime.isEmpty() || detectedMime.contains("octet-stream"))) {
                            String header = url.substring(5, commaIdx);
                            int semiIdx = header.indexOf(";");
                            detectedMime = semiIdx > 0 ? header.substring(0, semiIdx) : header;
                        }
                        String guessedName = "";
                        if (contentDisposition != null && !contentDisposition.isEmpty()) {
                            guessedName = URLUtil.guessFileName(url, contentDisposition, detectedMime);
                        }
                        handleBase64Save(url, guessedName, detectedMime);
                    } else if (url != null) {
                        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                        request.setMimeType(mimeType);
                        request.allowScanningByMediaScanner();
                        request.setNotificationVisibility(
                            DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                        );
                        String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
                        if (fileName == null || fileName.isEmpty()) {
                            fileName = "CCSC_Document_" + System.currentTimeMillis();
                        }
                        request.setDestinationInExternalPublicDir(
                            Environment.DIRECTORY_DOWNLOADS,
                            fileName
                        );
                        DownloadManager dm =
                            (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                        if (dm != null) {
                            dm.enqueue(request);
                            Toast.makeText(
                                MainActivity.this,
                                "Downloading " + fileName + "...",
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
        } else if (requestCode == LOCATION_PERMISSION_REQUEST_CODE) {
            locationPermissionRequestInFlight = false;
            boolean granted = hasLocationPermission();
            if (!granted) {
                for (int result : grantResults) {
                    if (result == PackageManager.PERMISSION_GRANTED) {
                        granted = true;
                        break;
                    }
                }
            }
            if (pendingGeoCallback != null) {
                pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
                pendingGeoOrigin = null;
                pendingGeoCallback = null;
            }
            if (granted) {
                notifyWebViewLocationPermissionGranted();
            }
        }
    }

    private boolean hasLocationPermission() {
        boolean hasFine = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;
        return hasFine || hasCoarse;
    }

    private void requestLocationPermissionOnLaunch() {
        if (hasLocationPermission() || locationPermissionRequestInFlight) {
            return;
        }
        locationPermissionRequestInFlight = true;
        ActivityCompat.requestPermissions(
            this,
            new String[]{
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            },
            LOCATION_PERMISSION_REQUEST_CODE
        );
    }

    private void notifyWebViewLocationPermissionGranted() {
        Bridge currentBridge = getBridge();
        if (currentBridge == null) {
            return;
        }
        final WebView webView = currentBridge.getWebView();
        if (webView == null) {
            return;
        }
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('ccsc-location-permission-granted'));",
                    null
                );
            }
        });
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
            if (hasLocationPermission()) {
                notifyWebViewLocationPermissionGranted();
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
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(
            isNetworkAvailable()
                ? WebSettings.LOAD_NO_CACHE
                : WebSettings.LOAD_CACHE_ELSE_NETWORK
        );
        webView.setVerticalScrollBarEnabled(true);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setScrollContainer(true);
        webView.setNestedScrollingEnabled(true);
        webView.setOverScrollMode(WebView.OVER_SCROLL_IF_CONTENT_SCROLLS);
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
