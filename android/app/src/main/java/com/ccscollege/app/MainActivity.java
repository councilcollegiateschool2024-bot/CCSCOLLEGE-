package com.ccscollege.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {

    private static final String ONLINE_URL =
        "https://councilcollegiateschool2024-bot.github.io/CCSCOLLEGE-/";
    private static final String LOCAL_FALLBACK_URL = "https://localhost/";

    private boolean usingLocalFallback = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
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

        if (isNetworkAvailable()) {
            usingLocalFallback = false;
            webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
            // Clears HTTP disk/memory resource cache only; localStorage and IndexedDB remain untouched.
            webView.clearCache(true);
            if (!ONLINE_URL.equals(webView.getUrl())) {
                webView.loadUrl(ONLINE_URL);
            }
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
