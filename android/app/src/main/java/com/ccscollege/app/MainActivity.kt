package com.ccscollege.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebViewClient

class MainActivity : BridgeActivity() {

    companion object {
        private const val ONLINE_URL =
            "https://councilcollegiateschool2024-bot.github.io/ccs-college-2024/"
        private const val LOCAL_FALLBACK_URL = "https://localhost/"
    }

    private var usingLocalFallback = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val currentBridge = this.bridge ?: return
        val webView = currentBridge.webView ?: return

        configureWebViewSettings(webView)

        webView.webViewClient = object : BridgeWebViewClient(currentBridge) {
            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                if (request.isForMainFrame && shouldFallbackToLocal(request.url?.toString())) {
                    fallbackToLocalBundle(view)
                    return
                }
                super.onReceivedError(view, request, error)
            }

            @Deprecated("Deprecated in Java")
            override fun onReceivedError(
                view: WebView?,
                errorCode: Int,
                description: String?,
                failingUrl: String?
            ) {
                if (view != null && shouldFallbackToLocal(failingUrl)) {
                    fallbackToLocalBundle(view)
                    return
                }
                super.onReceivedError(view, errorCode, description, failingUrl)
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse
            ) {
                if (
                    request.isForMainFrame &&
                    errorResponse.statusCode >= 400 &&
                    shouldFallbackToLocal(request.url?.toString())
                ) {
                    fallbackToLocalBundle(view)
                    return
                }
                super.onReceivedHttpError(view, request, errorResponse)
            }

            override fun onReceivedSslError(
                view: WebView,
                handler: SslErrorHandler,
                error: SslError
            ) {
                handler.cancel()
                if (shouldFallbackToLocal(error.url)) {
                    fallbackToLocalBundle(view)
                }
            }
        }

        if (isNetworkAvailable()) {
            usingLocalFallback = false
            webView.settings.cacheMode = WebSettings.LOAD_DEFAULT
            if (webView.url != ONLINE_URL) {
                webView.loadUrl(ONLINE_URL)
            }
        } else {
            fallbackToLocalBundle(webView)
        }
    }

    private fun configureWebViewSettings(webView: WebView) {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            cacheMode = if (isNetworkAvailable()) {
                WebSettings.LOAD_DEFAULT
            } else {
                WebSettings.LOAD_CACHE_ELSE_NETWORK
            }
        }
    }

    private fun getLocalBundleUrl(): String {
        val raw = bridge?.localUrl?.trim().orEmpty()
        if (raw.isEmpty()) return LOCAL_FALLBACK_URL
        return if (raw.endsWith("/")) raw else "$raw/"
    }

    private fun shouldFallbackToLocal(failingUrl: String?): Boolean {
        if (usingLocalFallback) return false
        val localUrl = getLocalBundleUrl()
        val target = failingUrl.orEmpty()
        return target.isEmpty() || !target.startsWith(localUrl)
    }

    private fun fallbackToLocalBundle(webView: WebView) {
        if (usingLocalFallback) return
        usingLocalFallback = true
        val localUrl = getLocalBundleUrl()
        webView.post {
            webView.stopLoading()
            webView.settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
            webView.loadUrl(localUrl)
        }
    }

    private fun isNetworkAvailable(): Boolean {
        return try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val network = cm.activeNetwork ?: return false
                val capabilities = cm.getNetworkCapabilities(network) ?: return false
                capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                    (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
                        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ||
                        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN))
            } else {
                @Suppress("DEPRECATION")
                val info = cm.activeNetworkInfo
                @Suppress("DEPRECATION")
                info != null && info.isConnected
            }
        } catch (_: SecurityException) {
            // If ACCESS_NETWORK_STATE is absent, try online first and let onReceivedError fall back
            true
        } catch (_: Exception) {
            false
        }
    }
}
